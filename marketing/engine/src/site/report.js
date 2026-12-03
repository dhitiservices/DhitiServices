// Module 2 (Website & SEO weekly report): builds the Monday report from what the collectors just MEASURED plus the
// state kept from the previous report (GitHub Actions cache). Deterministic: no AI, no estimates. Anything without
// data is labelled UNAVAILABLE with the reason; a week-on-week change is shown only when both weeks were measured.
import { addDays } from './common.js';
import { CHECKS } from './crawl.js';

/**
 * What counts as a material change (the summary says exactly "nothing material" when none applies).
 * A metric change is material when it moves by at least `pct` percent AND by at least its absolute minimum.
 */
export const THRESHOLDS = {
  pct: 20,
  min_abs: { gsc_clicks: 10, gsc_impressions: 100, ga4_sessions: 20, ga4_users: 20, ga4_engaged_sessions: 10, ga4_key_events: 2 },
  position_places: 2, // average Search position moved by 2 or more places...
  position_min_impressions: 100, // ...with at least this many impressions in both weeks
  psi_points: 10, // a PageSpeed score moved by 10 or more points
  new_issues: 3, // 3 or more new issues, or any new high-severity issue
  fixed_issues: 1, // any issue fixed
};

const SOURCE_LABEL = { gsc: 'Search Console', ga4: 'Google Analytics (GA4)', psi: 'PageSpeed Insights', crawl: 'Site crawl checks', uptime: 'Uptime checks' };
const SEV_RANK = { high: 0, medium: 1, low: 2 };
export const issueKey = (i) => `${i.check_key} ${i.url}`;

/** Monday (YYYY-MM-DD) of the last complete Monday-to-Sunday week before `today` (on a Monday: 7 days ago). */
export function lastWeekStart(today) {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(today, -((dow + 6) % 7) - 7);
}

const pct = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);
const fmtNum = (v) => (Number.isInteger(v) ? v.toLocaleString('en-IN') : String(v));

function headlineItem({ key, label, source, unit = 'count', cur, prev, period, prevPeriod, reason, betterLow = false }) {
  if (cur == null) return { key, label, source, unit, status: 'UNAVAILABLE', value: null, reason };
  const item = { key, label, source, unit, status: 'MEASURED', value: cur, period };
  if (prev != null) {
    item.previous = prev;
    item.previous_period = prevPeriod;
    item.change = Math.round((cur - prev) * 100) / 100;
    item.change_pct = pct(cur, prev);
    if (betterLow) item.better = cur < prev ? 'better' : cur > prev ? 'worse' : 'same';
  } else {
    item.change = null;
    item.change_note = 'UNAVAILABLE: no measured previous week to compare';
  }
  return item;
}

function changeText(item) {
  const dir = item.change > 0 ? 'up' : 'down';
  const p = item.change_pct != null ? `${Math.abs(item.change_pct)}%` : `${Math.abs(item.change)}`;
  return `${item.label} ${dir} ${p} (${fmtNum(item.previous)} to ${fmtNum(item.value)})`;
}

/**
 * opts: today (IST YYYY-MM-DD), sources {gsc,ga4,psi,crawl,uptime}, gsc {weeks, topPages}, ga4 {weeks},
 * metrics (everything collected this run), issues (found this run), checked {check_keys, urls},
 * uptime {results}, psi {results}, state (previous state file or null), now (Date).
 * Returns {week_start, data, state} where state is what to keep for next week.
 */
