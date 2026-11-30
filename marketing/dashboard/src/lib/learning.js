// v5 (ARCHITECTURE.md v5 addendum): storage meter, weekly scorecard, lessons, playbook updates, remove media.
// Plain words for the owner; every number keeps its measured / estimate label.
import { formatDate } from "./format.js";

/* ------------------------------------------------------------------ storage */
export const STORAGE_LIMIT = 1073741824; // Supabase free plan: 1 GB
export const WARN_PCT = 70;
export const ALERT_PCT = 85;

const MiB = 1048576;
/** "412 MB", "1.2 MB", "0.3 MB", "1 GB". */
export function mb(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * MiB) return `${(n / (1024 * MiB)).toFixed(n % (1024 * MiB) === 0 ? 0 : 2)} GB`;
  const v = n / MiB;
  return `${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(0) : v >= 0.1 ? v.toFixed(1) : v > 0 ? "0.1" : "0"} MB`;
}

const PREFIX_WORDS = {
  items_src: "Clips and photos kept to re-make reels",
  items_versions: "Finished blogs, pictures and reels",
  sources: "Copies of the sources we checked facts against",
  library: "Your photos and voice recordings",
  code: "The fact checker",
  other: "Other files",
};

/** null when usage was not loaded. level: calm | warn | alert. */
export function storageState(u) {
  if (!u || !Number.isFinite(Number(u.used_bytes))) return null;
  const used = Number(u.used_bytes);
  const limit = Number(u.limit_bytes) || STORAGE_LIMIT;
  const pct = Number.isFinite(Number(u.pct)) ? Number(u.pct) : Math.round((used * 1000) / limit) / 10;
  const level = pct >= ALERT_PCT ? "alert" : pct >= WARN_PCT ? "warn" : "calm";
  const parts = Object.entries(u.by_prefix || {}).map(([k, v]) => ({ key: k, bytes: Number(v) || 0, label: PREFIX_WORDS[k] || "Other files" }))
    .filter((p) => p.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  const top = parts[0] || null;
  const reason = top ? `${top.label} use the most space (${mb(top.bytes)}).` : "Nothing is stored yet.";
  const todo = level === "alert"
    ? "When it is full, new blogs and reels can't be saved. Remove media from live posts now."
    : level === "warn"
      ? "Download and remove media from posts that are already live."
      : "Nothing to do. We clear old copies every night.";
  return { used, limit, pct, level, parts, top, reason, todo, measuredAt: u.measured_at || null };
}

/* ------------------------------------------------------------------ scorecard */
/** better: which way is good. digits: decimals shown. */
export const METRICS = [
  { key: "first_pass_approval_rate", label: "Approved first time", better: "up", digits: 0 },
  { key: "revision_rounds_avg", label: "Rounds of changes per piece", better: "down", digits: 1 },
  { key: "qa_failures", label: "Pieces that went wrong", better: "down", digits: 0 },
  { key: "blogs_published", label: "Blogs that went live", better: "up", digits: 0 },
  { key: "magnific_credits_per_blog", label: "Stock credits per blog", better: "down", digits: 0 },
  { key: "gsc_clicks_30d", label: "Google clicks, last 30 days", better: "up", digits: 0 },
  { key: "linkedin_engagement_30d", label: "LinkedIn reactions, comments and shares, last 30 days", short: "LinkedIn interactions, 30 days", better: "up", digits: 0 },
];

const UNIT_WORDS = { "%": "%", rounds: "", items: "", blogs: "", credits: "", clicks: "", impressions: "", interactions: "", MB: " MB" };
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function formatMetric(m, digits = 0) {
  const v = num(m?.value);
  if (v === null) return null;
  const unit = UNIT_WORDS[m.unit] ?? (m.unit ? ` ${m.unit}` : "");
  return `${v.toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: 0 })}${unit}`;
}

/** Why a number is missing, in plain words. */
export function missingWhy(m) {
  const note = String(m?.note || "");
  if (/not connected/i.test(note)) return "Not connected yet";
  if (/no (item|blog)/i.test(note)) return "Nothing to count this week";
  return "No number this week";
}

/**
 * Rows for the latest scorecard with the change from the week before.
 * trend: { dir: up|down|same, good: true|false|null, prev: "60%" } or null when either week has no number.
 */
export function scorecardRows(cards) {
  const [cur, prev] = cards || [];
  if (!cur) return [];
  return METRICS.filter((d) => cur.metrics?.[d.key]).map((d) => {
    const m = cur.metrics[d.key];
    const p = prev?.metrics?.[d.key];
    const v = num(m.value);
    const pv = num(p?.value);
    let trend = null;
    if (v !== null && pv !== null) {
      const diff = Math.round((v - pv) * 10 ** d.digits) / 10 ** d.digits;
      const dir = diff > 0 ? "up" : diff < 0 ? "down" : "same";
      trend = { dir, good: dir === "same" ? null : dir === d.better, prev: formatMetric(p, d.digits), prevKind: p.kind };
    }
    return { ...d, metric: m, value: formatMetric(m, d.digits), kind: m.kind === "estimate" ? "estimate" : "measured", trend, why: v === null ? missingWhy(m) : null };
  });
}

/* ------------------------------------------------------------------ lessons + playbook updates */
export const SCOPE_LABEL = {
  writing: "Writing", seo: "Google search", video: "Reels", planning: "Planning", stock: "Stock photos", linkedin: "LinkedIn", general: "General",
};

export const FILE_LABEL = {
  "playbook/voice.md": "Voice and tone guide",
  "playbook/seo.md": "Google search guide",
  "playbook/blog-writing.md": "Blog writing guide",
  "playbook/blog-editing.md": "Blog editing guide",
  "playbook/planning.md": "Topic planning guide",
  "playbook/research.md": "Research guide",
  "playbook/video.md": "Reel guide",
  "playbook/stock-selection.md": "Stock photo guide",
  "playbook/linkedin.md": "LinkedIn guide",
};
export const fileLabel = (f) => FILE_LABEL[f] || FILE_LABEL[`playbook/${String(f || "").split("/").pop()}`] || "Writing guide";

/** The engine's own confidence (0..1): an estimate, so it is always labelled as one. */
export function confidenceWords(c) {
  const v = num(c);
  if (v === null) return { label: "Not sure yet", pct: null };
  const pct = Math.round(v * 100);
  return { label: v >= 0.75 ? "High" : v >= 0.5 ? "Medium" : "Low", pct };
}

export const PROPOSAL_STATUS = {
  pending: { label: "Needs your OK", tone: "brand" },
  approved: { label: "Approved", tone: "ok" },
  applied: { label: "In the guide", tone: "info" },
  rejected: { label: "Rejected", tone: "neutral" },
};

/**
 * Word-level diff of two texts: [{type: same|del|add, text}]. Common start and end are trimmed first; the middle
 * uses an LCS table, or (when too large) shows the whole middle as removed then added.
 */
export function diffWords(before = "", after = "") {
  const tok = (s) => String(s).match(/\s+|[^\s]+/g) || [];
  const a = tok(before);
  const b = tok(after);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const am = a.slice(s, a.length - e);
  const bm = b.slice(s, b.length - e);
  const out = [];
  const push = (type, text) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.type === type) last.text += text;
    else out.push({ type, text });
  };
  push("same", a.slice(0, s).join(""));
  const n = am.length, m = bm.length;
  if (n * m > 2_000_000) {
    push("del", am.join(""));
    push("add", bm.join(""));
  } else {
    const w = m + 1;
    const t = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) t[i * w + j] = am[i] === bm[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    }
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (am[i] === bm[j]) { push("same", am[i]); i++; j++; }
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) { push("del", am[i]); i++; }
      else { push("add", bm[j]); j++; }
    }
    while (i < n) push("del", am[i++]);
    while (j < m) push("add", bm[j++]);
  }
  push("same", a.slice(a.length - e).join(""));
  return out;
}

