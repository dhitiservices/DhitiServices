// Edge Function "site-live" (marketing/supabase/functions/site-live/core.js): JWT signing with WebCrypto, Google error
// explanations, response shaping, caching, auth and CORS. Every Google answer is a fixture from a fake fetch: no
// network. All values are made up (example.test, a throwaway RSA key generated in memory, sequential property id).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  b64url, b64urlText, num, label, scrub, ga4Date, dateIn, parseServiceAccount, pemToDer, jwtClaims, buildJwt,
  explainGoogleError, explainTokenError, totalOf, breakdown, zeroFillMinutes, todayTotals, deviceRows, REALTIME_BODIES,
  todayBodies, createLiveReader, createHandler, dashboardOrigin, LiveError, CACHE_MS, TOKEN_URI, SCOPE, OK_DETAIL,
} from '../../supabase/functions/site-live/core.js';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const SA = { type: 'service_account', client_email: 'reader@example.test', private_key: PEM, private_key_id: 'fake-key-id' };
const SA_JSON = JSON.stringify(SA);
const PID = '12345678';
const TOKEN = 'ya29.fake-access-token-for-tests-only';
const ORIGIN = 'https://studio.example.test';
const JWT_USER = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZWFtIn0.fake-signature-team';
const JWT_OTHER = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJvdGhlciJ9.fake-signature-other';
const T0 = Date.parse('2026-12-03T10:00:00Z');

const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

// ---------------------------------------------------------------- pure helpers

test('base64url and number/label helpers', () => {
  assert.equal(b64url(new Uint8Array([251, 255, 191])), '-_-_');
  assert.equal(b64urlText('{"a":1}'), Buffer.from('{"a":1}').toString('base64url'));
  const big = crypto.randomBytes(100_000);
  assert.equal(b64url(big), big.toString('base64url'));
  assert.equal(num('12'), 12);
  assert.equal(num('1.5'), 1.5);
  assert.equal(num('abc'), null);
  assert.equal(num(''), null);
  assert.equal(num('Infinity'), null);
  assert.equal(label('  a\u0000b\nc  '), 'a b c');
  assert.equal(label('x'.repeat(500)).length, 120);
  assert.equal(ga4Date('20261203'), '2026-12-03');
  assert.equal(ga4Date('2026-12-03'), null);
  assert.equal(dateIn('Asia/Kolkata', Date.parse('2026-12-03T20:00:00Z')), '2026-12-04');
  assert.equal(dateIn('America/Los_Angeles', Date.parse('2026-12-03T05:00:00Z')), '2026-12-02');
  assert.equal(dateIn(undefined, Date.parse('2026-12-03T20:00:00Z')), '2026-12-03');
  assert.equal(dateIn('Not/AZone', Date.parse('2026-12-03T20:00:00Z')), '2026-12-03');
});

test('scrub removes keys, tokens, emails and property ids', () => {
  const s = scrub(`bad ${PEM} for reader@example.test on properties/${PID} with ${TOKEN} and ${'A'.repeat(60)} id 987654321`);
  assert.ok(!s.includes('PRIVATE KEY'));
  assert.ok(!s.includes('reader@example.test'));
  assert.ok(!s.includes(PID));
  assert.ok(!s.includes('ya29'));
  assert.ok(!s.includes('A'.repeat(60)));
  assert.ok(!s.includes('987654321'));
  assert.ok(s.length <= 200);
});

test('parseServiceAccount: plain errors that never echo the content', () => {
  assert.deepEqual(parseServiceAccount(SA_JSON), { client_email: SA.client_email, private_key: PEM });
  const escaped = parseServiceAccount(JSON.stringify({ ...SA, private_key: PEM.replace(/\n/g, '\\n') }));
  assert.equal(escaped.private_key, PEM);
  for (const [raw, code] of [['{not json secret-content', 'SA_JSON'], ['{"type":"user","secret":"zzz"}', 'SA_SHAPE'], [JSON.stringify({ ...SA, private_key: 'nope' }), 'SA_SHAPE']]) {
    assert.throws(() => parseServiceAccount(raw), (e) => e instanceof LiveError && e.code === code && !/secret-content|zzz|nope/.test(e.message));
  }
});

