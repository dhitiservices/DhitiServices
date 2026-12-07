// Regulation posts: a faster re-check (owner step 4, Dec 2026; playbook/revisions.md section 9).
//
// A REGULATION POST is a live blog post that states a rule a regulator or a law sets. The rule (documented in
// playbook/planning.md section 0b and playbook/revisions.md section 9):
//   1. frontmatter `regulation: true` makes a post one; `regulation: false` makes it NOT one (the owner's or the
//      editor's override wins over the words below);
//   2. otherwise a post is one when a regulator or law name (REGULATORS: DGCA, GST/CGST/IGST/SGST, IATA, BSP, RBI,
//      FEMA, TDS, income tax, DPDP, GDPR) appears in its title, seo_title, description, slug or a `##`/`###` heading,
//      or a law word (LAW_WORDS: law, regulation, regulatory, circular, notification, gazette, statute, statutory,
//      "data protection", "privacy law", and plurals; "Act"/"Acts" with a capital A) appears in its title, seo_title, description or slug. Whole words, any
//      letter case except "Act". "rule" alone does NOT count: operations posts say "field rules", "fare rules",
//      "matching rules" all the time. A post about a rule that names none of these gets `regulation: true` by hand.
//
// A regulation post is DUE for a re-check REGULATION_RECHECK_DAYS (60) days after its last check; any other post keeps
// the general refresh interval (about 6 months, GENERAL_REFRESH_DAYS). The last check is the latest of the post's
// `last_checked` (a re-check that found no change), `updated` (an update, which re-verifies every claim) and `date`.
//
// A re-check reads every rule the post states against the OFFICIAL source (OFFICIAL_SOURCE_HOSTS, fetched by the
// engine with fetch-source) and writes recheck.json:
//   { slug, checked_on: "YYYY-MM-DD", live_sha256 (from regulation-due), rules: [
//       { rule, status: "unchanged" | "changed", old_text (the sentence on the live page), new_text (changed only: the
//         sentence in the update), source_url (official), source_title, quote (words on that page that state the
//         rule as it is now) } ] }
// Either way the re-check goes to Review with `save-blog --refresh <slug> --reason regulation --recheck recheck.json`:
//   - a changed rule: an update whose owner note shows, for each changed rule, the old text, the new text and the
//     official link; `last_checked` is the re-check day and `updated` the go-live day, as for any update;
//   - no change: a CHECK-ONLY update: the text, title and `updated` stay exactly as live, only `last_checked`
//     changes, and the owner note lists the rules and links that were checked.
// Nothing reaches the site before the owner approves it (sessions never commit to the site; the publisher does).
// Pure functions here; the CLI and the source checks are in cli.js.
import { strictForm } from './claims-core.js';
import { addDays } from './util.js';
import { OPEN_UPDATE_STATUSES } from './search-insights.js';

export const REGULATION_RECHECK_DAYS = 60;
export const GENERAL_REFRESH_DAYS = 183;
/** Re-checks a weekly run makes at most (engine default, --max): each one fetches every official source again. */
export const REGULATION_MAX_PER_RUN = 3;
/** A re-check's sources must have been fetched at most this many days before checked_on. */
export const SOURCE_FRESH_DAYS = 7;
export const REGULATION_TEXT_MAX = 600;

/**
 * Official sources: Indian government sites (*.gov.in, *.nic.in, which hold DGCA, CBIC, GST, Income Tax, MCA, the
 * Gazette and India Code; MeitY for the DPDP Act and Rules), the RBI (rbi.org.in), IATA (iata.org, which runs BSP) and
 * EUR-Lex (eur-lex.europa.eu, the official text of the GDPR). Nothing else counts for a rule.
 */
export const OFFICIAL_SOURCE_HOSTS = Object.freeze(['gov.in', 'nic.in', 'rbi.org.in', 'iata.org', 'eur-lex.europa.eu']);

