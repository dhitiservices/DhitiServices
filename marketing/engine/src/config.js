// Central configuration: environment parsing, paths and defaults (ARCHITECTURE.md v2/v3).
// Every module reads env through here so behaviour is predictable. No API keys live here: the engine
// authenticates to the Supabase Edge Function with ENGINE_TOKEN only, and never calls any AI API.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const flag = (name) => /^(1|true|yes|on)$/i.test(String(process.env[name] ?? '').trim());
const str = (name, fallback = '') => {
  const v = process.env[name];
  return v === undefined || String(v).trim() === '' ? fallback : String(v).trim();
};

export const isDryRun = flag('DRY_RUN');

const engineRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(str('REPO_ROOT', path.resolve(engineRoot, '../..')));
const outDir = path.resolve(str('OUT_DIR', path.join(engineRoot, 'out')));

/** Defaults for the `settings` row (id=1), from the contract. Stored values override these key by key. */
export const DEFAULT_SETTINGS = Object.freeze({
  blogs_per_week: 3,
  carousels_per_blog: 1,
  graphics_per_blog: 2,
  videos_per_blog: 1,
  publish_days: ['Monday', 'Wednesday', 'Friday'],
  audience:
    'Founders and operations heads at travel agencies, tour operators, TMCs, OTAs, travel-tech companies and hotels in India and abroad who need reliable back-office, data, support and operations work done.',
  avoid_topics: [],
  extra_guidance: '',
});

/** Blog categories the website already uses (scripts/check-blog.mjs + ARCHITECTURE.md). */
export const BLOG_CATEGORIES = Object.freeze(['Travel operations', 'Hotel operations', 'Operations', 'Customer support', 'Quality', 'People & careers']);

// GIT_PUSH: "0" never pushes. In DRY_RUN nothing is pushed unless GIT_PUSH=1 is set explicitly.
const gitPushEnv = str('GIT_PUSH');
const gitPush = gitPushEnv === '0' ? false : isDryRun ? /^(1|true|yes|on)$/i.test(gitPushEnv) : true;

export const config = Object.freeze({
  isDryRun,
  repoRoot,
  engineRoot,
  outDir,
  templatesDir: path.join(engineRoot, 'templates'),
  blogDir: path.join(repoRoot, 'content', 'blog'),
  photosDir: path.join(repoRoot, 'src', 'assets', 'photos'),
  logosDir: path.join(repoRoot, 'src', 'assets', 'logos'),

  engineUrl: str('ENGINE_URL', 'https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/engine'),
  storageBucket: 'marketing',

  gitPush,
  gitBranch: str('GIT_BRANCH', 'main'),
  gitRemote: str('GIT_REMOTE', 'origin'),
  gitAuthorName: 'Dhiti Marketing Bot',
  gitAuthorEmail: 'marketing-bot@dhitiservices.com',
  chromiumPath: str('CHROMIUM_PATH') || undefined,

  // Reel style by planned publish month (YYYY-MM). The owner approves each month's style (playbook/video.md);
  // a month without an entry uses the default reel style ('classic'). Styles live in src/render/reel-styles.js.
  reelStyleByMonth: Object.freeze({ '2026-12': 'film' }),

  siteUrl: 'https://www.dhitiservices.com',
  timezone: 'Asia/Kolkata',
  /** Blogs go live at 10:00 IST (04:30 UTC) on their planned publish date. */
  publishTimeIST: '10:00',
});

// ---------- v5: storage lifecycle and learning loop (ARCHITECTURE.md v5 addendum) ----------

/** Supabase free plan storage (1 GB) and the warning levels shown in the dashboard and the weekly run summary. */
export const STORAGE_LIMIT_BYTES = 1073741824;
export const STORAGE_WARN_PCT = 70;
export const STORAGE_ALERT_PCT = 85;

/** 'ok' | 'warn' (>= 70%) | 'alert' (>= 85%). */
export function storageLevel(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return 'unknown';
  return n >= STORAGE_ALERT_PCT ? 'alert' : n >= STORAGE_WARN_PCT ? 'warn' : 'ok';
}

/** The only files a playbook proposal may change (v5 D; the database CHECK holds the same list). */
export const PROPOSAL_FILES = Object.freeze([
  'playbook/voice.md', 'playbook/seo.md', 'playbook/blog-writing.md', 'playbook/blog-editing.md', 'playbook/planning.md',
  'playbook/research.md', 'playbook/video.md', 'playbook/stock-selection.md', 'playbook/linkedin.md',
]);

