// Blog go-live slots. Every blog reaches the owner's Review with a go-live time that is safe to approve as it is:
// in the future (at least MIN_LEAD_HOURS ahead), at the house time (config.publishTimeIST, 10:00 IST) on a publish day
// (settings.publish_days), one blog per IST calendar day, and at most settings.blogs_per_week blogs per Monday-Sunday
// IST week. The dashboard's Approve sheet uses the item's scheduled_for whenever it is in the future, so this is the
// owner's default.
//
// A day is held by every other blog that is on the owner's desk or already decided: pending_review and
// changes_requested (their planned day), approved (its scheduled_for) and published (the day it went live).
// An update of a live post (body.refresh, revisions.md section 8: a Search Console low-CTR or boost update) is not a
// new post: it never holds a day, never counts toward blogs_per_week, and its own go-live is the next 10:00 IST at
// least MIN_LEAD_HOURS ahead on any day (planBlogSlot with refresh: true).
// Pure functions; the CLI (save-blog, reslot) reads the items and settings and writes the result.
import { config } from './config.js';
import { istToUTC, toISTDate, addDays, dayName, weekStart } from './util.js';
import { pageTitleProblems } from './blogcheck.js';

export const SLOT_STATUSES = Object.freeze(['pending_review', 'changes_requested', 'approved', 'published']);
export const MIN_LEAD_HOURS = 2;
const DEFAULT_DAYS = ['Monday', 'Wednesday', 'Friday'];
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** True for an update of a live post (save-blog --refresh): it replaces a page that is already live. */
export const isRefresh = (item) => Boolean(item?.body?.refresh && typeof item.body.refresh === 'object' && item.body.refresh.slug);

/** IST calendar day an item holds: the day it went live (published), else its scheduled_for. null when unknown. */
export function slotDateOf(item) {
  const t = item?.status === 'published' ? item.published_at || item.scheduled_for : item?.scheduled_for;
  const ms = t ? Date.parse(t) : NaN;
  return Number.isFinite(ms) ? toISTDate(new Date(ms)) : null;
}

/** settings -> { days: Set(lowercase weekday names), perWeek } with the contract defaults. */
export function slotRules(settings = {}) {
  const list = Array.isArray(settings.publish_days) && settings.publish_days.length ? settings.publish_days : DEFAULT_DAYS;
  const days = new Set(list.map((d) => String(d).trim().toLowerCase()).filter((d) => /^(mon|tues|wednes|thurs|fri|satur|sun)day$/.test(d)));
  const n = Number(settings.blogs_per_week);
  return { days: days.size ? days : new Set(DEFAULT_DAYS.map((d) => d.toLowerCase())), perWeek: Number.isInteger(n) && n >= 1 && n <= 7 ? n : 3 };
}

/**
 * The go-live slot for one blog.
 *   planned:  the topic's planned_publish_date (or the blog's current day), YYYY-MM-DD or null
 *   others:   blog items (any status; only SLOT_STATUSES hold a day); `selfId` is never counted
 * Keeps `planned` when its 10:00 IST is at least `leadHours` ahead, nobody else holds that day and its week has room;
 * otherwise the first publish day from max(planned, today) that passes the same tests.
 * Returns { date, scheduled_for, moved, reason, from }.
 */
export function planBlogSlot({ planned = null, others = [], selfId = null, settings = {}, now = new Date(), time = config.publishTimeIST, leadHours = MIN_LEAD_HOURS, horizonDays = 180, refresh = false } = {}) {
  const { days: publishDays, perWeek } = slotRules(settings);
  const days = refresh ? new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) : publishDays;
  const earliest = now.getTime() + leadHours * 3600e3;
  const holder = new Map(); // day -> title of the blog holding it
  const perWeekCount = new Map(); // Monday -> blogs that week
  for (const it of others) {
    if (!it || (selfId && it.id === selfId) || (it.type && it.type !== 'blog') || !SLOT_STATUSES.includes(it.status) || isRefresh(it)) continue;
    const d = slotDateOf(it);
    if (!d) continue;
    if (!holder.has(d)) holder.set(d, it.title || it.id || 'another blog');
    perWeekCount.set(weekStart(d), (perWeekCount.get(weekStart(d)) || 0) + 1);
  }
  const why = (d) => {
    if (Date.parse(istToUTC(d, time)) < earliest) return `the planned time (${d} ${time} IST) is past or less than ${leadHours} h away`;
    if (refresh) return null; // an update of a live post neither holds nor needs a free day
    if (holder.has(d)) return `${d} is already taken by "${holder.get(d)}" (one blog a day)`;
    if ((perWeekCount.get(weekStart(d)) || 0) >= perWeek) return `the week of ${weekStart(d)} already has ${perWeek} blogs`;
    return null;
  };
  const slot = (d) => ({ date: d, scheduled_for: istToUTC(d, time) });
  const plannedOk = typeof planned === 'string' && YMD.test(planned);
  if (plannedOk && !why(planned)) return { ...slot(planned), moved: false, reason: null, from: planned };
  const reason = plannedOk ? why(planned) : refresh ? 'the update has no go-live day yet' : 'the topic has no planned publish date';
  const today = toISTDate(now);
  const start = plannedOk && planned > today ? planned : today;
  for (let i = 0; i <= horizonDays; i++) {
    const d = addDays(start, i);
    if (days.has(dayName(d).toLowerCase()) && !why(d)) return { ...slot(d), moved: true, reason, from: plannedOk ? planned : null };
  }
  throw new Error(`no free publish slot in the ${horizonDays} days from ${start} (publish days ${[...days].join(', ')}, ${perWeek} a week)`);
}