test('pemToDer: PKCS#8 only, clear message for an RSA (PKCS#1) key', () => {
  const der = pemToDer(PEM);
  assert.deepEqual(Buffer.from(der), privateKey.export({ type: 'pkcs8', format: 'der' }));
  const pkcs1 = privateKey.export({ type: 'pkcs1', format: 'pem' });
  assert.throws(() => pemToDer(pkcs1), (e) => e.code === 'SA_KEY' && /old RSA format/.test(e.message));
  assert.throws(() => pemToDer('garbage'), (e) => e.code === 'SA_KEY');
});

test('buildJwt: RS256 with WebCrypto, verifiable with the public key, read-only Analytics scope', async () => {
  const jwt = await buildJwt({ client_email: SA.client_email, private_key: PEM }, { subtle: globalThis.crypto.subtle, nowMs: T0 });
  const [h, c, s] = jwt.split('.');
  assert.deepEqual(decode(h), { alg: 'RS256', typ: 'JWT' });
  const claims = decode(c);
  assert.deepEqual(claims, jwtClaims(SA.client_email, T0));
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/analytics.readonly');
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
  assert.equal(claims.exp - claims.iat, 3600);
  assert.equal(claims.iat, T0 / 1000);
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, 'base64url')));
  // a broken key gives a plain message
  await assert.rejects(buildJwt({ client_email: 'x@example.test', private_key: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----' }, { subtle: globalThis.crypto.subtle, nowMs: T0 }),
    (e) => e.code === 'SA_KEY' && !/AAAA/.test(e.message));
});

test('explainGoogleError / explainTokenError mirror google.js and never name the property id', () => {
  assert.match(explainGoogleError(403, { error: { message: `User does not have sufficient permissions for this property properties/${PID}` } }), /Viewer/);
  assert.match(explainGoogleError(404, {}), /GA4_PROPERTY_ID/);
  assert.match(explainGoogleError(400, { error: { message: `Invalid property ID: properties/${PID}` } }), /numeric Property ID/);
  assert.match(explainGoogleError(403, { error: { message: 'Google Analytics Data API has not been used in project 123456 before or it is disabled' } }), /not enabled/);
  assert.match(explainGoogleError(429, {}), /quota/);
  assert.match(explainGoogleError(503, {}), /did not answer properly/);
  for (const s of [400, 403, 404, 418]) {
    const out = explainGoogleError(s, { error: { message: `on properties/${PID} for reader@example.test` } });
    assert.ok(!out.includes(PID) && !out.includes('reader@example.test'), out);
    assert.ok(!/—|!/.test(out), out);
  }
  const t = explainTokenError(400, { error: 'invalid_grant', error_description: `Invalid JWT Signature. ${TOKEN}` });
  assert.match(t, /invalid_grant/);
  assert.match(t, /Create a new key/);
  assert.ok(!t.includes('ya29'));
});