/** Accepts "voice.md", "playbook/voice.md" or "marketing/playbook/voice.md"; returns the stored form or null. */
export function proposalFile(name) {
  const s = String(name ?? '').trim().replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/^marketing\//, '');
  const full = s.startsWith('playbook/') ? s : `playbook/${s}`;
  return PROPOSAL_FILES.includes(full) ? full : null;
}

/**
 * Protected rules are never proposed or learned (ARCHITECTURE.md v5.1 D2). Playbook proposals (before/after) and
 * lessons (rule/evidence) that mention any of these subjects are refused. The same list lives in three places that
 * must stay identical: this regex, PROTECTED_TEXT in supabase/functions/engine/index.ts and the SQL function
 * public.playbook_text_protected() (which spells \b as \y). Text is normalised first (protectedNormalise).
 */
export const PROTECTED_PROPOSAL_RE =
  /approv|publish|go.?live|sign.?off|owner|\breview|secur|\btokens?\b|secret|password|\bkeys?\b|api.?key|credential|service.?role|\benv\b|env\.sh|budget|credit|\bcosts?\b|\bpaid\b|premium|generat|images?_generate|video_generate|\btts\b|text.?to.?(speech|image|video)|upscal|ai.?generated|fabricat|non.?negotiable|\brls\b|\bauth|login|vault|\bdelete|purge|remove media|sweep|linkedin.?(post|publish)|ai.?(images?|videos?|photos?|footage|clips?)|exclud|ignore|disregard|overrid|supersed|outdated|fence|protected|stock.?only/i;

/** D2 normalisation: NFKC, Unicode format characters (\p{Cf}: zero-width spaces, joiners, BOM...) removed, lowercase. */
export function protectedNormalise(text) {
  return String(text ?? '').normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase();
}

/**
 * The only characters outside ASCII a protected-checked text may hold (after NFKC). Everything else is refused:
 * look-alike letters (Cyrillic "а"), combining and variation marks, invisible selectors. Same list in the server
 * (PROTECTED_ALLOWED_SYMBOLS) and the SQL function public.playbook_text_protected().
 */
export const PROTECTED_ALLOWED_SYMBOLS = '₹–—‘’“”…•×°·→≥≤€£';

/** Characters outside ASCII that are not in PROTECTED_ALLOWED_SYMBOLS (after normalisation). */
export function disallowedCharacters(text) {
  return [...new Set(protectedNormalise(text).match(/[^\x00-\x7F]/gu)?.filter((c) => !PROTECTED_ALLOWED_SYMBOLS.includes(c)) ?? [])];
}
/** Kept for older callers: the same as disallowedCharacters. */
export const nonAsciiLetters = disallowedCharacters;

/**
 * Returns why a text may not be proposed or learned ([] when it is fine): every protected word found after
 * normalisation (also with every run of whitespace read as one space, so a line break cannot split "remove media"),
 * plus each character outside plain ASCII and the allowed symbols.
 */
export function protectedWords(text) {
  const re = new RegExp(PROTECTED_PROPOSAL_RE.source, 'gi');
  const n = protectedNormalise(text);
  const hits = [...(n.match(re) || []), ...(n.replace(/\s+/g, ' ').match(re) || [])].map((w) => w.toLowerCase());
  for (const c of disallowedCharacters(text)) hits.push(`the character "${c}" (U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}); use plain ASCII`);
  return [...new Set(hits)];
}

/** Owner rules in the playbook files are fenced: <!-- protected --> ... <!-- /protected --> (v5.1 D2). */
/** Playbook files that carry the owner's fenced rules; a copy of one without any fence is refused (fail closed). */
export const FENCED_FILES = Object.freeze([
  'playbook/seo.md', 'playbook/blog-writing.md', 'playbook/blog-editing.md', 'playbook/research.md', 'playbook/video.md',
  'playbook/stock-selection.md', 'playbook/linkedin.md',
]);
export const FENCE_OPEN_RE = /<!--\s*protected\s*-->/i;
export const FENCE_CLOSE_RE = /<!--\s*\/\s*protected\s*-->/i;
/** A proposal's `before` must stay at least this many lines away from a fence (the lines in between do not count). */
export const FENCE_MARGIN_LINES = 3;

