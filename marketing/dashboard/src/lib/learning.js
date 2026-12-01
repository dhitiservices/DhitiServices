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
  items_src: "Reel clips",
  items_versions: "Finished and older versions",
  sources: "Fact-check sources",
  library: "Your library",
  code: "Website code copies",
  other: "Other",
};

const MB1 = 1048576;
/** Whole MB with thousands separators: "1,024 MB". */
export const wholeMb = (bytes) => `${Math.round((Number(bytes) || 0) / MB1).toLocaleString("en-IN")} MB`;

/**
 * null when usage was not loaded. level: calm | warn | alert. `live` is settings.data.storage_sweep_live (the owner's
 * "Automatic clean-up" switch, D4): the copy never claims a clean-up that is switched off.
 */
export function storageState(u, live = false) {
  if (!u || !Number.isFinite(Number(u.used_bytes))) return null;
  const used = Number(u.used_bytes);
  const limit = Number(u.limit_bytes) || STORAGE_LIMIT;
  const pct = Number.isFinite(Number(u.pct)) ? Number(u.pct) : (used * 100) / limit;
  const level = pct >= ALERT_PCT ? "alert" : pct >= WARN_PCT ? "warn" : "calm";
  const parts = Object.entries(u.by_prefix || {}).map(([k, v]) => ({ key: k, bytes: Number(v) || 0, label: PREFIX_WORDS[k] || "Other" }))
    .filter((p) => p.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  const top = parts[0] || null;
  const left = Math.max(0, limit - used);
  const todo = level === "alert"
    ? "Storage is almost full. Save a copy, then delete files from live posts. When it's full, new blogs and reels can't be saved."
    : level === "warn"
      ? `Storage is filling up. Save a copy, then delete files from older posts.${live ? "" : " Or turn on automatic clean-up in Settings."}`
      : live ? "Plenty of space. Studio clears old copies every night." : "Plenty of space. Automatic clean-up is off.";
  return {
    used, limit, pct, level, parts, top, left, todo, reason: todo, live: !!live,
    usedWords: `${wholeMb(used)} used`,
    leftWords: `About ${wholeMb(left)} left of ${wholeMb(limit)}`,
    measuredAt: u.measured_at || null,
  };
}

/* ------------------------------------------------------------------ scorecard */
/** better: which way is good. digits: decimals shown. Six tiles, always a complete grid (UI-SPEC E.2). */
export const METRICS = [
  { key: "first_pass_approval_rate", label: "Approved the first time", better: "up", digits: 0 },
  { key: "revision_rounds_avg", label: "Changes asked per piece", better: "down", digits: 1, suffix: " on average" },
  { key: "qa_failures", label: "Pieces Studio couldn't make", better: "down", digits: 0 },
  { key: "blogs_published", label: "Blogs that went live", better: "up", digits: 0 },
  // The 30-day numbers sit in their own row, "Last 30 days" (critique 2 #12).
  { key: "gsc_clicks_30d", label: "Google clicks", better: "up", digits: 0, window: 30 },
  { key: "linkedin_engagement_30d", label: "LinkedIn reactions", better: "up", digits: 0, window: 30 },
];
/** Shown only when it was measured from the account balance (D9); never a list-price figure. */
export const CREDITS_METRIC = { key: "magnific_credits_per_blog", label: "Stock credits used this week", better: "down", digits: 0, note: "Measured from the account balance before and after." };

const UNIT_WORDS = { "%": "%", rounds: "", items: "", blogs: "", credits: "", clicks: "", impressions: "", interactions: "", MB: " MB" };
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function formatMetric(m, digits = 0) {
  const v = num(m?.value);
  if (v === null) return null;
  const unit = UNIT_WORDS[m.unit] ?? (m.unit ? ` ${m.unit}` : "");
  return `${v.toLocaleString("en-IN", { maximumFractionDigits: digits, minimumFractionDigits: 0 })}${unit}`;
}

/** The label every number carries (D9): Measured, Estimate, Not connected, Not measured. */
export function kindOf(m) {
  const k = String(m?.kind || "").toLowerCase();
  const note = String(m?.note || "");
  if (num(m?.value) === null) return k === "not connected" || /not connected/i.test(note) ? "Not connected" : "Not measured";
  if (k === "estimate") return "Estimate";
  return "Measured";
}

/** Why a number is missing, in plain words. */
export function missingWhy(m) {
  return kindOf(m) === "Not connected" ? "Not connected yet" : "Not measured this week";
}

/**
 * Tiles for the latest scorecard with last week's number. Never invents a count: "3 of 4" only when the metric's
 * note carries both numbers.
 */
export function scorecardRows(cards) {
  const [cur, prev] = cards || [];
  if (!cur) return [];
  const defs = [...METRICS];
  const credits = cur.metrics?.[CREDITS_METRIC.key];
  if (credits && String(credits.kind).toLowerCase() === "measured" && num(credits.value) !== null) defs.push(CREDITS_METRIC);
  return defs.map((d) => {
    const m = cur.metrics?.[d.key] || { value: null, kind: d.key.startsWith("gsc") || d.key.startsWith("linkedin") ? "not connected" : "not measured" };
    const p = prev?.metrics?.[d.key];
    const v = num(m.value);
    const pv = num(p?.value);
    const counts = String(m.note || "").match(/\b(\d+) of (\d+)\b/);
    const pcounts = String(p?.note || "").match(/\b(\d+) of (\d+)\b/);
    let trend = null;
    if (v !== null && pv !== null) {
      const diff = Math.round((v - pv) * 10 ** d.digits) / 10 ** d.digits;
      const dir = diff > 0 ? "up" : diff < 0 ? "down" : "same";
      trend = { dir, good: dir === "same" ? null : dir === d.better, prev: pcounts && d.key === "first_pass_approval_rate" ? `${pcounts[1]} of ${pcounts[2]}` : formatMetric(p, d.digits) };
    }
    let value = formatMetric(m, d.digits);
    if (value !== null && counts && d.key === "first_pass_approval_rate") value = `${counts[1]} of ${counts[2]}`;
    const kind = kindOf(m);
    return {
      ...d, metric: m, value, kind, trend,
      change: value === null ? missingWhy(m) : trend ? `Last week: ${trend.prev}` : "Last week: no number",
      note: d.note || m.note || (kind === "Measured" ? "Counted from Studio's own records." : kind === "Estimate" ? "An estimate, not a measured number." : ""),
    };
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

/**
 * The engine's own confidence (0..1) as a word only (never a percent: the number is an estimate, and a suggested
 * lesson is capped below 0.5 by the database, D1).
 */
export function confidenceWords(c) {
  const v = num(c);
  if (v === null || v < 0.5) return { label: "not sure yet" };
  return { label: v >= 0.75 ? "sure" : "fairly sure" };
}

export const LESSON_STATUS = {
  candidate: { label: "Suggested", tone: "brand" },
  active: { label: "Following", tone: "ok" },
  retired: { label: "Not used", tone: "neutral" },
};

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
  return mergeRuns(out);
}

/**
 * UI-SPEC D.11: del/add runs separated only by whitespace become one span each, a whitespace-only change is shown
 * as unchanged text, and trailing newlines are dropped.
 */
export function mergeRuns(parts) {
  // 1. A "same" part that is only whitespace, between two changed parts, joins both sides.
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const prev = out[out.length - 1];
    const next = parts[i + 1];
    if (p.type === "same" && /^\s+$/.test(p.text) && prev && prev.type !== "same" && next && next.type !== "same") {
      // Attach the space to every pending changed run (both del and add), so each side reads as one phrase.
      let j = out.length - 1;
      while (j >= 0 && out[j].type !== "same") { out[j] = { ...out[j], text: out[j].text + p.text, joined: true }; j--; }
      continue;
    }
    out.push({ ...p });
  }
  // 2. Gather consecutive changed parts: all dels first, then all adds.
  const merged = [];
  let dels = "", adds = "";
  const flush = () => {
    if (dels) merged.push({ type: "del", text: dels });
    if (adds) merged.push({ type: "add", text: adds });
    dels = ""; adds = "";
  };
  for (const p of out) {
    if (p.type === "del") dels += p.text;
    else if (p.type === "add") adds += p.text;
    else { flush(); merged.push(p); }
  }
  flush();
  // 3. Whitespace-only changes are not highlighted; a trailing space inside a mark moves outside it.
  const final = [];
  for (const p of merged) {
    if (p.type !== "same" && !p.text.trim()) { if (p.type === "add") final.push({ type: "same", text: p.text }); continue; }
    if (p.type !== "same") {
      const m = p.text.match(/^(\s*)(.*?)(\s*)$/s);
      if (m[1]) final.push({ type: "same", text: m[1], side: p.type });
      final.push({ type: p.type, text: m[2] });
      if (m[3]) final.push({ type: "same", text: m[3], side: p.type });
    } else final.push(p);
  }
  while (final.length && !final[final.length - 1].text.replace(/\n+$/, "")) final.pop();
  if (final.length) {
    const last = final[final.length - 1];
    final[final.length - 1] = { ...last, text: last.text.replace(/\n+$/, "") };
  }
  return final;
}

/** Share of the tokens that changed (0..1): above 0.5 the screen shows plain before / after text instead. */
export function changedShare(before = "", after = "", parts = diffWords(before, after)) {
  const words = (t) => (String(t).match(/\S+/g) || []).length;
  const total = Math.max(1, words(before) + words(after));
  const changed = parts.filter((p) => p.type !== "same").reduce((k, p) => k + words(p.text), 0);
  return changed / total;
}

/** Owner rule: these can never change through a playbook update (the database refuses them too). */
export const PROTECTED_NOTE = "Rules about safety, approval, costs and stock photos can never be changed here.";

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
 * D5: a LinkedIn post that still uses this item and is not final (anything but published, failed or cancelled).
 * Same test as the server's owner_media_busy: the post's source item, its blog, or (no source yet) the same format.
 */
export function busyPostOf(item, socialPosts = []) {
  if (!item) return null;
  return socialPosts.find((p) => !["published", "failed", "cancelled"].includes(p.status)
    && (p.source_item_id === item.id || p.blog_item_id === item.id
      || (!p.source_item_id && p.format === item.type && p.blog_item_id === item.parent_id))) || null;
}

/**
 * Free up space is offered only for a blog that is live, or a picture or reel that was posted (marked as posted, or
 * posted by LinkedIn), never twice, and never while a LinkedIn post still uses the files (D5).
 */
export function mediaGone(item, socialPosts = []) {
  if (!item || item.media_removed_at) return false;
  if (item.type === "blog") return item.status === "published";
  if (item.status === "published") return true;
  return item.status === "approved" && !!linkedinPostOf(item, socialPosts);
}
export function canRemoveMedia(item, socialPosts = []) {
  return mediaGone(item, socialPosts) && !busyPostOf(item, socialPosts);
}

export const removedLine = (item, socialPosts) => {
  const when = postedAt(item, socialPosts) || item.media_removed_at;
  return `Files deleted · posted on ${formatDate(when, { day: "numeric", month: "short", year: "numeric" })}`;
};

/** "v2/cover.webp" from "items/<id>/v2/cover.webp". */
export const shortPath = (p) => String(p || "").replace(/^items\/[^/]+\//, "");
