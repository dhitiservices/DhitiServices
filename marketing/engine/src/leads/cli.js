#!/usr/bin/env node
// Module 1 (Sales Intelligence) CLI: check, score and turn researched lead files into SQL for Supabase.
// Lead files and the SQL contain business contact data, so they live in a scratch folder OUTSIDE the repo and the
// SQL is run against Supabase (RLS team-only) by the session; nothing of it is committed, logged or printed.
//
//   node src/leads/cli.js check --dir <lead files> --pages <page cache> [--existing <existing.json>] [--today YYYY-MM-DD]
//   node src/leads/cli.js payload --dir <lead files> --pages <page cache> --batch <name> --out <body.json>  (POST to the leads function)
//   node src/leads/cli.js sql   --dir <lead files> --pages <page cache> --batch <name> --out <file.sql> [--existing ...]
//
// existing.json = the leads function's {"action":"existing"} answer: {"slugs":[...],"names":[...],"domains":[...]} from the companies table (dedupe against the database).
// Pages are cached as <md5(url)[:12]>.txt; a missing page is fetched once (plain text, scripts and styles removed).
// Prints ONE JSON value to stdout: per lead {slug, ok, score, errors, warnings} (no contact data).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { normaliseLead, checkLead, normName } from './checks.js';
import { scoreLead } from './score.js';

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] == null ? true : argv[++i];
    else o._.push(argv[i]);
  }
  return o;
}

export function htmlToText(html) {
  return String(html)
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|p|div|li|h[1-6]|tr|article|section)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

