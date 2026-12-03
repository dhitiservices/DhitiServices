// Module 1 (Sales Intelligence): lead score 0-100, computed by this script, never by AI.
// Weights (owner brief, 3 Dec 2026): ICP fit 30, need 25, service fit 20, timing 15, data confidence 10.
// Every point is explained in `parts` so the owner can see why a lead scored what it did.

export const SCORE_VERSION = 'leads-score-v2';

// Markets from playbook/quality-bar.md "Who we write for" (owner, 3 Dec 2026: Dhiti wants international clients as much
// as Indian ones). v2: the core English-speaking and Gulf markets score the same as India.
const PRIMARY = ['india', 'uk', 'united kingdom', 'usa', 'united states', 'us', 'uae', 'united arab emirates', 'saudi arabia',
  'australia', 'canada', 'singapore', 'ireland', 'new zealand'];
const SECONDARY = ['qatar', 'oman', 'bahrain', 'kuwait', 'germany', 'france', 'italy', 'spain', 'netherlands', 'switzerland',
  'belgium', 'portugal', 'austria', 'sweden', 'denmark', 'norway', 'finland', 'poland', 'greece', 'south africa',
  'malaysia', 'hong kong', 'japan'];
const SIZE_POINTS = { '11-50': 10, '51-200': 10, '201-500': 10, '501-1000': 7, '1000+': 4, '1-10': 3, unknown: 4 };
// Need signals: what the evidence says is changing. Facts only (hypotheses earn nothing).
const NEED_POINTS = { expansion: 9, hiring: 9, funding: 9, pain: 9, development: 6, partnership: 5, leadership: 4, tech: 4, size: 3, other: 3 };

function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

/** lead = canonical lead (checks.normaliseLead); quoteChecks = {idx: 'match'|...}; today = YYYY-MM-DD. */
export function scoreLead(lead, { today, quoteChecks = {} } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today || '')) throw new Error('scoreLead needs today as YYYY-MM-DD');
  const c = lead.company;
  const ev = lead.evidence || [];
  const facts = ev.filter((x) => !x.is_hypothesis && quoteChecks[x.idx] !== 'no_match');

  // ICP fit (30): one of the four audiences (10), market (10), size (10)
  const country = String(c.hq_country || '').toLowerCase().trim();
  const market = !country ? 2 : PRIMARY.includes(country) ? 10 : SECONDARY.includes(country) ? 8 : 5;
  const icp = { audience: lead.audience ? 10 : 0, market, size: SIZE_POINTS[c.size_band] ?? 4 };

  // Need (25): sourced facts the likely pain rests on
  const cited = [...new Set(lead.pain.refs)].map((r) => ev[r - 1]).filter((x) => x && facts.includes(x));
  const needRaw = cited.reduce((s, x) => s + (NEED_POINTS[x.kind] ?? 3), 0);
  const need = Math.min(25, needRaw);

  // Service fit (20): the "why" cites sourced facts
  const whyRefs = [...new Set([...String(lead.service_why).matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])))]
    .filter((r) => ev[r - 1] && facts.includes(ev[r - 1]));
  const service = whyRefs.length >= 2 ? 20 : whyRefs.length === 1 ? 13 : lead.service ? 5 : 0;

  // Timing (15): age of the newest dated fact
  const dates = facts.map((x) => x.published_date).filter(Boolean).sort();
  const newest = dates.length ? dates[dates.length - 1] : null;
  const age = newest ? daysBetween(newest, today) : null;
  const timing = age == null ? 0 : age <= 45 ? 15 : age <= 90 ? 12 : age <= 180 ? 8 : age <= 365 ? 4 : 0;

  // Data confidence (10)
  const dc = {
    contact: lead.contacts.length ? 4 : 0,
    website: c.website_status === 'verified' ? 3 : c.website_status === 'search_result' ? 2 : 0,
    hq: c.hq_country ? 1 : 0,
    size: c.size_band && c.size_band !== 'unknown' ? 1 : 0,
    quotes: ev.length && ev.every((x) => quoteChecks[x.idx] === 'match') ? 1 : 0,
  };

  const parts = {
    icp: { points: icp.audience + icp.market + icp.size, max: 30, detail: icp },
    need: { points: need, max: 25, detail: { cited_facts: cited.map((x) => x.idx), raw: needRaw } },
    service: { points: service, max: 20, detail: { cited_facts: whyRefs } },
    timing: { points: timing, max: 15, detail: { newest_fact: newest, age_days: age } },
    data_confidence: { points: Object.values(dc).reduce((a, b) => a + b, 0), max: 10, detail: dc },
  };
  const score = Object.values(parts).reduce((s, p) => s + p.points, 0);
  return { score: Math.max(0, Math.min(100, Math.round(score))), parts, version: SCORE_VERSION, as_of: today };
}
