// Owner-approved playbook updates (ARCHITECTURE.md v5 D + v5.1 D2/D3): apply them to marketing/playbook/*.md on the
// current checkout, one proposal per commit, and verify that commit before the proposal is marked applied.
//
//   proposalState(proposal, fileText) -> { state: 'ready' | 'applied' | 'conflict' | 'refused', reason }
//   applyProposals(proposals, { repoRoot?, write?, limit? }) -> { results: [...], filesChanged: [...] }
//   verifyProposalCommit(repoRoot, sha, proposal, { requireRemote? }) -> full sha (throws with a plain reason)
//   findProposalCommit(repoRoot, proposal, { ref? }) -> full sha of the commit that made exactly this change, or null
//   fileAtCommit(repoRoot, sha, file) -> text of marketing/<file> in that commit (null when missing)
//
// Rules: only the files in config.PROPOSAL_FILES; never text about protected rules (config.protectedWords, after
// NFKC normalisation, no look-alike letters); `before` must appear exactly once in the current file and stay clear
// of the owner's <!-- protected --> fences (config.proposalLocationProblem). A commit is accepted only when it
// changes exactly the proposal's file and the file after the commit is the file before it with `before` replaced by
// `after` (nothing else). Nothing here commits or pushes: the run does that with plain git (PLAYBOOK.md 1.7).
import fs from 'node:fs/promises';
import path from 'node:path';
import { config, proposalFile, protectedWords, proposalLocationProblem } from '../config.js';
import { countOccurrences } from '../util.js';
import { run } from './blog.js';

/** Absolute path of a stored proposal file ("playbook/voice.md") in a checkout. */
export const playbookPath = (file, repoRoot = config.repoRoot) => path.join(repoRoot, 'marketing', file);

/** Content checks that do not depend on the file: allowed file, protected words, before/after present. */
function contentProblem(p) {
  const file = proposalFile(p?.file);
  if (!file) return `"${p?.file}" is not a playbook file the engine may change`;
  const hits = [...protectedWords(p.before), ...protectedWords(p.after)];
  if (hits.length) return `it touches a protected rule (${[...new Set(hits)].join(', ')}); only the owner edits those`;
  if (typeof p.before !== 'string' || !p.before || typeof p.after !== 'string' || p.before === p.after) return 'before/after text is missing or unchanged';
  return null;
}

/** Where a proposal stands against a file's text. A proposal whose `after` is in the file counts as applied. */
export function proposalState(p, text) {
  const why = contentProblem(p);
  if (why) return { state: 'refused', reason: why };
  const file = proposalFile(p.file);
  if (text == null) return { state: 'conflict', reason: `${file} does not exist in this checkout` };
  if (p.after && countOccurrences(text, p.after) >= 1 && (p.after.includes(p.before) || countOccurrences(text, p.before) === 0)) {
    return { state: 'applied', reason: 'the new text is already in the file' };
  }
  if (!p.after && countOccurrences(text, p.before) === 0) return { state: 'applied', reason: 'the removed text is no longer in the file' };
  const n = countOccurrences(text, p.before);
  if (n !== 1) return { state: 'conflict', reason: n === 0 ? 'the text it changes is no longer in the file (the playbook changed since)' : `the text it changes appears ${n} times, so the place is not clear` };
  const where = proposalLocationProblem(text, p.before, { file, after: p.after });
  if (where) return { state: 'refused', reason: where };
  return { state: 'ready', reason: '' };
}

/**
 * Applies proposals in order. `write: false` only checks. `limit` (default 1 when writing) applies at most that many,
 * because every proposal gets its own commit (v5.1 D3). Each result:
 * { id, file, section, state: 'applied_now' | 'ready' | 'waiting' | 'already_in_file' | 'conflict' | 'refused', reason }.
 */
export async function applyProposals(proposals, { repoRoot = config.repoRoot, write = true, limit = write ? 1 : Infinity } = {}) {
  const changed = new Set();
  const results = [];
  let applied = 0;
  for (const p of proposals) {
    const file = proposalFile(p.file);
    const text = file ? await fs.readFile(playbookPath(file, repoRoot), 'utf8').catch(() => null) : null;
    const s = proposalState(p, text);
    const base = { id: p.id, file: file ?? p.file, section: p.section ?? '' };
    if (s.state === 'ready') {
      if (applied >= limit) {
        results.push({ ...base, state: 'waiting', reason: 'one proposal per commit: apply it after this one is recorded' });
        continue;
      }
      applied += 1;
      if (write) {
        await fs.writeFile(playbookPath(file, repoRoot), text.replace(p.before, () => p.after));
        changed.add(file);
      }
      results.push({ ...base, state: write ? 'applied_now' : 'ready', reason: '' });
    } else results.push({ ...base, state: s.state === 'applied' ? 'already_in_file' : s.state, reason: s.reason });
  }
  return { results, filesChanged: [...changed].map((f) => `marketing/${f}`) };
}