test('shaping: totals, breakdowns, device names, zero-filled minutes, today', () => {
  const res = (rows, metric = 'activeUsers') => ({ metricHeaders: [{ name: metric }], rows: rows.map(([d, v]) => ({ dimensionValues: d === null ? [] : [{ value: d }], metricValues: [{ value: v }] })) });
  assert.equal(totalOf(res([[null, '7']]), 'activeUsers'), 7);
  assert.equal(totalOf({ rows: [] }, 'activeUsers'), 0);
  assert.throws(() => totalOf(res([[null, 'x']]), 'activeUsers'), (e) => e.code === 'BAD_SHAPE');

  const b = breakdown(res([['Country A', '2'], ['Country B', '9'], ['', '4'], ['Country C', 'NaN'], ['Country D', '5'], ['x'.repeat(300), '1']]),
    { key: 'country', valueKey: 'users', metric: 'activeUsers', limit: 3 });
  assert.deepEqual(b, [{ country: 'Country B', users: 9 }, { country: 'Country D', users: 5 }, { country: 'Country A', users: 2 }]);
  assert.deepEqual(deviceRows(res([['Desktop', '3'], ['mobile', '4']])), [{ device: 'mobile', users: 4 }, { device: 'desktop', users: 3 }]);

  const mins = zeroFillMinutes(res([['00', '3'], ['05', '1'], ['29', '2'], ['30', '9'], ['-1', '9'], ['ab', '9']]));
  assert.equal(mins.length, 30);
  assert.deepEqual(mins.map((m) => m.minutes_ago), Array.from({ length: 30 }, (_, i) => i));
  assert.equal(mins[0].users, 3);
  assert.equal(mins[5].users, 1);
  assert.equal(mins[29].users, 2);
  assert.equal(mins.reduce((a, m) => a + m.users, 0), 6);
  assert.equal(zeroFillMinutes({}).length, 30);

  const today = todayTotals({ metricHeaders: ['sessions', 'totalUsers', 'engagedSessions', 'keyEvents'].map((name) => ({ name })),
    rows: [{ dimensionValues: [{ value: '20261203' }], metricValues: ['11', '10', '6', '2'].map((value) => ({ value })) }] }, 'keyEvents', T0);
  assert.deepEqual(today, { date: '2026-12-03', sessions: 11, users: 10, engaged_sessions: 6, key_events: 2 });
  // no traffic yet: zeros, date from the property's time zone in the response metadata
  assert.deepEqual(todayTotals({ metadata: { timeZone: 'Asia/Kolkata' } }, 'keyEvents', Date.parse('2026-12-03T20:00:00Z')),
    { date: '2026-12-04', sessions: 0, users: 0, engaged_sessions: 0, key_events: 0 });
});

test('report bodies ask for exactly what the contract needs', () => {
  assert.deepEqual(REALTIME_BODIES.total, { metrics: [{ name: 'activeUsers' }] });
  assert.equal(REALTIME_BODIES.minutes.dimensions[0].name, 'minutesAgo');
  assert.equal(REALTIME_BODIES.page.dimensions[0].name, 'unifiedScreenName');
  assert.equal(REALTIME_BODIES.country.limit, 8);
  assert.equal(REALTIME_BODIES.page.limit, 6);
  const t = todayBodies('keyEvents');
  assert.deepEqual(t.totals.dateRanges, [{ startDate: 'today', endDate: 'today' }]);
  assert.deepEqual(t.totals.metrics.map((m) => m.name), ['sessions', 'totalUsers', 'engagedSessions', 'keyEvents']);
  assert.equal(t.channel.dimensions[0].name, 'sessionDefaultChannelGroup');
  assert.equal(t.channel.limit, 6);
  assert.equal(t.country.limit, 8);
});

// ---------------------------------------------------------------- fake Google

const rowsOf = (pairs, metric) => ({ metricHeaders: [{ name: metric }], rows: pairs.map(([d, v]) => ({ dimensionValues: [{ value: d }], metricValues: [{ value: String(v) }] })) });

