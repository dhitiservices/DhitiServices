// Monthly results ("nikal") helpers: month maths in India time, coverage words and the change against last month.
// The numbers themselves come from results_month() (database) or the demo backend; nothing here makes one up.
import { todayIST, formatDate, dateOnly, plural } from "./format.js";

/** The first month the results view offers (Search Console and GA4 daily numbers start on 17 Nov 2026). */
export const RESULTS_FIRST_MONTH = "2026-11-01";

/** The first day (YYYY-MM-01) of the month that holds `ymd`. */
export const monthOf = (ymd) => `${String(ymd).slice(0, 7)}-01`;
/** The first day of the month `n` months after (n < 0: before) the month of `ymd`, or with `last`, that month's last
 *  day (YYYY-MM-DD; UTC dates, so no time zone moves the day). */
export function addMonths(ymd, n, last) {
  const d = new Date(monthOf(ymd));
  d.setUTCMonth(d.getUTCMonth() + n + (last ? 1 : 0), last ? 0 : 1);
  return d.toISOString().slice(0, 10);
}
/** Last day (YYYY-MM-DD) of the month of `ymd`. */
export const monthEnd = (ymd) => addMonths(ymd, 0, 1);
/** "December 2026" */
export const monthLabel = (ymd) => formatDate(dateOnly(ymd), { month: "long", year: "numeric" });
/** "Dec" */
export const monthShort = (ymd) => formatDate(dateOnly(ymd), { month: "short" });
/** "17 Nov" */
export const dayLabel = (ymd) => formatDate(dateOnly(ymd));

/** The months the picker offers, newest first: this month (India time) back to the first results month. */
export function resultsMonths(today = todayIST()) {
  const out = [];
  for (let m = monthOf(today); m >= RESULTS_FIRST_MONTH; m = addMonths(m, -1)) out.push(m);
  return out.length ? out : [monthOf(today)];
}

/**
 * What part of the month a figure covers, in words (lower case: it follows "Nov: " in a note).
 * state: "none" (no rows at all), "partial" (starts after the 1st, stops before the end of a past month, or has days
 * missing in between), "so_far" (this month, from the 1st to the latest day there is), "full".
 */
export function coverage(block, month, today, none = "not measured") {
  const from = block?.measured_from, to = block?.measured_to;
  if (!from) return { state: "none", text: `${none} yet` };
  const start = monthOf(month), end = monthEnd(month);
  const gap = block.days_measured == null ? 0 : (Date.parse(to) - Date.parse(from)) / 864e5 + 1 - block.days_measured;
  const miss = gap > 0 ? `, ${plural(gap, "day")} missing` : "";
  const span = from === to ? `${dayLabel(from)} only` : `${dayLabel(from)} to ${dayLabel(to)}`;
  if (from > start) return { state: "partial", text: (to < end ? `measured ${span}` : `measured from ${dayLabel(from)}`) + miss };
  if (monthOf(today) === start) return { state: "so_far", text: `so far, ${span}${miss}` };
  if (to < end) return { state: "partial", text: `measured to ${dayLabel(to)} only${miss}` };
  return gap > 0 ? { state: "partial", text: `whole month${miss}` } : { state: "full", text: "whole month" };
}

/**
 * A Studio record (blogs, leads) as the span of a month it covers: from the day it started (or the 1st) to the end of
 * the month, or to today in this month. Null when the month ends before it started (its zero would mean "not
 * started", not "nothing happened"). Fed to coverage(), so the words and the care when comparing match Google's.
 */
export const recordSpan = (b, m, today) => (!b.tracking_from || monthEnd(m) < b.tracking_from ? null
  : { measured_from: b.tracking_from > m ? b.tracking_from : m, measured_to: m === monthOf(today) ? today : monthEnd(m) });

const fmt = (v) => Number(v).toLocaleString("en-IN");

/**
 * The StatTile delta for a figure against last month. `prev` null: last month has no figure (`why` says why, e.g.
 * "not measured"). `like` false (a month in progress, or a source measured on part of a month): last month's figure
 * only, with no up or down, since the two are not like for like. No tone: more is not always better (rejected
 * leads), and Reports allows no red (DESIGN-V7 8.1).
 */
export function change(cur, prev, prevMonth, why = "not measured", like = true) {
  if (cur == null) return null;
  const name = monthShort(prevMonth);
  if (prev == null) return { text: `${name}: ${why}` };
  if (!like) return { text: `${name}: ${fmt(prev)}` };
  const d = Number(cur) - Number(prev);
  if (d === 0) return { text: `Same as ${name} (${fmt(prev)})` };
  return { dir: d > 0 ? "up" : "down", text: `${d > 0 ? "Up" : "Down"} ${fmt(Math.abs(d))} from ${fmt(prev)} in ${name}` };
}
