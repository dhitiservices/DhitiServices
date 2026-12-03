// Module 2 (Website & SEO weekly report): shared helpers for the site collectors.
// No AI and no estimates: these helpers only fetch, time and format. Nothing here ever changes the website.

export const UA = 'DhitiSiteCheck/1.0 (+https://www.dhitiservices.com/; read-only site health check)';
export const CANONICAL_ORIGIN = 'https://www.dhitiservices.com';
export const SOURCE_STATUSES = ['ok', 'not_connected', 'error'];

const IST_MS = 5.5 * 3600e3;

/** Today's date in India (IST) as YYYY-MM-DD. */
export function istDate(now = new Date()) {
  return new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
}
/** True when `now` falls on a Monday in IST (weekly report day). */
export function isMondayIST(now = new Date()) {
  return new Date(now.getTime() + IST_MS).getUTCDay() === 1;
}
/** YYYY-MM-DD plus n days (n may be negative). */
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** A source result as the site function expects it. Detail is scrubbed and capped. */
export function source(status, detail = '') {
  if (!SOURCE_STATUSES.includes(status)) throw new Error(`bad source status ${status}`);
  return { status, detail: scrub(String(detail)).slice(0, 500) };
}

// Secret values seen in this process are redacted from every detail, note and log line we produce.
const secrets = new Set();
export function registerSecret(v) {
  if (typeof v === 'string' && v.length >= 8) secrets.add(v);
}
export function scrub(s) {
  let out = String(s ?? '');
  for (const v of secrets) out = out.split(v).join('[redacted]');
  return out
    .replace(/([?&](?:key|token|access_token|api_key)=)[^&\s"']+/gi, '$1[redacted]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g, '$1[redacted]')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[redacted key]');
}

/** Runs fn over items with at most `limit` in flight. Results keep the input order. */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

/**
 * One HTTP request, never following redirects (the caller follows them so chains can be measured).
 * Returns {status, ms, headers (lower-case object), location, body|null, error|null}. Never throws.
 * `body` is read only when readBody is true, capped at maxBytes.
 */
export async function request(url, { method = 'GET', fetchImpl = globalThis.fetch, timeoutMs = 20000, readBody = true,
  maxBytes = 3_000_000, headers = {} } = {}) {
  const t0 = performance.now();
  try {
    const r = await fetchImpl(url, { method, redirect: 'manual', headers: { 'user-agent': UA, accept: '*/*', ...headers },
      signal: AbortSignal.timeout(timeoutMs) });
    const hdrs = {};
    r.headers?.forEach?.((v, k) => { hdrs[k.toLowerCase()] = v; });
    let body = null;
    if (readBody && method !== 'HEAD') {
      const txt = await r.text();
      body = txt.length > maxBytes ? txt.slice(0, maxBytes) : txt;
    } else {
      try { await r.body?.cancel?.(); } catch { /* ignore */ }
    }
    const ms = Math.round(performance.now() - t0);
    return { status: r.status, ms, headers: hdrs, location: hdrs.location || null, body, error: null };
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    const msg = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `timeout after ${timeoutMs} ms` : (e?.cause?.code || e?.message || String(e));
    return { status: 0, ms, headers: {}, location: null, body: null, error: scrub(msg) };
  }
}

/**
 * Follows redirects by hand (max 5 hops). Returns the final response plus `chain`: [{url, status}] for every hop
 * that redirected, and `finalUrl`. ms is the total time.
 */
export async function follow(url, opts = {}) {
  const chain = [];
  let cur = url;
  let total = 0;
  for (let hop = 0; hop <= 5; hop++) {
    const r = await request(cur, opts);
    total += r.ms;
    if (r.status >= 300 && r.status < 400 && r.location) {
      chain.push({ url: cur, status: r.status });
      let nextUrl;
      try { nextUrl = new URL(r.location, cur).href; } catch { return { ...r, ms: total, chain, finalUrl: cur, error: 'bad redirect location' }; }
      if (chain.some((c) => c.url === nextUrl)) return { ...r, ms: total, chain, finalUrl: nextUrl, error: 'redirect loop' };
      cur = nextUrl;
      continue;
    }
    return { ...r, ms: total, chain, finalUrl: cur };
  }
  return { status: 0, ms: total, headers: {}, location: null, body: null, chain, finalUrl: cur, error: 'more than 5 redirects' };
}

/** Rounded mean, or null for an empty list. */
export function mean(nums) {
  const xs = nums.filter((n) => Number.isFinite(n));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