// ---- regulation post rule (scripts/regulation.mjs keeps a verbatim copy for the website; test/author.test.mjs) ----
export const REGULATORS = Object.freeze(['DGCA', 'GST', 'CGST', 'IGST', 'SGST', 'IATA', 'BSP', 'RBI', 'FEMA', 'TDS', 'income tax', 'DPDP', 'GDPR']);
export const LAW_WORDS = Object.freeze(['law', 'laws', 'regulation', 'regulations', 'regulatory', 'circular', 'circulars', 'notification', 'notifications', 'gazette', 'statute', 'statutes', 'statutory', 'data protection', 'privacy law', 'privacy laws']);

const wordsRe = (list) => new RegExp(`(?<![\\p{L}\\p{N}])(${list.map((w) => w.replace(/ /g, '[\\s-]+')).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const REGULATOR_RE = wordsRe(REGULATORS);
const LAW_RE = wordsRe(LAW_WORDS);
/** "the Companies Act", "Carriage by Air Act": case-sensitive, so "act fast" is not a law. */
const ACT_RE = /(?<![\p{L}\p{N}])(Acts?)(?![\p{L}\p{N}])/gu;
const found = (re, text) => [...String(text ?? '').matchAll(re)].map((m) => m[1].toLowerCase().replace(/[\s-]+/g, ' '));

/** `##`/`###` headings of a markdown body. */
const headings = (md) => String(md ?? '').split('\n').filter((l) => /^#{2,3}\s/.test(l)).map((l) => l.replace(/^#+\s*/, ''));

/** Is the post a regulation post? -> { regulation, why: 'frontmatter' | 'words' | null, matched: [...] } */
export function regulationSignals(post = {}) {
  if (post.regulation === true) return { regulation: true, why: 'frontmatter', matched: [] };
  if (post.regulation === false) return { regulation: false, why: 'frontmatter', matched: [] };
  const meta = [post.title, post.seo_title, post.description, String(post.slug ?? '').replace(/-/g, ' ')].join(' \n ');
  const matched = [...new Set([...found(REGULATOR_RE, `${meta} \n ${headings(post.content).join(' \n ')}`), ...found(LAW_RE, meta), ...found(ACT_RE, [post.title, post.seo_title, post.description].join(' \n '))])];
  return matched.length ? { regulation: true, why: 'words', matched } : { regulation: false, why: null, matched: [] };
}

const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The post's last check: the latest of last_checked, updated and date. -> { day, from } */
export function lastCheckOf(post = {}) {
  let best = { day: null, from: null };
  for (const k of ['date', 'updated', 'last_checked']) if (isDay(post[k]) && (!best.day || post[k] >= best.day)) best = { day: post[k], from: k };
  return best;
}
// ---- end of regulation post rule ----

/** Markdown to the plain text a reader sees (for finding a rule's sentence on the page). */
export function plainText(markdown = '') {
  return String(markdown)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_`|>]/g, ' ');
}

/** True when `text` appears in the post body (same comparison as the claims ledger: strictForm). */
export function inBody(text, markdown) {
  const t = strictForm(String(text ?? ''));
  return Boolean(t) && strictForm(plainText(markdown)).includes(t);
}

/** Sentences of the body that name a regulator or a law word: where the post's rules are (a starting point). */
export function ruleSentences(markdown, max = 25) {
  const out = [];
  for (const s of plainText(markdown).replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)) {
    if (found(REGULATOR_RE, s).length || found(LAW_RE, s).length || found(ACT_RE, s).length) out.push(s.trim());
    if (out.length >= max) break;
  }
  return out;
}

/** https only, and the host is an official one (OFFICIAL_SOURCE_HOSTS or a subdomain of one). */
export function isOfficialSource(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  return OFFICIAL_SOURCE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/**
 * Which posts are due. posts: listExistingPosts(); items: blog items (an open update of a post holds its re-check:
 * the update re-verifies every claim). -> { today, interval_days, due, this_run, not_due, skipped, other_posts_due }
 */
export function regulationDue({ posts = [], items = [], today, options = {} } = {}) {
  if (!isDay(today)) throw new Error('regulationDue needs today as YYYY-MM-DD');
  const max = Number.isFinite(options.max) ? options.max : REGULATION_MAX_PER_RUN;
  const open = new Map();
  for (const i of items) {
    const s = i?.body?.refresh?.slug;
    if (s && OPEN_UPDATE_STATUSES.includes(i.status) && !open.has(s)) open.set(s, i);
  }
  const due = [];
  const notDue = [];
  const skipped = [];
  const other = [];
  for (const p of posts) {
    if (!p || p.error) {
      if (p?.slug) skipped.push({ slug: p.slug, reason: `the file could not be read: ${p.error}` });
      continue;
    }
    const sig = regulationSignals(p);
    const last = lastCheckOf(p);
    if (!last.day) {
      skipped.push({ slug: p.slug, reason: 'no readable date, updated or last_checked' });
      continue;
    }
    const days = sig.regulation ? REGULATION_RECHECK_DAYS : GENERAL_REFRESH_DAYS;
    const dueOn = addDays(last.day, days);
    const row = { slug: p.slug, title: p.title, last_check: last.day, last_check_from: last.from, due_on: dueOn };
    if (!sig.regulation) {
      if (dueOn <= today) other.push(row);
      continue;
    }
    const why = sig.why === 'frontmatter' ? 'frontmatter regulation: true' : `names ${sig.matched.join(', ')}`;
    const o = open.get(p.slug);
    if (o) {
      skipped.push({ ...row, why, reason: `an update of this post is already open (blog item ${o.id}, ${o.status}); it re-verifies every claim` });
      continue;
    }
    if (dueOn > today) {
      notDue.push({ ...row, why });
      continue;
    }
    const overdue = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`)) / 864e5);
    due.push({ ...row, why, days_overdue: overdue, live_sha256: p.sha256 ?? null, rule_sentences: ruleSentences(p.content) });
  }
  due.sort((a, b) => a.due_on.localeCompare(b.due_on) || a.slug.localeCompare(b.slug));
  notDue.sort((a, b) => a.due_on.localeCompare(b.due_on));
  other.sort((a, b) => a.due_on.localeCompare(b.due_on));
  const thisRun = due.slice(0, max).map((d) => d.slug);
  return {
    today,
    interval_days: { regulation: REGULATION_RECHECK_DAYS, other: GENERAL_REFRESH_DAYS },
    due,
    this_run: thisRun,
    ...(due.length > thisRun.length ? { waiting: `${due.length - thisRun.length} more due post(s) wait for the next weekly run (at most ${max} re-checks a run, oldest first)` } : {}),
    not_due: notDue,
    skipped,
    other_posts_due: other,
  };
}