/** Owner rule: these can never change through a playbook update (the database refuses them too). */
export const PROTECTED_NOTE = "Safety, approval and budget rules can never be changed this way. Only you can change them, and never from this screen.";

/* ------------------------------------------------------------------ remove media */
/** The LinkedIn post that posted this creative (status published), or null. */
export function linkedinPostOf(item, socialPosts = []) {
  return socialPosts.find((p) => p.source_item_id === item.id && p.status === "published") || null;
}

/** When it went out: a live blog's date, a creative marked as posted, or the LinkedIn post that posted it. */
export function postedAt(item, socialPosts = []) {
  if (!item) return null;
  if (item.published_at) return item.published_at;
  return linkedinPostOf(item, socialPosts)?.published_at || null;
}

/**
 * Remove media is offered only for a blog that is live, or a picture or reel that was posted (marked as posted, or
 * posted by LinkedIn). Never for anything not yet out, and never twice.
 */
export function canRemoveMedia(item, socialPosts = []) {
  if (!item || item.media_removed_at) return false;
  if (item.type === "blog") return item.status === "published";
  if (item.status === "published") return true;
  return item.status === "approved" && !!linkedinPostOf(item, socialPosts);
}

export const removedLine = (item, socialPosts) => {
  const when = postedAt(item, socialPosts) || item.media_removed_at;
  return `Media removed — posted on ${formatDate(when, { day: "numeric", month: "short", year: "numeric" })}`;
};

/** "v2/cover.webp" from "items/<id>/v2/cover.webp". */
export const shortPath = (p) => String(p || "").replace(/^items\/[^/]+\//, "");
