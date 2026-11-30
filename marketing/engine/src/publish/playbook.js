// Owner-approved playbook updates (ARCHITECTURE.md v5 D): apply them to marketing/playbook/*.md on the current
// checkout and verify a commit before a proposal is marked applied.
//
//   proposalState(proposal, fileText) -> { state: 'ready' | 'applied' | 'conflict' | 'refused', reason }
//   applyProposals(proposals, { repoRoot?, write? }) -> { results: [...], filesChanged: [...] }
//   verifyCommit(repoRoot, sha, { requireRemote? }) -> full sha (throws when the commit is not a playbook-only commit)
//   fileAtCommit(repoRoot, sha, file) -> text of marketing/<file> in that commit ('' when missing)
//
// Rules: only the files in config.PROPOSAL_FILES; never text about protected rules (config.protectedWords); the
// proposal's `before` text must appear exactly once in the current file. Nothing here commits or pushes: the run does
// that with plain git (PLAYBOOK.md), then passes the commit to `cli.js apply-proposals --commit <sha>`.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config, proposalFile, protectedWords } from '../config.js';
import { countOccurrences } from '../util.js';
import { run } from './blog.js';

/** Absolute path of a stored proposal file ("playbook/voice.md") in a checkout. */
export const playbookPath = (file, repoRoot = config.repoRoot) => path.join(repoRoot, 'marketing', file);

/** Where a proposal stands against a file's text. A proposal whose `after` is in the file counts as applied. */
export function proposalState(p, text) {
  const file = proposalFile(p?.file);
  if (!file) return { state: 'refused', reason: `"${p?.file}" is not a playbook file the engine may change` };
  const hits = [...protectedWords(p.before), ...protectedWords(p.after)];
  if (hits.length) return { state: 'refused', reason: `it touches a protected rule (${[...new Set(hits)].join(', ')}); only the owner edits those` };
  if (typeof p.before !== 'string' || !p.before || typeof p.after !== 'string' || p.before === p.after) return { state: 'refused', reason: 'before/after text is missing or unchanged' };
  if (text == null) return { state: 'conflict', reason: `${file} does not exist in this checkout` };
  if (p.after && countOccurrences(text, p.after) >= 1 && (p.after.includes(p.before) || countOccurrences(text, p.before) === 0)) {
    return { state: 'applied', reason: 'the new text is already in the file' };
  }
  if (!p.after && countOccurrences(text, p.before) === 0) return { state: 'applied', reason: 'the removed text is no longer in the file' };
  const n = countOccurrences(text, p.before);
  if (n === 1) return { state: 'ready', reason: '' };
  return { state: 'conflict', reason: n === 0 ? 'the text it changes is no longer in the file (the playbook changed since)' : `the text it changes appears ${n} times, so the place is not clear` };
}

/**
 * Applies proposals in order (several may touch one file). `write: false` only checks. Each result:
 * { id, file, section, state: 'applied_now' | 'already_in_file' | 'conflict' | 'refused', reason }.
 */
export async function applyProposals(proposals, { repoRoot = config.repoRoot, write = true } = {}) {
  const texts = new Map();
  const read = async (file) => {
    if (!texts.has(file)) texts.set(file, await fs.readFile(playbookPath(file, repoRoot), 'utf8').catch(() => null));
    return texts.get(file);
  };
  const changed = new Set();
  const results = [];
  for (const p of proposals) {
    const file = proposalFile(p.file);
    const text = file ? await read(file) : null;
    const s = proposalState(p, text);
    const base = { id: p.id, file: file ?? p.file, section: p.section ?? '' };
    if (s.state === 'ready') {
      texts.set(file, text.replace(p.before, () => p.after));
      changed.add(file);
      results.push({ ...base, state: write ? 'applied_now' : 'ready', reason: '' });
    } else results.push({ ...base, state: s.state === 'applied' ? 'already_in_file' : s.state, reason: s.reason });
  }
  if (write) for (const file of changed) await fs.writeFile(playbookPath(file, repoRoot), texts.get(file));
  return { results, filesChanged: [...changed].map((f) => `marketing/${f}`) };
}

const git = (repoRoot, args, opts = {}) => run('git', args, { cwd: repoRoot, label: `git ${args[0]}`, env: { GIT_TERMINAL_PROMPT: '0' }, ...opts });

/**
 * Resolves `sha` to a full commit id and checks it is safe to record: it exists, changes only
 * marketing/playbook/*.md, and (requireRemote) is already on <remote>/<branch>, so the update is really live.
 */
export async function verifyCommit(repoRoot, sha, { requireRemote = true } = {}) {
  if (!/^[0-9a-f]{7,40}$/i.test(String(sha || ''))) throw new Error(`--commit must be a git commit sha (got "${sha}")`);
  const r = await git(repoRoot, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`], { allowFail: true });
  if (r.code !== 0) throw new Error(`commit ${sha} is not in this checkout`);
  const full = r.stdout.trim();
  const files = (await git(repoRoot, ['diff-tree', '--no-commit-id', '--name-only', '-r', '--root', full])).stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  const other = files.filter((f) => !/^marketing\/playbook\/[a-z0-9-]+\.md$/.test(f));
  if (!files.length || other.length) throw new Error(`commit ${full.slice(0, 12)} must change only marketing/playbook/*.md (it changes: ${(other.length ? other : ['nothing']).join(', ')})`);
  if (requireRemote) {
    const ref = `${config.gitRemote}/${config.gitBranch}`;
    await git(repoRoot, ['fetch', '--quiet', config.gitRemote, config.gitBranch], { allowFail: true, timeoutMs: 120_000 });
    const a = await git(repoRoot, ['merge-base', '--is-ancestor', full, ref], { allowFail: true });
    if (a.code !== 0) throw new Error(`commit ${full.slice(0, 12)} is not on ${ref} yet; push it first`);
  }
  return full;
}

/** Text of marketing/<file> in a commit, or null when it is not there. */
export async function fileAtCommit(repoRoot, sha, file) {
  const r = await git(repoRoot, ['show', `${sha}:marketing/${file}`], { allowFail: true });
  return r.code === 0 ? r.stdout : null;
}