/**
 * Checks a recheck.json against the live post (no draft yet). -> { problems, record } where record is what is
 * stored with an update (body.refresh.regulation). opts: { slug, liveSha, liveBody, today }
 */
export function recheckProblems(recheck, { slug, liveSha, liveBody, today } = {}) {
  const problems = [];
  if (!recheck || typeof recheck !== 'object' || Array.isArray(recheck)) return { problems: ['recheck.json must be an object {slug, checked_on, live_sha256, rules: [...]}'], record: null };
  if (recheck.slug !== slug) problems.push(`recheck.json is for "${recheck.slug}", not "${slug}"`);
  const day = recheck.checked_on;
  if (!isDay(day) || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) problems.push('checked_on must be the day of the re-check, like "2026-12-07"');
  else if (today && (day > today || day < addDays(today, -SOURCE_FRESH_DAYS))) problems.push(`checked_on ${day} must be within the last ${SOURCE_FRESH_DAYS} days (today is ${today}): re-check the rules again`);
  if (liveSha && recheck.live_sha256 !== liveSha) problems.push('the live post changed after this re-check (live_sha256 differs): run regulation-due and re-check it again');
  const rules = Array.isArray(recheck.rules) ? recheck.rules : [];
  if (!rules.length) problems.push('rules must list every rule the post states, each with its official source (one at least)');
  const out = [];
  rules.forEach((r, n) => {
    const at = `rule ${n + 1}${r?.rule ? ` ("${String(r.rule).slice(0, 60)}")` : ''}`;
    if (!r || typeof r !== 'object') { problems.push(`${at}: must be an object`); return; }
    const str = (k) => (typeof r[k] === 'string' ? r[k].trim() : '');
    if (!str('rule')) problems.push(`${at}: rule (a short name of the rule) is missing`);
    if (!['unchanged', 'changed'].includes(r.status)) problems.push(`${at}: status must be "unchanged" or "changed"`);
    if (!str('old_text')) problems.push(`${at}: old_text (the sentence on the live page) is missing`);
    else if (str('old_text').length > REGULATION_TEXT_MAX) problems.push(`${at}: old_text is longer than ${REGULATION_TEXT_MAX} characters; quote the one sentence`);
    else if (liveBody !== undefined && !inBody(str('old_text'), liveBody)) problems.push(`${at}: old_text is not on the live page; copy the sentence exactly as the post says it`);
    if (r.status === 'changed') {
      if (!str('new_text')) problems.push(`${at}: a changed rule needs new_text (the sentence as the update says it)`);
      else if (str('new_text').length > REGULATION_TEXT_MAX) problems.push(`${at}: new_text is longer than ${REGULATION_TEXT_MAX} characters`);
      else if (strictForm(str('new_text')) === strictForm(str('old_text'))) problems.push(`${at}: new_text is the same as old_text; a rule that did not change is "unchanged"`);
    } else if (str('new_text')) problems.push(`${at}: an unchanged rule has no new_text`);
    if (!isOfficialSource(r.source_url)) problems.push(`${at}: source_url must be an https link on an official site (${OFFICIAL_SOURCE_HOSTS.join(', ')}); a news story or a blog is not a source for a rule`);
    if (!str('quote')) problems.push(`${at}: quote (words on the official page that state the rule as it is now) is missing`);
    out.push({ rule: str('rule'), status: r.status, old_text: str('old_text'), ...(r.status === 'changed' ? { new_text: str('new_text') } : {}), source_url: String(r.source_url ?? ''), source_title: str('source_title') || null, quote: str('quote') });
  });
  return { problems, record: { checked_on: day, live_sha256: recheck.live_sha256 ?? null, rules: out } };
}

