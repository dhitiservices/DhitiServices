// Module 1 (Sales Intelligence): deterministic checks for a researched lead, run BEFORE scoring and loading.
// Nothing reaches the owner with a failed check. No AI here. Lead data never goes in git: lead JSON files live in
// a scratch folder and rows live only in Supabase.

export const SERVICES = ['Back-office operations', 'Accounts and finance support', 'Reporting and MIS',
  'Customer and partner support', 'Sales and marketing support', 'Quality and audit'];
export const AUDIENCES = ['Corporate travel and TMCs', 'Hotels and hospitality', 'OTAs and travel technology',
  'DMCs, tour operators and agencies'];
export const EVIDENCE_KINDS = ['funding', 'expansion', 'hiring', 'development', 'size', 'partnership', 'leadership',
  'pain', 'tech', 'other'];
export const SIZE_BANDS = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+', 'unknown'];
export const CONTACT_SOURCE_TYPES = ['news', 'company_site', 'public_filing', 'event', 'licensed'];
export const DRAFT_MAX_WORDS = 120;
// From playbook/quality-bar.md plus outreach rules: no em dash, no exclamation marks, no hype words.
export const BANNED_DRAFT = ['—', '!', 'delve', 'dive in', 'unlock', 'unleash', 'harness', 'game-chang', 'revolutionis',
  'transformative', 'seamless', 'robust', 'leverag', 'synerg', 'cutting-edge', 'state-of-the-art', 'best-in-class',
  'world-class', 'holistic', 'elevate', 'empower', 'supercharge', 'streamline', 'bespoke', 'tailored solutions',
  'one-stop', 'end-to-end', 'pain point', 'landscape', 'navigat', 'journey', 'pivotal', 'in today', "it's important"];

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s().-]{8,}\d)/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Text normalisation used for quote and name matching (same as the research fetcher). */
export function normText(t) {
  return String(t ?? '')
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normName(name) {
  return normText(name).toLowerCase().replace(/&/g, ' and ').replace(/\b(pvt|private|ltd|limited|llc|inc|fze|dmcc|group|the)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

export function domainOf(url) {
  if (!url) return null;
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
}

export function slugify(s) {
  return normText(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

const isHttps = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);
const isLinkedIn = (u) => /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(u || '');
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
function validDate(d, today) {
  if (!DATE_RE.test(d || '')) return false;
  const t = Date.parse(d + 'T00:00:00Z');
  return Number.isFinite(t) && d <= today;
}

/**
 * Raw research file -> canonical lead. Research files use 0-based evidence references (in pain_hypothesis
 * .evidence_refs and "[n]" in service_match.why); the canonical lead and the database use 1-based (idx 1..n),
 * which is what the owner sees.
 */
export function normaliseLead(raw, { slug } = {}) {
  if (!raw || typeof raw !== 'object' || !raw.company) throw new Error('not a lead file (no company)');
  const base = raw._meta?.refs_base === 1 ? 0 : 1; // add 1 to 0-based refs
  const shift = (txt) => String(txt || '').replace(/\[(\d+)\]/g, (_, n) => `[${Number(n) + base}]`);
  const c = raw.company;
  return {
    slug: slug || raw._meta?.file_key || slugify(c.name),
    company: {
      name: normText(c.name),
      website: c.website || null,
      domain: c.domain || domainOf(c.website),
      website_status: c.website_status || (c.website ? 'search_result' : 'unavailable'),
      website_source_url: c.website_source_url || null,
      hq_city: c.hq_city || null,
      hq_country: c.hq_country || null,
      regions_served: Array.isArray(c.regions_served) ? c.regions_served : [],
      category: c.category || 'other',
      size_band: c.size_band || 'unknown',
      size_source_url: c.size_source_url || null,
      summary: c.summary || '',
    },
    evidence: (raw.evidence || []).map((e, i) => ({ ...e, idx: i + 1 })),
    pain: {
      text: raw.pain_hypothesis?.text || '',
      label: raw.pain_hypothesis?.label || 'HYPOTHESIS',
      refs: (raw.pain_hypothesis?.evidence_refs || []).map((r) => Number(r) + base),
    },
    service: raw.service_match?.service,
    audience: raw.service_match?.audience,
    service_why: shift(raw.service_match?.why),
    contacts: raw.contacts || [],
    approach: raw.approach || {},
    confidence: raw.confidence || {},
  };
}

/**
 * Deterministic checks. `pageText(url)` returns the saved text of a source page (or null when it could not be
 * fetched). Returns { ok, errors[], warnings[], quote_checks: {idx: 'match'|'no_match'|'not_checked'} }.
 */
export function checkLead(lead, { today, pageText = () => null, knownSlugs = [], knownNames = [], knownDomains = [] } = {}) {
  const errors = [];
  const warnings = [];
  const quote_checks = {};
  const e = (m) => errors.push(m);
  if (!DATE_RE.test(today || '')) throw new Error('checkLead needs today as YYYY-MM-DD');
  const c = lead.company;

  if (!/^[a-z0-9-]{2,80}$/.test(lead.slug || '')) e('slug must be 2-80 lowercase letters, digits or dashes');
  if (!c.name) e('company name missing');
  if (!c.summary || c.summary.length > 280) e('summary missing or over 280 characters');
  if (c.website && !isHttps(c.website)) e('website must be an https URL or empty');
  if (c.website && !['verified', 'search_result'].includes(c.website_status)) e('website_status must say how the website was found');
  if (c.website_status === 'search_result' && !isHttps(c.website_source_url)) e('a website from a search needs website_source_url');
  if (!SIZE_BANDS.includes(c.size_band)) e(`size_band must be one of ${SIZE_BANDS.join(', ')}`);
  if (c.size_band !== 'unknown' && !isHttps(c.size_source_url)) e('a known size needs size_source_url');
  if (!c.hq_country) warnings.push('HQ country not stated in the sources');
  if (!c.website) warnings.push('website not available');

  // duplicates (against the batch so far and the database)
  if (knownSlugs.includes(lead.slug)) e(`duplicate: slug ${lead.slug} already exists`);
  if (knownNames.includes(normName(c.name))) e(`duplicate: company ${c.name} already exists`);
  if (c.domain && knownDomains.includes(c.domain)) e(`duplicate: domain ${c.domain} already exists`);

  // evidence
  const ev = lead.evidence || [];
  if (ev.length < 1) e('at least one evidence item is required');
  const verifiedEvidence = ev.filter((x) => !x.is_hypothesis);
  if (verifiedEvidence.length < 1) e('at least one evidence item must be a sourced fact, not a hypothesis');
  for (const x of ev) {
    const p = `evidence [${x.idx}]`;
    if (!EVIDENCE_KINDS.includes(x.kind)) e(`${p}: kind ${x.kind} not allowed`);
    if (!x.claim) e(`${p}: claim missing`);
    if (!isHttps(x.source_url)) e(`${p}: source_url must be https`);
    if (isLinkedIn(x.source_url)) e(`${p}: LinkedIn is not a source (no LinkedIn scraping)`);
    if (!x.quote || x.quote.length > 300) e(`${p}: quote missing or over 300 characters`);
    if (!validDate(x.verified_on, today)) e(`${p}: verified_on must be a real date, not in the future`);
    if (x.published_date != null && !validDate(x.published_date, today)) e(`${p}: published_date must be a real date, not in the future`);
    const page = x.source_url ? pageText(x.source_url) : null;
    if (page == null) {
      quote_checks[x.idx] = 'not_checked';
      e(`${p}: source page could not be read, so the quote is unchecked`);
    } else if (normText(page).includes(normText(x.quote))) {
      quote_checks[x.idx] = 'match';
    } else {
      quote_checks[x.idx] = 'no_match';
      e(`${p}: quote not found on the source page`);
    }
  }

  // pain, service
  if (!lead.pain.text) e('likely pain missing');
  if (!['HYPOTHESIS', 'EVIDENCED'].includes(lead.pain.label)) e('pain label must be HYPOTHESIS or EVIDENCED');
  const refOk = (r) => Number.isInteger(r) && r >= 1 && r <= ev.length;
  if (!lead.pain.refs.length) e('likely pain must cite at least one evidence item');
  for (const r of lead.pain.refs) if (!refOk(r)) e(`likely pain cites evidence [${r}], which does not exist`);
  if (lead.pain.label === 'EVIDENCED' && !lead.pain.refs.every((r) => ev[r - 1] && !ev[r - 1].is_hypothesis)) {
    e('pain marked EVIDENCED must cite sourced facts only');
  }
  if (!SERVICES.includes(lead.service)) e(`service must be one of the six services (got ${lead.service})`);
  if (!AUDIENCES.includes(lead.audience)) e(`audience must be one of the four audiences (got ${lead.audience})`);
  if (!lead.service_why || lead.service_why.length > 300) e('why this service: missing or over 300 characters');
  for (const m of lead.service_why.matchAll(/\[(\d+)\]/g)) if (!refOk(Number(m[1]))) e(`why this service cites [${m[1]}], which does not exist`);

  // contacts: business contacts from public sources, never guessed, never LinkedIn
  for (const ct of lead.contacts) {
    const p = `contact ${ct.name || '?'}`;
    if (!ct.name || !ct.title) e(`${p}: name and title are required`);
    if (!isHttps(ct.source_url)) e(`${p}: source_url must be https`);
    if (isLinkedIn(ct.source_url)) e(`${p}: LinkedIn is not an allowed source`);
    if (!CONTACT_SOURCE_TYPES.includes(ct.source_type)) e(`${p}: source_type must be one of ${CONTACT_SOURCE_TYPES.join(', ')}`);
    if (!validDate(ct.verified_on, today)) e(`${p}: verified_on must be a real date`);
    for (const k of Object.keys(ct)) {
      if (/email|phone|mobile/i.test(k)) e(`${p}: field "${k}" is not allowed (no emails or phone numbers are stored)`);
      if (typeof ct[k] === 'string' && k !== 'source_url' && !DATE_RE.test(ct[k]) && (EMAIL_RE.test(ct[k]) || PHONE_RE.test(ct[k]))) e(`${p}: "${k}" looks like an email or phone number`);
    }
    const page = ct.source_url ? pageText(ct.source_url) : null;
    if (page == null) e(`${p}: source page could not be read`);
    else if (!normText(page).toLowerCase().includes(normText(ct.name).toLowerCase())) e(`${p}: name not found on the source page`);
  }
  if (!lead.contacts.length) warnings.push('no decision-maker found in public sources');

  // approach and draft
  const a = lead.approach;
  if (!a.angle) e('approach angle missing');
  const d = a.outreach_draft || '';
  if (!d) e('outreach draft missing');
  if (words(d) > DRAFT_MAX_WORDS) e(`outreach draft is ${words(d)} words (max ${DRAFT_MAX_WORDS})`);
  const low = d.toLowerCase();
  for (const b of BANNED_DRAFT) if (low.includes(b)) e(`outreach draft uses "${b}"`);
  if (EMAIL_RE.test(d) || PHONE_RE.test(d)) e('outreach draft must not contain an email or phone number');
  if (!['high', 'medium', 'low'].includes(lead.confidence.level)) e('confidence level must be high, medium or low');
  if (!lead.confidence.reason) e('confidence reason missing');

  return { ok: errors.length === 0, errors, warnings, quote_checks };
}
