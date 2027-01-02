// What should the next writing session do, and is a session needed at all? Plain rules over what Studio already holds,
// so a run that has nothing to do ends before it reads a playbook, searches the web or starts a second agent.
// Also: what a session really used, added up from its own transcript (numbers only, never its text).
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';

/** One session does one job. These limits hold for every plan; they are not raised when more usage is available. */
export const LIMITS = { jobs_per_session: 1, blogs_waiting: 3, new_posts_per_week: 2, review_rounds: 3, sub_agents: 2, fetch_each_source: 'once' };
const DAY = 86400000;
const READ = {
  fix: ['revisions.md', 'blog-editing.md step 4 (changed claims only)'], channel_fix: ['lean-run.md section 4'], channel_pack: ['lean-run.md section 4', 'voice.md'],
  write: ['blog-writing.md sections 1-11', 'voice.md', 'quality-bar.md section 1'], plan: ['planning.md sections 0-4', 'quality-bar.md section 1'],
};

/**
 * state: { items, sentBack, packSlugs (null when channel posts are not switched on), plan: { articles }, liveSlugs }
 * Answers { skip, job, why, target, read, owner }. `owner` lists what only the owner can settle; it never blocks a skip.
 */
export function nextJob({ items = [], sentBack = [], packSlugs = null, plan = null, liveSlugs = [] }, now = Date.now()) {
  const blogs = items.filter((i) => i.type === 'blog');
  const at = (s) => blogs.filter((i) => i.status === s);
  const oldest = (l) => [...l].sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))[0];
  const owner = at('approved').filter((i) => !i.scheduled_for || Date.parse(i.scheduled_for) < now - DAY).map((i) => ({ id: i.id, title: i.title, why: i.scheduled_for ? 'approved, past its date' : 'approved, no date' }));
  const job = (name, why, target = null) => ({ skip: false, job: name, why, target, read: READ[name], limits: LIMITS, owner });
  const skip = (why) => ({ skip: true, job: null, why, target: null, read: [], limits: LIMITS, owner });

  const fix = oldest(at('changes_requested'));
  if (fix) return job('fix', 'The owner sent this post back with a note.', { id: fix.id, title: fix.title });
  if (sentBack.length) return job('channel_fix', 'The owner sent these channel posts back with a note.', sentBack.map((p) => ({ slug: p.slug, channel: p.channel, note: p.note })));
  const waiting = at('pending_review').length;
  if (waiting >= LIMITS.blogs_waiting) return skip(`${waiting} posts already wait for the owner. Writing more now would only make the pile bigger.`);
  if (packSlugs) {
    const fresh = at('published').filter((i) => i.published_at && now - Date.parse(i.published_at) < 14 * DAY && !i.body?.refresh && i.body?.slug && !packSlugs.includes(i.body.slug)).sort((a, b) => b.published_at.localeCompare(a.published_at))[0];
    if (fresh) return job('channel_pack', 'This post is live and has no channel posts yet. The article is the only source needed.', { slug: fresh.body.slug, title: fresh.title });
  }
  const week = blogs.filter((i) => !i.body?.refresh && i.status !== 'rejected' && i.created_at && now - Date.parse(i.created_at) < 7 * DAY).length;
  if (week >= LIMITS.new_posts_per_week) return skip(`${week} new posts were written in the last 7 days. That is the weekly limit.`);
  const known = new Set([...liveSlugs, ...blogs.map((i) => i.body?.slug).filter(Boolean)]);
  const open = (plan?.articles || []).filter((a) => a.status === 'planned' && !known.has(a.slug)).sort((a, b) => a.date.localeCompare(b.date));
  // A topic that needs the owner's yes first is listed for the owner and passed over, never written on a guess.
  for (const a of open) if (a.ask_owner) owner.push({ id: a.slug, title: a.title, why: a.ask_owner });
  const next = open.find((a) => !a.ask_owner);
  if (next && Date.parse(next.date) - now > 10 * DAY) return skip(`The next planned post is for ${next.date}. Nothing has to be written yet.`);
  if (next) return job('write', `Next in the editorial plan, for ${next.date}.`, { slug: next.slug, title: next.title, keyword: next.keyword, capability: next.capability, sources: next.sources, check_first: next.check_first });
  return job('plan', 'The editorial plan has no open post left.');
}

/* ------------------------------------------------------------------ measured usage */
function* records(file) {
  for (const line of readFileSync(file, 'utf8').split('\n')) { if (line.includes('"usage"')) { try { yield JSON.parse(line); } catch { /* a line cut off by a crash */ } } }
}
/**
 * Adds up what Claude Code itself recorded for a session and the sub-agents it started, from `since` on. One answer is
 * written to the transcript several times while it streams, so each message id counts once, with its last figure.
 */
export function sessionUsage(transcript, since = null) {
  const from = since ? Date.parse(since) : 0;
  const dir = transcript.replace(/\.jsonl$/, '');
  const walk = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /^agent-.*\.jsonl$/.test(e.name) ? [path.join(d, e.name)] : [])) : []);
  const add = (files) => {
    const seen = new Map(); let agents = 0; let first = null; let last = null;
    for (const f of files) {
      let used = false;
      for (const r of records(f)) {
        const t = Date.parse(r.timestamp); const id = r.message?.id; const u = r.message?.usage;
        if (!id || !u || !(t >= from)) continue;
        seen.set(id, u); used = true; first = Math.min(first ?? t, t); last = Math.max(last ?? t, t);
      }
      if (used) agents += 1;
    }
    const sum = (k) => [...seen.values()].reduce((n, u) => n + (u[k] || 0), 0);
    return { files: agents, answers: seen.size, output_tokens: sum('output_tokens'), new_input_tokens: sum('input_tokens') + sum('cache_creation_input_tokens'), reread_tokens: sum('cache_read_input_tokens'), first, last };
  };
  const main = add([transcript]); const subs = add(walk(path.join(dir, 'subagents')));
  const k = (a) => main[a] + subs[a];
  const times = [main.first, subs.first, main.last, subs.last].filter((x) => x != null);
  return { measured: main.answers + subs.answers > 0, sub_agents: subs.files, answers: k('answers'), output_tokens: k('output_tokens'), new_input_tokens: k('new_input_tokens'), reread_tokens: k('reread_tokens'), minutes: times.length ? Math.ceil((Math.max(...times) - Math.min(...times)) / 60000) : 0 };
}
/** The newest transcript under ~/.claude/projects, which is the session that is asking. */
export function newestTranscript(home) {
  const root = path.join(home, '.claude', 'projects');
  if (!existsSync(root)) return null;
  const all = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).flatMap((e) => readdirSync(path.join(root, e.name)).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(root, e.name, f)));
  return all.map((f) => [statSync(f).mtimeMs, f]).sort((a, b) => b[0] - a[0])[0]?.[1] || null;
}