/** Problems of an update draft against its re-check record (the draft side: new text in, old text out, last_checked). */
export function recheckDraftProblems(record, { markdown, frontmatter = {} } = {}) {
  if (!record) return [];
  const out = [];
  const changed = record.rules.filter((r) => r.status === 'changed');
  for (const r of changed) {
    if (!inBody(r.new_text, markdown)) out.push(`"${r.rule}": new_text is not in the update; write the sentence into the post exactly as recheck.json says it`);
    if (inBody(r.old_text, markdown)) out.push(`"${r.rule}": the old sentence is still in the update ("${r.old_text.slice(0, 80)}")`);
  }
  if (frontmatter.last_checked !== record.checked_on) out.push(`a regulation update sets last_checked: "${record.checked_on}" (the day of the re-check)`);
  return out;
}

/** A regulation update whose re-check found no changed rule: only last_checked changes. */
export const isCheckOnly = (refresh) => Boolean(refresh?.reasons?.includes('regulation') && refresh.regulation && !refresh.regulation.rules.some((r) => r.status === 'changed'));

/** The owner-note lines for a regulation update: each changed rule with the old text, the new text and the link. */
export function regulationNoteLines(record) {
  if (!record) return [];
  const changed = record.rules.filter((r) => r.status === 'changed');
  if (!changed.length) {
    return [
      `Why: the ${REGULATION_RECHECK_DAYS}-day re-check of this regulation post on ${record.checked_on} found every rule unchanged (${record.rules.length} checked against the official sources). Approve to record the check date (last_checked) on the post; the text, title and dates stay exactly as they are.`,
      `Checked: ${record.rules.map((r) => `${r.rule} (${r.source_url})`).join('; ')}.`,
    ];
  }
  const lines = [`Why: the ${REGULATION_RECHECK_DAYS}-day re-check of this regulation post on ${record.checked_on} found ${changed.length} rule(s) changed (${record.rules.length - changed.length} unchanged).`];
  changed.forEach((r, n) => lines.push(`Changed rule ${n + 1}, ${r.rule}. OLD: "${r.old_text}" NEW: "${r.new_text}" Official source: ${r.source_url}`));
  return lines;
}