/** True when an item's go-live time is missing, past or less than `leadHours` away (it needs a new slot). */
export function slotIsStale(item, { now = new Date(), leadHours = MIN_LEAD_HOURS } = {}) {
  const ms = item?.scheduled_for ? Date.parse(item.scheduled_for) : NaN;
  return !Number.isFinite(ms) || ms < now.getTime() + leadHours * 3600e3;
}

// =====================================================================================================================
// Date-bound copy (creatives and blogs) and the "ready for Approve" audit of a blog already in Review
// =====================================================================================================================

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';
const MONTH_INDEX = (m) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m.slice(0, 3).toLowerCase());

/**
 * Date-bound copy check for creatives: a dated claim must still be true on the publish date. Warns about any
 * "<day> <Month>" without a year (ambiguous once the year turns) and any dated day before the publish date.
 */
export function dateWarnings(body, publishDate) {
  const texts = [];
  const walk = (v, k = '') => {
    if (typeof v === 'string') { if (!/^(file|photo|clip|url|url_preview|source|title|note|focus)$/.test(k) && !/^(https?:|\/)/.test(v)) texts.push(v); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, k));
    else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) if (kk !== 'stock') walk(vv, kk);
  };
  walk(body);
  const pub = publishDate ? new Date(`${String(publishDate).slice(0, 10)}T00:00:00Z`) : null;
  const out = new Set();
  const re = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS})\\b(?:,?\\s+(\\d{4}))?`, 'gi');
  for (const t of texts) {
    for (const m of t.matchAll(re)) {
      if (!m[3]) out.add(`"${m[0]}" has no year: say which year, or make the line evergreen ("the 14th of each month")`);
      else if (pub) {
        const d = new Date(Date.UTC(+m[3], MONTH_INDEX(m[2]), +m[1]));
        if (d < pub) out.add(`"${m[0]}" is before the publish date ${pub.toISOString().slice(0, 10)}: make sure the copy treats it as past`);
      }
    }
  }
  return [...out];
}

/** The parts of a blog body a reader sees (keys dateWarnings reads; it skips 'title'): headline, page title, description, the post and its FAQ (not claims/sources). */
export function blogReaderText(body = {}) {
  const fm = body.frontmatter || {};
  return { headline: fm.title, page_title: fm.seo_title, description: fm.description, imageAlt: fm.imageAlt, markdown: body.markdown, faq: body.meta?.faq ?? [] };
}

/**
 * Why a blog waiting for review is not safe to approve with the defaults on `slotDate` (its go-live day):
 *   - it was written and date-checked for another day (frontmatter.date differs: blog-writing.md 1.9 was done for
 *     that day, so every deadline must be re-checked for the go-live day);
 *   - its page <title> would drop " | Dhiti" (no seo_title; the strict page-title rule, blogcheck.js).
 * Returns { problems: [..] (each one means: re-save it through the revisions flow), date_warnings: [..] (dates
 * in the copy that fall before the go-live day: re-read them) }.
 */
export function blogReadiness(item, slotDate) {
  const body = item?.body || {};
  const fm = body.frontmatter || {};
  const problems = [];
  if (isRefresh(item)) {
    // An update keeps the live post's date; `updated` is its go-live day (the site's dateModified).
    if (slotDate && fm.updated !== slotDate) problems.push(`this update of a live post was written and date-checked for updated ${fm.updated || '(none)'} but goes live ${slotDate}: re-check every deadline for ${slotDate} (blog-writing.md 1.9) and set updated: "${slotDate}"`);
  } else if (slotDate && fm.date !== slotDate) problems.push(`it was written and date-checked for ${fm.date || 'no date'} but goes live ${slotDate}: re-check every deadline for ${slotDate} (blog-writing.md 1.9) and set date: "${slotDate}"`);
  problems.push(...pageTitleProblems(fm, { strict: true }).errors);
  return { problems, date_warnings: slotDate ? dateWarnings(blogReaderText(body), slotDate) : [] };
}