export function buildReport({ today, sources, gsc = {}, ga4 = {}, metrics = [], issues = [], checked = { check_keys: [], urls: [] },
  uptime = {}, state = null, now = new Date() }) {
  const weekStart = lastWeekStart(today);
  const weekEnd = addDays(weekStart, 6);
  // Compare with the last report of an EARLIER week (a second report in the same week compares with the one before).
  const stored = state?.last_report || null;
  const prevReport = stored && stored.week_start === weekStart ? stored.prior || null : stored;
  const headline = [];
  const material = [];

  // Search Console (lags 2 to 3 days, so its week is the latest 7 days with data)
  const gw = gsc.weeks;
  const gscReason = sources.gsc?.status !== 'ok' ? `UNAVAILABLE: ${sources.gsc?.detail || 'Search Console not connected'}` : 'UNAVAILABLE: Search Console returned no data for this week';
  const gPeriod = gw?.cur ? { start: gw.cur.start, end: gw.cur.end } : null;
  const gPrevPeriod = gw?.prev ? { start: gw.prev.start, end: gw.prev.end } : null;
  const g = (k) => gw?.cur?.[k] ?? null;
  const gp = (k) => gw?.prev?.[k] ?? null;
  headline.push(headlineItem({ key: 'gsc_clicks', label: 'Search clicks', source: 'gsc', cur: g('clicks'), prev: gp('clicks'), period: gPeriod, prevPeriod: gPrevPeriod, reason: gscReason }));
  headline.push(headlineItem({ key: 'gsc_impressions', label: 'Search impressions', source: 'gsc', cur: g('impressions'), prev: gp('impressions'), period: gPeriod, prevPeriod: gPrevPeriod, reason: gscReason }));
  headline.push(headlineItem({ key: 'gsc_ctr', label: 'Search click-through rate', source: 'gsc', unit: 'percent',
    cur: g('ctr') == null ? null : Math.round(g('ctr') * 1000) / 10, prev: gp('ctr') == null ? null : Math.round(gp('ctr') * 1000) / 10, period: gPeriod, prevPeriod: gPrevPeriod, reason: gscReason }));
  headline.push(headlineItem({ key: 'gsc_position', label: 'Average Search position', source: 'gsc', unit: 'position', cur: g('position'), prev: gp('position'), period: gPeriod, prevPeriod: gPrevPeriod, reason: gscReason, betterLow: true }));

  // GA4 (the Monday to Sunday week)
  const aw = ga4.weeks;
  const ga4Reason = sources.ga4?.status !== 'ok' ? `UNAVAILABLE: ${sources.ga4?.detail || 'GA4 not connected'}` : 'UNAVAILABLE: GA4 returned no data for this week';
  const aPeriod = aw?.cur ? { start: aw.cur.start, end: aw.cur.end } : null;
  const aPrevPeriod = aw?.prev ? { start: aw.prev.start, end: aw.prev.end } : null;
  for (const [key, label, k] of [['ga4_sessions', 'Website visits (sessions)', 'sessions'], ['ga4_users', 'Visitors (users)', 'total_users'],
    ['ga4_engaged_sessions', 'Engaged visits', 'engaged_sessions'], ['ga4_key_events', 'Key events (enquiries and other goals)', 'key_events']]) {
    headline.push(headlineItem({ key, label, source: 'ga4', cur: aw?.cur?.[k] ?? null, prev: aw?.prev?.[k] ?? null, period: aPeriod, prevPeriod: aPrevPeriod, reason: ga4Reason }));
  }

  // material metric changes
  for (const item of headline) {
    if (item.status !== 'MEASURED' || item.change == null || item.change === 0) continue;
    if (item.key === 'gsc_position') {
      const imp = headline.find((h) => h.key === 'gsc_impressions');
      if (Math.abs(item.change) >= THRESHOLDS.position_places && imp?.value >= THRESHOLDS.position_min_impressions && imp?.previous >= THRESHOLDS.position_min_impressions) {
        material.push(`Average Search position ${item.change < 0 ? 'improved' : 'worsened'} by ${Math.abs(item.change)} places (${item.previous} to ${item.value})`);
      }
      continue;
    }
    const minAbs = THRESHOLDS.min_abs[item.key];
    if (minAbs == null) continue;
    const bigPct = item.change_pct == null ? true : Math.abs(item.change_pct) >= THRESHOLDS.pct;
    if (bigPct && Math.abs(item.change) >= minAbs) material.push(changeText(item));
  }

  // Uptime and crawl (measured this run)
  const up = uptime.results || [];
  const home = up.find((r) => r.path === '/');
  if (sources.uptime?.status === 'ok' && home) {
    headline.push({ key: 'uptime_home', label: 'Home page up at check time', source: 'uptime', unit: 'boolean', status: 'MEASURED', value: home.status === 200 ? 1 : 0, period: { start: today, end: today } });
    if (home.status === 200) headline.push({ key: 'home_response_ms', label: 'Home page response time', source: 'uptime', unit: 'ms', status: 'MEASURED', value: home.ms, period: { start: today, end: today } });
    const down = up.filter((r) => r.status !== 200);
    if (down.length) material.push(`${down.map((r) => r.path).join(', ')} ${down.length > 1 ? 'were' : 'was'} down at check time (${down.map((r) => r.status || 'no response').join(', ')})`);
  } else {
    headline.push({ key: 'uptime_home', label: 'Home page up at check time', source: 'uptime', unit: 'boolean', status: 'UNAVAILABLE', value: null, reason: `UNAVAILABLE: ${sources.uptime?.detail || 'uptime not checked'}` });
  }
  // Weekly uptime: the share of the daily key-page checks (kept in the state) that answered 200 during the week.
  const log = (state?.uptime_log || []).filter((e) => e.day >= weekStart && e.day <= weekEnd && e.total > 0);
  const upChecks = log.reduce((a, e) => a + e.up, 0);
  const allChecks = log.reduce((a, e) => a + e.total, 0);
  headline.push(allChecks
    ? { key: 'uptime_pct', label: 'Uptime (daily checks of key pages)', source: 'uptime', unit: 'percent', status: 'MEASURED', value: Math.round((upChecks / allChecks) * 1000) / 10,
      checks: allChecks, days: log.length, period: { start: weekStart, end: weekEnd } }
    : { key: 'uptime_pct', label: 'Uptime (daily checks of key pages)', source: 'uptime', unit: 'percent', status: 'UNAVAILABLE', value: null,
      reason: 'UNAVAILABLE: no daily uptime checks kept for that week yet' });
  const crawlMetric = (name) => metrics.find((m) => m.source === 'crawl' && m.metric === name && m.dimension === '')?.value ?? null;
  if (sources.crawl?.status === 'ok') {
    headline.push({ key: 'pages_ok', label: 'Pages that loaded correctly', source: 'crawl', unit: 'count', status: 'MEASURED', value: crawlMetric('pages_ok'), of: crawlMetric('pages_checked'), period: { start: today, end: today } });
  } else {
    headline.push({ key: 'pages_ok', label: 'Pages that loaded correctly', source: 'crawl', unit: 'count', status: 'UNAVAILABLE', value: null, reason: `UNAVAILABLE: ${sources.crawl?.detail || 'crawl did not run'}` });
  }

  // Issues: open now, new and fixed since the last report (from the kept state)
  const bySev = { high: 0, medium: 0, low: 0 };
  for (const i of issues) bySev[i.severity]++;
  const curKeys = new Set(issues.map(issueKey));
  const issuesOut = { status: sources.crawl?.status === 'ok' ? 'MEASURED' : 'UNAVAILABLE', open: issues.length, ...bySev, by_severity: bySev, new: null, fixed: null };
  let newKeys = new Set();
  if (sources.crawl?.status !== 'ok') {
    issuesOut.reason = `UNAVAILABLE: ${sources.crawl?.detail || 'crawl did not run'}`;
  } else if (prevReport?.issue_keys) {
    const prevKeys = new Set(prevReport.issue_keys);
    const ck = new Set(checked.check_keys);
    const cu = new Set(checked.urls);
    newKeys = new Set([...curKeys].filter((k) => !prevKeys.has(k)));
    const fixed = [...prevKeys].filter((k) => {
      if (curKeys.has(k)) return false;
      const sp = k.indexOf(' ');
      return ck.has(k.slice(0, sp)) && cu.has(k.slice(sp + 1));
    });
    issuesOut.new = newKeys.size;
    issuesOut.fixed = fixed.length;
    issuesOut.compared_with = prevReport.week_start;
    const newHigh = issues.filter((i) => newKeys.has(issueKey(i)) && i.severity === 'high').length;
    if (newHigh) material.push(`${newHigh} new high-severity website issue${newHigh > 1 ? 's' : ''}`);
    else if (newKeys.size >= THRESHOLDS.new_issues) material.push(`${newKeys.size} new website issues`);
    if (fixed.length >= THRESHOLDS.fixed_issues) material.push(`${fixed.length} website issue${fixed.length > 1 ? 's' : ''} fixed`);
  } else {
    issuesOut.new_fixed_note = 'UNAVAILABLE: first report, no earlier week to compare (the dashboard issue list shows first-seen dates)';
  }
  const topIssues = [...issues]
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || (newKeys.has(issueKey(b)) - newKeys.has(issueKey(a))) || a.check_key.localeCompare(b.check_key) || a.url.localeCompare(b.url))
    .slice(0, 5)
    .map((i) => ({ check_key: i.check_key, url: i.url, severity: i.severity, detail: i.detail, what_to_do: CHECKS[i.check_key]?.todo || '', new: newKeys.has(issueKey(i)) }));
  headline.push({ key: 'open_issues', label: 'Open website issues', source: 'crawl', unit: 'count', status: issuesOut.status, value: issuesOut.status === 'MEASURED' ? issues.length : null,
    by_severity: bySev, ...(issuesOut.reason ? { reason: issuesOut.reason } : {}) });

  // PageSpeed Insights
  const psiNow = {};
  for (const m of metrics.filter((x) => x.source === 'psi')) (psiNow[m.dimension] ??= {})[m.metric] = m.value;
  const prevPsi = prevReport?.psi || null;
  const psiOut = { status: Object.keys(psiNow).length ? 'MEASURED' : 'UNAVAILABLE', by_page: [] };
  if (!Object.keys(psiNow).length) psiOut.reason = `UNAVAILABLE: ${sources.psi?.detail || 'PageSpeed Insights did not run'}`;
  for (const [dim, vals] of Object.entries(psiNow).sort()) {
    const [strategy, ...rest] = dim.split(':');
    const page = { page: rest.join(':'), strategy, ...vals };
    const before = prevPsi?.[dim];
    if (before) {
      page.previous = {};
      for (const s of ['performance', 'accessibility', 'best_practices', 'seo']) {
        if (before[s] == null || vals[s] == null) continue;
        page.previous[s] = before[s];
        const d = vals[s] - before[s];
        if (Math.abs(d) >= THRESHOLDS.psi_points) material.push(`${strategy === 'mobile' ? 'Mobile' : 'Desktop'} ${s.replace('_', ' ')} score on ${page.page} ${d > 0 ? 'rose' : 'fell'} ${Math.abs(d)} points (${before[s]} to ${vals[s]})`);
      }
    } else page.change_note = 'UNAVAILABLE: no measured previous week';
    psiOut.by_page.push(page);
  }
  // Per strategy: the mean of the pages tested this run (each value MEASURED by PageSpeed), with the page count.
  for (const strategy of ['mobile', 'desktop']) {
    const rows = psiOut.by_page.filter((p) => p.strategy === strategy);
    if (!rows.length) continue;
    const avg = (k, d = 0) => { const xs = rows.map((r) => r[k]).filter(Number.isFinite); return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10 ** d) / 10 ** d : null; };
    psiOut[strategy] = { pages: rows.length, basis: `average of ${rows.length} page(s) tested`, performance: avg('performance'), accessibility: avg('accessibility'),
      best_practices: avg('best_practices'), seo: avg('seo'), lcp_ms: avg('lcp_ms'), cls: avg('cls', 3), tbt_ms: avg('tbt_ms') };
  }
  const homeMobile = psiNow['mobile:/'];
  headline.push(homeMobile?.performance != null
    ? headlineItem({ key: 'psi_mobile_performance', label: 'Home page mobile performance score', source: 'psi', unit: 'score', cur: homeMobile.performance,
      prev: prevPsi?.['mobile:/']?.performance ?? null, period: { start: today, end: today }, prevPeriod: prevReport ? { start: prevReport.psi_day, end: prevReport.psi_day } : null })
    : { key: 'psi_mobile_performance', label: 'Home page mobile performance score', source: 'psi', unit: 'score', status: 'UNAVAILABLE', value: null, reason: psiOut.reason || 'UNAVAILABLE: home page not tested' });

  // Source connections that changed since the last report
  for (const [k, s] of Object.entries(sources)) {
    const before = prevReport?.sources?.[k];
    if (!before || before === s.status) continue;
    if (s.status === 'ok') material.push(`${SOURCE_LABEL[k]} is now working`);
    else if (before === 'ok') material.push(`${SOURCE_LABEL[k]} stopped working (${s.status === 'error' ? 'error' : 'not connected'})`);
  }

  // Search detail (top 5 pages and queries, MEASURED for the Search Console week)
  const top = (prefix) => {
    const rows = metrics.filter((m) => m.source === 'gsc' && m.metric === `${prefix}_clicks_7d`);
    return rows.sort((a, b) => b.value - a.value || a.dimension.localeCompare(b.dimension)).slice(0, 5).map((r) => {
      const get = (k) => metrics.find((m) => m.source === 'gsc' && m.metric === `${prefix}_${k}_7d` && m.dimension === r.dimension)?.value ?? null;
      return { [prefix]: r.dimension, clicks: r.value, impressions: get('impressions'), ctr_pct: get('ctr') == null ? null : Math.round(get('ctr') * 1000) / 10, position: get('position') };
    });
  };
  const search = sources.gsc?.status === 'ok' && gsc.window
    ? { status: 'MEASURED', period: gsc.window, top_pages: top('page'), top_queries: top('query') }
    : { status: 'UNAVAILABLE', reason: gscReason };

  // What we cannot measure yet
  const cannot = [];
  for (const [k, s] of Object.entries(sources)) if (s.status !== 'ok') cannot.push(`${SOURCE_LABEL[k]}: ${s.status === 'not_connected' ? 'not connected' : 'failed'} (${s.detail})`);
  if (sources.gsc?.status !== 'ok') cannot.push('Search clicks, impressions, rankings and the queries people use to find the site (needs Search Console).');
  if (sources.ga4?.status !== 'ok') cannot.push('Visits, visitors and enquiries from the website (needs GA4).');
  cannot.push('LinkedIn page and post analytics (no LinkedIn connection in this report).');
  cannot.push('Backlinks and competitor rankings (no free, reliable source; never estimated).');

  const summary = material.length ? `${material.slice(0, 4).join('; ')}${material.length > 4 ? `; and ${material.length - 4} more` : ''}.` : 'nothing material';
  const data = {
    version: 1,
    generated_at: now.toISOString(),
    week_start: weekStart,
    week_end: weekEnd,
    summary,
    nothing_material: material.length === 0,
    material,
    thresholds: THRESHOLDS,
    headline,
    issues: issuesOut,
    top_issues: topIssues,
    psi: psiOut,
    search,
    sources,
    cannot_measure: cannot,
  };
  const nextState = {
    ...(state || {}),
    last_report: {
      week_start: weekStart,
      issue_keys: sources.crawl?.status === 'ok' ? [...curKeys].sort() : prevReport?.issue_keys ?? null,
      psi: Object.keys(psiNow).length ? psiNow : prevReport?.psi ?? null,
      psi_day: Object.keys(psiNow).length ? today : prevReport?.psi_day ?? null,
      sources: Object.fromEntries(Object.entries(sources).map(([k, s]) => [k, s.status])),
      prior: prevReport ? { ...prevReport, prior: null } : null,
    },
  };
  return { week_start: weekStart, data, state: nextState };
}