function fakeGoogle({ tokenStatus = 200, gaStatus = {}, rejectKeyEvents = false, expiresIn = 3600, todayRows = true, badBody = {} } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const body = init?.body;
    calls.push({ url, body, headers: init?.headers, signal: init?.signal });
    const reply = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
    // badBody[kind]: a 200 whose body cannot be used - cut short, not an object, or the timer firing mid-read
    const bad = (mode) => mode === 'trunc' ? new Response('{trunc', { status: 200 })
      : mode === 'array' ? reply(200, [])
      : { ok: true, status: 200, json: async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); } };
    const kindOf = url === TOKEN_URI ? 'token' : url.endsWith(':runRealtimeReport') ? 'realtime' : 'report';
    if (badBody[kindOf]) return bad(badBody[kindOf]);
    if (url === TOKEN_URI) {
      assert.equal(init.method, 'POST');
      const p = new URLSearchParams(body);
      assert.equal(p.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const [h, c, s] = p.get('assertion').split('.');
      assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, 'base64url')));
      return tokenStatus === 200 ? reply(200, { access_token: TOKEN, expires_in: expiresIn, token_type: 'Bearer' })
        : reply(tokenStatus, { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' });
    }
    assert.equal(init.headers.authorization, `Bearer ${TOKEN}`);
    const q = JSON.parse(body);
    const dim = q.dimensions?.[0]?.name || '';
    const kind = url.endsWith(':runRealtimeReport') ? 'realtime' : url.endsWith(':runReport') ? 'report' : 'other';
    assert.ok(url.startsWith(`https://analyticsdata.googleapis.com/v1beta/properties/${PID}:`), url);
    const forced = gaStatus[kind];
    if (forced) return reply(forced, { error: { code: forced, message: `Denied for properties/${PID} reader@example.test`, status: 'PERMISSION_DENIED' } });
    if (kind === 'realtime') {
      if (!dim) return reply(200, rowsOf([['', 4321]], 'activeUsers'));
      if (dim === 'minutesAgo') return reply(200, rowsOf([['00', 7], ['03', 2], ['12', 5]], 'activeUsers'));
      if (dim === 'country') return reply(200, rowsOf([['Country One', 40], ['Country Two', 30], ['Country Three', 9]], 'activeUsers'));
      if (dim === 'unifiedScreenName') return reply(200, rowsOf([['Home | Example', 12], ['Pricing | Example', 3]], 'activeUsers'));
      if (dim === 'deviceCategory') return reply(200, rowsOf([['desktop', 50], ['mobile', 70], ['tablet', 1]], 'activeUsers'));
    }
    if (kind === 'report') {
      if (dim === 'date') {
        const names = q.metrics.map((m) => m.name);
        if (rejectKeyEvents && names.includes('keyEvents')) return reply(400, { error: { code: 400, message: 'Field keyEvents is not a valid metric.' } });
        if (!todayRows) return reply(200, { metricHeaders: names.map((name) => ({ name })), rows: [], metadata: { timeZone: 'Asia/Kolkata' } });
        return reply(200, { metricHeaders: names.map((name) => ({ name })), rows: [{ dimensionValues: [{ value: '20261203' }], metricValues: ['880', '640', '510', '33'].map((value) => ({ value })) }], metadata: { timeZone: 'Asia/Kolkata' } });
      }
      if (dim === 'country') return reply(200, rowsOf([['Country One', 300], ['Country Two', 200]], 'sessions'));
      if (dim === 'sessionDefaultChannelGroup') return reply(200, rowsOf([['Organic Search', 500], ['Direct', 250], ['Referral', 40]], 'sessions'));
    }
    return reply(500, {});
  };
  return { fetch, calls };
}

function setup({ env = { GOOGLE_SA_JSON: SA_JSON, GA4_PROPERTY_ID: PID, DASHBOARD_ORIGIN: ORIGIN }, google = {} } = {}) {
  const g = fakeGoogle(google);
  const clock = { t: T0 };
  const logs = [];
  const deps = {
    env: (k) => env[k],
    fetch: g.fetch,
    now: () => clock.t,
    subtle: globalThis.crypto.subtle,
    authTeam: async (jwt) => (jwt === JWT_USER ? 'team' : jwt === JWT_OTHER ? 'not_team' : null),
    authEngine: async (t) => t === 'engine_session_token_example_1234',
    log: (line) => logs.push(line),
  };
  const handler = createHandler(deps);
  const call = async (opts = {}) => {
    const res = await handler(new Request('https://fn.example.test/functions/v1/site-live', {
      method: opts.method || 'POST',
      headers: { ...(opts.auth === false ? {} : { authorization: `Bearer ${opts.jwt || JWT_USER}` }), ...(opts.engine ? { 'x-engine-token': opts.engine } : {}), apikey: 'sb_publishable_example', origin: opts.origin || ORIGIN, 'content-type': 'application/json' },
      body: (opts.method || 'POST') === 'POST' ? (opts.body ?? '{}') : undefined,
    }));
    const text = await res.text();
    return { res, status: res.status, json: text ? JSON.parse(text) : null, text };
  };
  return { call, calls: g.calls, clock, logs, deps };
}