const git = (repoRoot, args, opts = {}) => run('git', args, { cwd: repoRoot, label: `git ${args[0]}`, env: { GIT_TERMINAL_PROMPT: '0' }, ...opts });

/** True when marketing/<file> has uncommitted changes in the checkout (applied here, not committed yet). */
export async function fileDirty(repoRoot, file) {
  const r = await git(repoRoot, ['status', '--porcelain', '--', `marketing/${file}`], { allowFail: true });
  return r.code === 0 && r.stdout.trim() !== '';
}

/** Text of marketing/<file> in a commit, or null when it is not there. */
export async function fileAtCommit(repoRoot, sha, file) {
  const r = await git(repoRoot, ['show', `${sha}:marketing/${file}`], { allowFail: true });
  return r.code === 0 ? r.stdout : null;
}

/**
 * v5.1 D3: `sha` is accepted for `proposal` only when the commit exists, has one parent, changes exactly
 * marketing/<proposal.file> and nothing else, and that file after the commit equals the file before it with
 * `before` (found exactly once, outside the protected fences) replaced by `after`. With requireRemote the commit must
 * also be on <remote>/<branch>, so the update is really live. Returns the full sha; throws with a plain reason.
 */
export async function verifyProposalCommit(repoRoot, sha, proposal, { requireRemote = true } = {}) {
  if (!/^[0-9a-f]{7,40}$/i.test(String(sha || ''))) throw new Error(`--commit must be a git commit sha (got "${sha}")`);
  const why = contentProblem(proposal);
  if (why) throw new Error(why);
  const file = proposalFile(proposal.file);
  const r = await git(repoRoot, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`], { allowFail: true });
  if (r.code !== 0) throw new Error(`commit ${sha} is not in this checkout`);
  const full = r.stdout.trim();
  const parents = (await git(repoRoot, ['rev-list', '--parents', '-n', '1', full])).stdout.trim().split(/\s+/).slice(1);
  if (parents.length !== 1) throw new Error(`commit ${full.slice(0, 12)} must have exactly one parent (it has ${parents.length})`);
  const files = (await git(repoRoot, ['diff-tree', '--no-commit-id', '--name-only', '-r', full])).stdout.split('\n').map((x) => x.trim()).filter(Boolean);
  const want = `marketing/${file}`;
  if (files.length !== 1 || files[0] !== want) throw new Error(`commit ${full.slice(0, 12)} must change only ${want} (it changes: ${files.join(', ') || 'nothing'})`);
  const before = await fileAtCommit(repoRoot, parents[0], file);
  const after = await fileAtCommit(repoRoot, full, file);
  if (before == null || after == null) throw new Error(`${want} must exist before and after commit ${full.slice(0, 12)}`);
  const where = proposalLocationProblem(before, proposal.before, { file, after: proposal.after });
  if (where) throw new Error(`commit ${full.slice(0, 12)}: ${where}`);
  if (before.replace(proposal.before, () => proposal.after) !== after) {
    throw new Error(`commit ${full.slice(0, 12)} does not make exactly the approved change to ${want} (it changes something else too, or not this text)`);
  }
  if (requireRemote) {
    const ref = `${config.gitRemote}/${config.gitBranch}`;
    await git(repoRoot, ['fetch', '--quiet', config.gitRemote, config.gitBranch], { allowFail: true, timeoutMs: 120_000 });
    const a = await git(repoRoot, ['merge-base', '--is-ancestor', full, ref], { allowFail: true });
    if (a.code !== 0) throw new Error(`commit ${full.slice(0, 12)} is not on ${ref} yet; push it first`);
  }
  return full;
}

/**
 * For a proposal that is already in the file but not yet recorded: the newest commit (of the last 50 that touch its
 * file on `ref`) that makes exactly this change, or null.
 */
export async function findProposalCommit(repoRoot, proposal, { ref = `${config.gitRemote}/${config.gitBranch}`, requireRemote = true } = {}) {
  const file = proposalFile(proposal?.file);
  if (!file) return null;
  const r = await git(repoRoot, ['log', '-n', '50', '--format=%H', ref, '--', `marketing/${file}`], { allowFail: true });
  if (r.code !== 0) return null;
  for (const sha of r.stdout.split('\n').map((x) => x.trim()).filter(Boolean)) {
    try {
      return await verifyProposalCommit(repoRoot, sha, proposal, { requireRemote });
    } catch {
      // not this one
    }
  }
  return null;
}
