// Blog go-live slots, the same rules as the engine (marketing/engine/src/schedule.js planBlogSlot; a parity test in
// marketing/engine/test/blog-ready.test.mjs keeps the two in step). The Approve sheet and Shift+A use this default,
// so pressing Approve as it is never puts two blogs on one day or more than settings.blogs_per_week in a week, even
// when a blog's planned time passed before the engine's daily `reslot` moved it:
//   - 10:00 IST on a day at least LEAD_MIN minutes ahead;
//   - one blog per IST day: other blogs waiting for review, sent back, approved or published hold their days;
//   - at most settings.blogs_per_week (default 3) blogs per Monday-Sunday IST week;
//   - a moved blog goes to the next day in settings.publish_days (default Monday, Wednesday, Friday);
//   - an update of a live post (body.refresh: a Search Console low-CTR or boost update) is not a new post: it holds
//     no day, does not count toward the weekly cap, and may go live on any day.
// Pure and self-contained (no React, no imports), so the engine's tests can load it with node.

export const SLOT_STATUSES = Object.freeze(["pending_review", "changes_requested", "approved", "published"]);
/** The owner approves now: a slot only needs to be a few minutes ahead (the engine keeps 2 hours when it plans). */
export const LEAD_MIN = 15;
const IST_MIN = 330;
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DEFAULT_DAYS = ["Monday", "Wednesday", "Friday"];
const YMD = /^\d{4}-\d{2}-\d{2}$/;

const istDate = (ms) => new Date(ms + IST_MIN * 60000).toISOString().slice(0, 10);
const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayName = (ymd) => DAY_NAMES[new Date(`${ymd}T00:00:00Z`).getUTCDay()];
const weekStart = (ymd) => addDays(ymd, -((new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7));
/** YYYY-MM-DD + HH:MM read as IST -> ISO instant. */
export const istSlot = (ymd, time = "10:00") => new Date(`${ymd}T${time}:00+05:30`).toISOString();

/** True for an update of a live post (engine save-blog --refresh). */
export const isRefresh = (item) => Boolean(item?.body?.refresh && typeof item.body.refresh === "object" && item.body.refresh.slug);

/** IST calendar day an item holds: the day it went live (published), else its scheduled_for. null when unknown. */
export function slotDateOf(item) {
  const t = item?.status === "published" ? item.published_at || item.scheduled_for : item?.scheduled_for;
  const ms = t ? Date.parse(t) : NaN;
  return Number.isFinite(ms) ? istDate(ms) : null;
}

/** settings -> { days: Set(lowercase weekday names), perWeek } with the engine's defaults. */
export function slotRules(settings = {}) {
  const list = Array.isArray(settings?.publish_days) && settings.publish_days.length ? settings.publish_days : DEFAULT_DAYS;
  const days = new Set(list.map((d) => String(d).trim().toLowerCase()).filter((d) => /^(mon|tues|wednes|thurs|fri|satur|sun)day$/.test(d)));
  const n = Number(settings?.blogs_per_week);
  return { days: days.size ? days : new Set(DEFAULT_DAYS.map((d) => d.toLowerCase())), perWeek: Number.isInteger(n) && n >= 1 && n <= 7 ? n : 3 };
}

/**
 * The go-live slot for one blog (engine planBlogSlot): `planned` (YYYY-MM-DD) when its 10:00 IST is at least
 * `leadMin` minutes ahead, nobody else holds that day and its week has room; otherwise the first publish day from
 * max(planned, today) that passes the same tests. Returns { date, scheduled_for, moved, reason } or null when no
 * day in `horizonDays` is free.
 */
export function planBlogSlot({ planned = null, others = [], selfId = null, settings = {}, now = new Date(), time = "10:00", leadMin = LEAD_MIN, horizonDays = 180, refresh = false } = {}) {
  const { days: publishDays, perWeek } = slotRules(settings);
  const days = refresh ? new Set(DAY_NAMES.map((d) => d.toLowerCase())) : publishDays;
  const earliest = now.getTime() + leadMin * 60000;
  const holder = new Map();
  const perWeekCount = new Map();
  for (const it of others || []) {
    if (!it || (selfId && it.id === selfId) || (it.type && it.type !== "blog") || !SLOT_STATUSES.includes(it.status) || isRefresh(it)) continue;
    const d = slotDateOf(it);
    if (!d) continue;
    if (!holder.has(d)) holder.set(d, it.title || "another blog");
    perWeekCount.set(weekStart(d), (perWeekCount.get(weekStart(d)) || 0) + 1);
  }
  const why = (d) => {
    if (Date.parse(istSlot(d, time)) < earliest) return "its planned time has passed";
    if (refresh) return null;
    if (holder.has(d)) return `"${holder.get(d)}" already goes live that day`;
    if ((perWeekCount.get(weekStart(d)) || 0) >= perWeek) return `that week already has ${perWeek} blogs`;
    return null;
  };
  const plannedOk = typeof planned === "string" && YMD.test(planned);
  if (plannedOk && !why(planned)) return { date: planned, scheduled_for: istSlot(planned, time), moved: false, reason: null };
  const reason = plannedOk ? why(planned) : refresh ? "the update has no go-live day yet" : "it has no planned day";
  const today = istDate(now.getTime());
  const start = plannedOk && planned > today ? planned : today;
  for (let i = 0; i <= horizonDays; i++) {
    const d = addDays(start, i);
    if (days.has(dayName(d).toLowerCase()) && !why(d)) return { date: d, scheduled_for: istSlot(d, time), moved: true, reason };
  }
  return null;
}

/**
 * The Approve default for a blog: its scheduled_for when that is still ahead and its day is free (the engine chose
 * it), else the engine's rules from its planned day. Falls back to the next day at 10:00 IST only if no slot exists.
 */
export function defaultBlogSlot(item, topic, { items = [], settings = {}, now = new Date() } = {}) {
  const ms = item?.scheduled_for ? Date.parse(item.scheduled_for) : NaN;
  const ahead = Number.isFinite(ms) && ms > now.getTime() + LEAD_MIN * 60000;
  const planned = ahead ? istDate(ms) : topic?.planned_publish_date || null;
  const p = planBlogSlot({ planned, others: items, selfId: item?.id, settings, now, refresh: isRefresh(item) });
  if (p && !p.moved && ahead) return item.scheduled_for; // keep the exact time the engine set
  return p ? p.scheduled_for : istSlot(addDays(istDate(now.getTime()), 1));
}

/**
 * Why a go-live time the owner picked clashes with the house rules (one blog a day, the weekly cap), or null.
 * Shown in the Approve sheet; it never blocks the owner.
 */
export function slotClash(iso, item, { items = [], settings = {} } = {}) {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms) || isRefresh(item)) return null;
  const d = istDate(ms);
  const { perWeek } = slotRules(settings);
  let same = null;
  let week = 0;
  for (const it of items || []) {
    if (!it || it.id === item?.id || (it.type && it.type !== "blog") || !SLOT_STATUSES.includes(it.status) || isRefresh(it)) continue;
    const od = slotDateOf(it);
    if (!od) continue;
    if (od === d && !same) same = it;
    if (weekStart(od) === weekStart(d)) week += 1;
  }
  if (same) return `"${same.title || "Another blog"}" already goes live on this day. Two blogs on one day compete with each other.`;
  if (week >= perWeek) return `This week already has ${perWeek} blogs, the most your settings allow.`;
  return null;
}