const googleCalls = (calls) => calls.filter((c) => c.url !== TOKEN_URI).length;
const tokenCalls = (calls) => calls.filter((c) => c.url === TOKEN_URI).length;

function assertNoSecrets(texts) {
  for (const t of texts) {
    for (const bad of [TOKEN, PID, 'PRIVATE KEY', PEM.split('\n')[1], 'reader@example.test', 'fake-key-id', JWT_USER, 'Denied for']) {
      assert.ok(!t.includes(bad), `leaked ${bad.slice(0, 12)} in ${t.slice(0, 80)}`);
    }
  }
}

// ---------------------------------------------------------------- handler

test('auth: 401 without or with a bad sign-in, 403 for a user outside the team; no Google call', async () => {
  const s = setup();
  let r = await s.call({ auth: false });
  assert.equal(r.status, 401);
  assert.deepEqual([r.json.ok, r.json.code], [false, 'UNAUTHORIZED']);
  r = await s.call({ jwt: 'eyJhbGciOiJIUzI1NiJ9.unknown.unknown-unknown' });
  assert.equal(r.status, 401);
  r = await s.call({ jwt: JWT_OTHER });
  assert.equal(r.status, 403);
  assert.deepEqual([r.json.ok, r.json.code], [false, 'FORBIDDEN']);
  assert.equal(s.calls.length, 0);
  // authTeam throwing counts as no sign-in
  s.deps.authTeam = async () => { throw new Error('boom'); };
  r = await s.call();
  assert.equal(r.status, 401);
  assert.equal(s.calls.length, 0);
});

test('auth: an engine session token works without a sign-in; a wrong or malformed one is 401', async () => {
  const s = setup();
  let r = await s.call({ auth: false, engine: 'engine_session_token_example_1234' });
  assert.equal(r.status, 200);
  assert.equal(r.json.data.status, 'ok');
  for (const bad of ['engine_wrong_token_example_9999', 'short', 'bad token with spaces!!']) {
    r = await s.call({ auth: false, engine: bad });
    assert.equal(r.status, 401);
  }
  s.deps.authEngine = async () => { throw new Error('boom'); };
  r = await s.call({ auth: false, engine: 'engine_session_token_example_1234' });
  assert.equal(r.status, 401);
  // a Bearer sign-in still decides on its own when both are sent
  s.deps.authEngine = async () => true;
  r = await s.call({ jwt: JWT_OTHER, engine: 'engine_session_token_example_1234' });
  assert.equal(r.status, 403);
});