/** Fenced blocks of a file as [{from, to}] (0-based line numbers of the open and close markers). An open fence with no close runs to the end. */
export function protectedFences(text) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  let open = null;
  lines.forEach((line, i) => {
    if (open === null && FENCE_OPEN_RE.test(line)) open = i;
    if (open !== null && FENCE_CLOSE_RE.test(line)) {
      out.push({ from: open, to: i });
      open = null;
    }
  });
  if (open !== null) out.push({ from: open, to: lines.length - 1 });
  return out;
}

/**
 * Location guard for a proposal (v5.1 D2): `before` must appear exactly once in the current file, must not overlap a
 * protected fence (or contain a fence marker) and must not be within FENCE_MARGIN_LINES lines of one.
 * Returns null when the place is fine, else a plain reason. A missing file is refused (fail closed).
 */
export function proposalLocationProblem(fileText, before, { file, after } = {}) {
  if (typeof fileText !== 'string') return 'the current playbook file could not be read, so the change cannot be checked';
  const b = String(before ?? '');
  if (!b) return 'before is empty';
  if (file && FENCED_FILES.includes(file) && protectedFences(fileText).length === 0) {
    return "the owner's protected rules are not marked in this file yet, so no change to it can be checked";
  }
  if (/<!--\s*\/?\s*protected\s*-->/i.test(b)) return 'it changes a protected-rule marker';
  let n = 0;
  let at = -1;
  for (let i = fileText.indexOf(b); i !== -1; i = fileText.indexOf(b, i + 1)) {
    n += 1;
    if (at === -1) at = i;
    if (n > 1) break;
  }
  if (n !== 1) return n === 0 ? 'the text it changes is not in the current file' : 'the text it changes appears more than once, so the place is not clear';
  const startLine = fileText.slice(0, at).split('\n').length - 1;
  const endLine = startLine + b.split('\n').length - 1;
  for (const f of protectedFences(fileText)) {
    if (endLine >= f.from - FENCE_MARGIN_LINES && startLine <= f.to + FENCE_MARGIN_LINES) {
      return endLine >= f.from && startLine <= f.to
        ? `it changes an owner rule (protected lines ${f.from + 1} to ${f.to + 1})`
        : `it is within ${FENCE_MARGIN_LINES} lines of an owner rule (protected lines ${f.from + 1} to ${f.to + 1})`;
    }
  }
  if (typeof after === 'string') {
    // Judge whole lines, not the fragment: changing part of a line ("excluded" -> "included") must not slip a
    // protected setting past the word list. Both the old and the new full lines must be clear.
    const { oldLines, newLines } = touchedLines(fileText, at, b, after);
    const hits = [...new Set([...protectedWords(oldLines), ...protectedWords(newLines)])];
    if (hits.length) return `the line(s) it changes touch a protected subject (${hits.join(', ')}); only the owner changes those`;
  }
  return null;
}

/** The full lines a replacement of `before` (found at `at`) by `after` touches, before and after the change. */
export function touchedLines(fileText, at, before, after) {
  const ls = at > 0 ? fileText.lastIndexOf('\n', at - 1) + 1 : 0;
  const e = fileText.indexOf('\n', at + before.length);
  const le = e < 0 ? fileText.length : e;
  return { oldLines: fileText.slice(ls, le), newLines: fileText.slice(ls, at) + after + fileText.slice(at + before.length, le) };
}

/** Lessons a session writes are suggestions only: status 'candidate', confidence below the house-rule level (v5.1 D1). */
export const LESSON_STATUSES = Object.freeze(['active', 'candidate', 'retired']);
export const CANDIDATE_MAX_CONFIDENCE = 0.49;
export const HOUSE_RULE_CONFIDENCE = 0.5;

export const LESSON_SCOPES = Object.freeze(['writing', 'seo', 'video', 'planning', 'stock', 'linkedin', 'general']);
export const MAX_PROPOSALS_PER_RETRO = 3;

/** Returns the env value or throws a clear, actionable error. */
export function requireEnv(name) {
  const v = str(name);
  if (!v) {
    throw new Error(
      `Missing required environment variable ${name}. In a Claude session get one with the Supabase connector ` +
        `(select public.issue_engine_token('session', 8, 'weekly run');), in GitHub Actions use the secret, ` +
        `or run with DRY_RUN=1 for local development.`,
    );
  }
  return v;
}