/** Page text cache for quote checks (also used by src/intel/brief.js). A missing page is fetched once. */
export function pageCache(dir, { fetchImpl = (...a) => fetch(...a) } = {}) {
  const cache = new Map();
  return {
    key: (u) => crypto.createHash('md5').update(u).digest('hex').slice(0, 12),
    async prefetch(urls) {
      for (const u of urls) {
        const f = path.join(dir, this.key(u) + '.txt');
        if (fs.existsSync(f)) { cache.set(u, fs.readFileSync(f, 'utf8')); continue; }
        try {
          const r = await fetchImpl(u, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36' }, signal: AbortSignal.timeout(40000) });
          if (!r.ok) { cache.set(u, null); continue; }
          const txt = `URL: ${u}\n\n` + htmlToText(await r.text());
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(f, txt);
          cache.set(u, txt);
        } catch { cache.set(u, null); }
      }
    },
    get: (u) => (cache.has(u) ? cache.get(u) : null),
  };
}

const q = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const qa = (arr) => `array[${(arr || []).map(q).join(',')}]::text[]`;
const qi = (arr) => `array[${(arr || []).map((n) => Number(n)).join(',')}]::int[]`;
const qj = (o) => `${q(JSON.stringify(o))}::jsonb`;

export function leadSql(lead, result, score, batch) {
  const c = lead.company;
  const checks = { ok: result.ok, warnings: result.warnings, quote_checks: result.quote_checks };
  const ev = lead.evidence.map((x) => `(${x.idx},${q(x.kind)},${q(x.claim)},${q(x.quote)},${q(x.source_url)},${q(x.source_title)},${x.published_date ? q(x.published_date) + '::date' : 'null::date'},${q(x.verified_on)}::date,${q(result.quote_checks[x.idx] || 'not_checked')},${x.is_hypothesis ? 'true' : 'false'})`);
  const ct = lead.contacts.map((x) => `(${q(x.name)},${q(x.title)},${q(x.source_url)},${q(x.source_type)},${q(x.verified_on)}::date)`);
  return `with co as (
  insert into public.companies (slug, name, website, domain, website_status, website_source_url, hq_city, hq_country, regions_served,
    category, size_band, size_source_url, summary, pain_hypothesis, pain_label, pain_evidence_refs, service, audience, service_why,
    approach_angle, channel_suggestion, outreach_draft, confidence_level, confidence_reason, score, score_breakdown, score_version, checks, batch)
  values (${q(lead.slug)}, ${q(c.name)}, ${q(c.website)}, ${q(c.domain)}, ${q(c.website_status)}, ${q(c.website_source_url)}, ${q(c.hq_city)},
    ${q(c.hq_country)}, ${qa(c.regions_served)}, ${q(c.category)}, ${q(c.size_band)}, ${q(c.size_source_url)}, ${q(c.summary)},
    ${q(lead.pain.text)}, ${q(lead.pain.label)}, ${qi(lead.pain.refs)}, ${q(lead.service)}, ${q(lead.audience)}, ${q(lead.service_why)},
    ${q(lead.approach.angle)}, ${q(lead.approach.channel_suggestion)}, ${q(lead.approach.outreach_draft)}, ${q(lead.confidence.level)},
    ${q(lead.confidence.reason)}, ${score.score}, ${qj(score.parts)}, ${q(score.version)}, ${qj(checks)}, ${q(batch)})
  returning id
), ev as (
  insert into public.lead_evidence (company_id, idx, kind, claim, quote, source_url, source_title, published_date, verified_on, quote_check, is_hypothesis)
  select co.id, v.* from co, (values ${ev.join(',\n    ')}) as v(idx, kind, claim, quote, source_url, source_title, published_date, verified_on, quote_check, is_hypothesis)
)${ct.length ? `, ct as (
  insert into public.contacts (company_id, name, title, source_url, source_type, verified_on)
  select co.id, v.* from co, (values ${ct.join(',\n    ')}) as v(name, title, source_url, source_type, verified_on)
)` : ''}
insert into public.lead_activity (company_id, actor, action, reason) select co.id, 'system', 'loaded', ${q(`batch ${batch}, score ${score.score}`)} from co;
`;
}

/** JSON body for the `leads` edge function (action load). */
export function leadPayload(lead, result, score) {
  const c = lead.company;
  return {
    company: { slug: lead.slug, name: c.name, website: c.website, domain: c.domain, website_status: c.website_status,
      website_source_url: c.website_source_url, hq_city: c.hq_city, hq_country: c.hq_country, regions_served: c.regions_served,
      category: c.category, size_band: c.size_band, size_source_url: c.size_source_url, summary: c.summary,
      pain_hypothesis: lead.pain.text, pain_label: lead.pain.label, pain_evidence_refs: lead.pain.refs, service: lead.service,
      audience: lead.audience, service_why: lead.service_why, approach_angle: lead.approach.angle,
      channel_suggestion: lead.approach.channel_suggestion || null, outreach_draft: lead.approach.outreach_draft,
      confidence_level: lead.confidence.level, confidence_reason: lead.confidence.reason, score: score.score,
      score_breakdown: score.parts, score_version: score.version },
    checks: { ok: result.ok, warnings: result.warnings, quote_checks: result.quote_checks },
    evidence: lead.evidence.map((x) => ({ idx: x.idx, kind: x.kind, claim: x.claim, quote: x.quote, source_url: x.source_url,
      source_title: x.source_title || null, published_date: x.published_date || null, verified_on: x.verified_on,
      quote_check: result.quote_checks[x.idx] || 'not_checked', is_hypothesis: !!x.is_hypothesis })),
    contacts: lead.contacts.map((x) => ({ name: x.name, title: x.title, source_url: x.source_url, source_type: x.source_type, verified_on: x.verified_on })),
  };
}

export async function run(argv, { stdout = process.stdout } = {}) {
  const a = args(argv);
  const cmd = a._[0];
  if (!['check', 'sql', 'payload'].includes(cmd)) throw new Error('usage: check|sql|payload --dir <lead files> --pages <page cache> [--existing f] [--batch b --out f]');
  if (!a.dir || !a.pages) throw new Error('--dir and --pages are required');
  const today = a.today || new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const existing = a.existing ? JSON.parse(fs.readFileSync(a.existing, 'utf8')) : {};
  const known = { slugs: [...(existing.slugs || [])], names: (existing.names || []).map(normName), domains: [...(existing.domains || [])] };
  const files = fs.readdirSync(a.dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort();
  const leads = files.map((f) => normaliseLead(JSON.parse(fs.readFileSync(path.join(a.dir, f), 'utf8')), { slug: path.basename(f, '.json') }));
  const pages = pageCache(a.pages);
  await pages.prefetch([...new Set(leads.flatMap((l) => [...l.evidence.map((x) => x.source_url), ...l.contacts.map((x) => x.source_url)]).filter(Boolean))]);
  const out = [];
  const sql = [];
  const payload = [];
  for (const lead of leads) {
    const result = checkLead(lead, { today, pageText: pages.get, knownSlugs: known.slugs, knownNames: known.names, knownDomains: known.domains });
    const score = scoreLead(lead, { today, quoteChecks: result.quote_checks });
    known.slugs.push(lead.slug); known.names.push(normName(lead.company.name)); if (lead.company.domain) known.domains.push(lead.company.domain);
    out.push({ slug: lead.slug, ok: result.ok, score: score.score, parts: Object.fromEntries(Object.entries(score.parts).map(([k, v]) => [k, v.points])), errors: result.errors, warnings: result.warnings });
    if (result.ok) { sql.push(leadSql(lead, result, score, a.batch || 'manual')); payload.push(leadPayload(lead, result, score)); }
  }
  if (cmd === 'sql' || cmd === 'payload') {
    if (!a.out) throw new Error(`--out is required for ${cmd}`);
    const body = cmd === 'sql' ? sql.join('\n') : JSON.stringify({ action: 'load', batch: a.batch || 'manual', leads: payload });
    fs.writeFileSync(a.out, body, { mode: 0o600 });
  }
  const summary = { ok: out.every((x) => x.ok), today, total: out.length, passed: out.filter((x) => x.ok).length, leads: out };
  stdout.write(JSON.stringify(summary, null, 1) + '\n');
  return summary;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run(process.argv.slice(2)).then((s) => process.exit(s.ok ? 0 : 2), (err) => {
    process.stdout.write(JSON.stringify({ ok: false, error: err.message }) + '\n');
    process.exit(1);
  });
}