test('ok: full contract shape from fake Google, total from the no-dimension request', async () => {
  const s = setup();
  const r = await s.call();
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  const d = r.json.data;
  assert.deepEqual(Object.keys(d).sort(), ['cached', 'detail', 'fetched_at', 'realtime', 'status', 'today']);
  assert.equal(d.status, 'ok');
  assert.equal(d.detail, OK_DETAIL);
  assert.equal(d.cached, false);
  assert.equal(d.fetched_at, new Date(T0).toISOString());
  assert.equal(d.realtime.active_users, 4321); // not 40+30+9 or 50+70+1
  assert.equal(d.realtime.by_minute.length, 30);
  assert.deepEqual(d.realtime.by_minute.slice(0, 4), [{ minutes_ago: 0, users: 7 }, { minutes_ago: 1, users: 0 }, { minutes_ago: 2, users: 0 }, { minutes_ago: 3, users: 2 }]);
  assert.deepEqual(d.realtime.by_country[0], { country: 'Country One', users: 40 });
  assert.deepEqual(d.realtime.by_page, [{ page: 'Home | Example', users: 12 }, { page: 'Pricing | Example', users: 3 }]);
  assert.deepEqual(d.realtime.by_device.map((x) => x.device), ['mobile', 'desktop', 'tablet']);
  assert.deepEqual(d.today, {
    date: '2026-12-03', sessions: 880, users: 640, engaged_sessions: 510, key_events: 33,
    by_country: [{ country: 'Country One', sessions: 300 }, { country: 'Country Two', sessions: 200 }],
    by_channel: [{ channel: 'Organic Search', sessions: 500 }, { channel: 'Direct', sessions: 250 }, { channel: 'Referral', sessions: 40 }],
  });
  assert.equal(tokenCalls(s.calls), 1);
  assert.equal(googleCalls(s.calls), 8); // 5 realtime + 3 today
  assert.ok(s.calls.every((c) => c.signal instanceof AbortSignal));
  // CORS for the dashboard origin only
  assert.equal(r.res.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(r.res.headers.get('cache-control'), 'no-store');
  assertNoSecrets([r.text, ...s.logs]);
  // logs carry no analytics numbers
  for (const n of ['4321', '880', '640', '510', '300']) assert.ok(!s.logs.join('\n').includes(n), n);
  assert.deepEqual(JSON.parse(s.logs[0]).result, 'ok');
});

test('cache: 45 s for the whole payload, one Google set per window, body {"refresh":true} does not bypass it', async () => {
  const s = setup();
  await s.call();
  const after1 = s.calls.length;
  s.clock.t += 30_000;
  const r2 = await s.call({ body: '{"refresh":true}' });
  assert.equal(r2.json.data.cached, true);
  assert.equal(r2.json.data.fetched_at, new Date(T0).toISOString());
  assert.equal(s.calls.length, after1);
  s.clock.t = T0 + CACHE_MS + 1;
  const r3 = await s.call();
  assert.equal(r3.json.data.cached, false);
  assert.equal(googleCalls(s.calls), 16);
  assert.equal(tokenCalls(s.calls), 1); // access token reused
  // token refreshed 60 s before it expires (3600 s)
  s.clock.t = T0 + 3_541_000;
  await s.call();
  assert.equal(tokenCalls(s.calls), 2);
});

test('cache: concurrent requests share one Google round trip set', async () => {
  const s = setup();
  const [a, b, c] = await Promise.all([s.call(), s.call(), s.call()]);
  assert.equal(googleCalls(s.calls), 8);
  assert.equal(tokenCalls(s.calls), 1);
  assert.deepEqual([a, b, c].map((r) => r.json.data.cached).sort(), [false, true, true]);
});

test('not_connected: names the missing secret(s) without values, no Google call', async () => {
  for (const [env, re] of [
    [{}, /GOOGLE_SA_JSON and GA4_PROPERTY_ID are not set/],
    [{ GOOGLE_SA_JSON: SA_JSON }, /The secret GA4_PROPERTY_ID is not set/],
    [{ GA4_PROPERTY_ID: PID }, /The secret GOOGLE_SA_JSON is not set/],
  ]) {
    const s = setup({ env });
    const r = await s.call();
    assert.equal(r.status, 200);
    assert.equal(r.json.data.status, 'not_connected');
    assert.match(r.json.data.detail, re);
    assert.match(r.json.data.detail, /Edge Functions, Secrets/);
    assert.equal(r.json.data.realtime, null);
    assert.equal(r.json.data.today, null);
    assert.equal(s.calls.length, 0);
    assertNoSecrets([r.text, ...s.logs]);
    assert.ok(!/—|!/.test(r.json.data.detail));
  }
});

test('error: bad property id, bad key JSON, token refused, GA4 403 / 404', async () => {
  let s = setup({ env: { GOOGLE_SA_JSON: SA_JSON, GA4_PROPERTY_ID: 'G-ABC123' } });
  let r = await s.call();
  assert.equal(r.json.data.status, 'error');
  assert.match(r.json.data.detail, /numeric Property ID/);
  assert.equal(s.calls.length, 0);

  s = setup({ env: { GOOGLE_SA_JSON: '{"private_key":"-----BEGIN PRIVATE KEY-----secretish"}', GA4_PROPERTY_ID: PID } });
  r = await s.call();
  assert.equal(r.json.data.status, 'error');
  assert.match(r.json.data.detail, /not a service account key file/);
  assert.ok(!r.text.includes('secretish'));

  s = setup({ google: { tokenStatus: 400 } });
  r = await s.call();
  assert.equal(r.json.data.status, 'error');
  assert.match(r.json.data.detail, /Google refused the service account key \(invalid_grant/);
  assertNoSecrets([r.text, ...s.logs]);

  s = setup({ google: { gaStatus: { realtime: 403, report: 403 } } });
  r = await s.call();
  assert.equal(r.json.data.status, 'error');
  assert.match(r.json.data.detail, /add the service account email as a Viewer/);
  assert.equal(r.json.data.realtime, null);
  assert.equal(r.json.data.today, null);
  assert.equal(JSON.parse(s.logs[0]).code, 'GA4_403');
  assertNoSecrets([r.text, ...s.logs]);

  s = setup({ google: { gaStatus: { realtime: 404, report: 404 } } });
  r = await s.call();
  assert.match(r.json.data.detail, /GA4 property was not found/);

  // an error is cached too, so a wrong setup never hammers Google
  const n = s.calls.length;
  s.clock.t += 10_000;
  r = await s.call();
  assert.equal(r.json.data.cached, true);
  assert.equal(s.calls.length, n);
});

test('partial: realtime fails, today still shown with a plain note', async () => {
  const s = setup({ google: { gaStatus: { realtime: 429 } } });
  const r = await s.call();
  assert.equal(r.json.data.status, 'ok');
  assert.equal(r.json.data.realtime, null);
  assert.equal(r.json.data.today.sessions, 880);
  assert.match(r.json.data.detail, /^Live visitors could not be read: .*quota.*\.$/);
  assert.doesNotMatch(r.json.data.detail, /Live from Google Analytics/);
});

test('unreadable 200 from Google: that section fails, never shown as measured zeros', async () => {
  // realtime answers 200 with a cut-off body: realtime is null, today (readable) still shown
  let s = setup({ google: { badBody: { realtime: 'trunc' } } });
  let r = await s.call();
  assert.equal(r.json.data.status, 'ok');
  assert.equal(r.json.data.realtime, null);
  assert.equal(r.json.data.today.sessions, 880);
  assert.match(r.json.data.detail, /^Live visitors could not be read: Google Analytics sent an answer that could not be read/);
  assert.equal(JSON.parse(s.logs[0]).code, 'BAD_BODY');

  // every report unreadable: status error, no numbers at all
  for (const mode of ['trunc', 'array', 'timeout']) {
    s = setup({ google: { badBody: { realtime: mode, report: mode } } });
    r = await s.call();
    assert.equal(r.json.data.status, 'error', mode);
    assert.equal(r.json.data.realtime, null, mode);
    assert.equal(r.json.data.today, null, mode);
    assert.notEqual(r.json.data.detail, OK_DETAIL, mode);
    assert.match(r.json.data.detail, mode === 'timeout' ? /did not answer within 10 seconds/ : /could not be read/, mode);
    assertNoSecrets([r.text, ...s.logs]);
  }

  // the today reports cut off mid-read: today is null, live visitors still shown
  s = setup({ google: { badBody: { report: 'timeout' } } });
  r = await s.call();
  assert.equal(r.json.data.status, 'ok');
  assert.equal(r.json.data.today, null);
  assert.equal(r.json.data.realtime.active_users, 4321);
  assert.match(r.json.data.detail, /^Today's totals could not be read: Google Analytics did not answer within 10 seconds/);

  // the token endpoint answers 200 with garbage: an error, not an empty token sent to Google
  s = setup({ google: { badBody: { token: 'trunc' } } });
  r = await s.call();
  assert.equal(r.json.data.status, 'error');
  assert.equal(googleCalls(s.calls), 0);
  assert.match(r.json.data.detail, /could not be read/);
});

test('key events: keyEvents first, conversions after a 400, remembered for the next round', async () => {
  const s = setup({ google: { rejectKeyEvents: true } });
  const r = await s.call();
  assert.equal(r.json.data.status, 'ok');
  assert.equal(r.json.data.today.key_events, 33);
  const dateBodies = () => s.calls.filter((c) => c.body && c.url.endsWith(':runReport') && JSON.parse(c.body).dimensions[0].name === 'date').map((c) => JSON.parse(c.body).metrics.at(-1).name);
  assert.deepEqual(dateBodies(), ['keyEvents', 'conversions']);
  s.clock.t += CACHE_MS + 1;
  await s.call();
  assert.deepEqual(dateBodies(), ['keyEvents', 'conversions', 'conversions']);
});

test('today with no traffic yet: measured zeros, date in the property time zone', async () => {
  const s = setup({ google: { todayRows: false } });
  s.clock.t = Date.parse('2026-12-03T20:00:00Z');
  const r = await s.call();
  assert.deepEqual([r.json.data.today.date, r.json.data.today.sessions, r.json.data.today.key_events], ['2026-12-04', 0, 0]);
});

test('timeouts and network errors become plain messages', async () => {
  const reader = createLiveReader({
    env: (k) => ({ GOOGLE_SA_JSON: SA_JSON, GA4_PROPERTY_ID: PID })[k],
    fetch: async () => { const e = new Error('The operation timed out'); e.name = 'TimeoutError'; throw e; },
    now: () => T0,
    subtle: globalThis.crypto.subtle,
  });
  const { payload, code } = await reader.read();
  assert.equal(payload.status, 'error');
  assert.equal(code, 'TIMEOUT');
  assert.match(payload.detail, /did not answer within 10 seconds/);
});

test('CORS, methods, body limit', async () => {
  const s = setup();
  let r = await s.call({ method: 'OPTIONS' });
  assert.equal(r.status, 204);
  assert.equal(r.res.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(r.res.headers.get('access-control-allow-headers'), /authorization, apikey, content-type/);
  r = await s.call({ origin: 'https://evil.example.test' });
  assert.equal(r.res.headers.get('access-control-allow-origin'), null);
  r = await s.call({ method: 'GET' });
  assert.deepEqual(r.json, { ok: true, data: { service: 'dhiti-site-live', version: '1.1.0' } });
  r = await s.call({ method: 'PUT', body: '{}' });
  assert.equal(r.status, 405);
  r = await s.call({ body: 'x'.repeat(10_001) });
  assert.equal(r.status, 413);
  r = await s.call({ body: 'not json' });
  assert.equal(r.status, 200);
  assert.equal(dashboardOrigin('http://studio.example.test'), null);
  assert.equal(dashboardOrigin('https://studio.example.test/path'), 'https://studio.example.test');
  assert.equal(dashboardOrigin(''), null);
});

test('the Google calls carry the read-only scope only', async () => {
  const s = setup();
  await s.call();
  const t = s.calls.find((c) => c.url === TOKEN_URI);
  const claims = decode(new URLSearchParams(t.body).get('assertion').split('.')[1]);
  assert.equal(claims.scope, SCOPE);
  assert.equal(claims.iss, SA.client_email);
});
