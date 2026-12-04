// Formatting helpers. All calendar maths is done in IST (Asia/Kolkata), the team's time zone.
export const TZ = "Asia/Kolkata";
const IST_OFFSET_MIN = 330;

const fmtCache = new Map();
function fmt(opts) {
  const key = JSON.stringify(opts);
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat("en-IN", { timeZone: TZ, ...opts }));
  return fmtCache.get(key);
}

const toDate = (v) => (v instanceof Date ? v : v ? new Date(v) : null);
const valid = (d) => d && !Number.isNaN(d.getTime());

export function formatDate(v, opts = { day: "numeric", month: "short" }) {
  const d = toDate(v);
  return valid(d) ? fmt(opts).format(d) : "";
}
export const formatDay = (v) => formatDate(v, { weekday: "short", day: "numeric", month: "short" });
export const formatLongDay = (v) => formatDate(v, { weekday: "long", day: "numeric", month: "long" });
export const formatTime = (v) => formatDate(v, { hour: "numeric", minute: "2-digit", hour12: true }).replace(" ", " ");
export const formatDateTime = (v) => {
  const d = toDate(v);
  return valid(d) ? `${formatDay(d)}, ${formatTime(d)}` : "";
};

/** A plain YYYY-MM-DD date (topics.planned_publish_date) at noon IST, so formatting never slips a day. */
export function dateOnly(s) {
  if (!s) return null;
  return new Date(`${String(s).slice(0, 10)}T12:00:00+05:30`);
}

/** Today's date in IST as YYYY-MM-DD. */
export function todayIST(now = new Date()) {
  return new Date(now.getTime() + IST_OFFSET_MIN * 60000).toISOString().slice(0, 10);
}

/** Monday (YYYY-MM-DD, IST) of the week containing `v`. */
export function weekStartIST(v = new Date()) {
  const d = new Date(toDate(v).getTime() + IST_OFFSET_MIN * 60000);
  const dow = (d.getUTCDay() + 6) % 7; // Mon=0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

/** A Monday-to-Sunday week by its dates: "7–13 Dec", "30 Nov – 6 Dec" (labels say which dates, never a guess). */
export function weekRange(monday) {
  if (!monday) return "";
  const a = dateOnly(monday);
  const b = dateOnly(addDays(String(monday).slice(0, 10), 6));
  const sameMonth = formatDate(a, { month: "short" }) === formatDate(b, { month: "short" });
  return sameMonth
    ? `${formatDate(a, { day: "numeric" })}–${formatDate(b, { day: "numeric", month: "short" })}`
    : `${formatDate(a, { day: "numeric", month: "short" })} – ${formatDate(b, { day: "numeric", month: "short" })}`;
}

export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** ISO instant -> value for <input type="datetime-local"> expressed in IST. */
export function toISTInput(iso) {
  const d = toDate(iso);
  if (!valid(d)) return "";
  return new Date(d.getTime() + IST_OFFSET_MIN * 60000).toISOString().slice(0, 16);
}
/** <input type="datetime-local"> value (read as IST) -> ISO instant. */
export function fromISTInput(v) {
  if (!v) return null;
  const d = new Date(`${v}:00+05:30`);
  return valid(d) ? d.toISOString() : null;
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function relative(v, now = Date.now()) {
  const d = toDate(v);
  if (!valid(d)) return "";
  const s = Math.round((d.getTime() - now) / 1000);
  const a = Math.abs(s);
  if (a < 45) return s <= 0 ? "just now" : "in a moment";
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (a < 86400 * 7) return rtf.format(Math.round(s / 86400), "day");
  return formatDate(d, { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function duration(start, end) {
  const a = toDate(start), b = toDate(end);
  if (!valid(a) || !valid(b)) return "";
  const s = Math.max(0, Math.round((b - a) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

export function greeting(now = new Date()) {
  const h = Number(fmt({ hour: "numeric", hour12: false }).format(now));
  // Neutral at night too: "Working late" read as a judgement when the owner opens Studio in the evening.
  if (h >= 5 && h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * Body text and reading time, the same definition as the website (scripts/reading-time.mjs) and the engine's
 * check-blog (marketing/engine/src/blogcheck.js); marketing/engine/test/length.test.mjs checks that all three agree.
 * Body text = every word a reader reads in the article (headings, lists, table cells, the FAQ); not the frontmatter,
 * link URLs, images, code, HTML comments or markdown marks. A word has at least one letter or digit ("GSTR-2B" is one).
 * Reading time = words / 250 words per minute, rounded up, at least 1 minute.
 */
export const WORDS_PER_MINUTE = 250;

export function countWords(md = "") {
  const text = String(md ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+/gm, " ")
    .replace(/\|/g, " ");
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

export const readMinutes = (words) => Math.max(1, Math.ceil((Number(words) || 0) / WORDS_PER_MINUTE));

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function bytes(n) {
  if (!Number.isFinite(n)) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

export function seconds(n) {
  if (!Number.isFinite(n)) return "";
  const s = Math.round(n);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`;
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

export function slugifyFile(name) {
  const dot = name.lastIndexOf(".");
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "file";
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  return ext ? `${base}.${ext}` : base;
}

export function uuid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
}
