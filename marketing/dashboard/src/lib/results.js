// Monthly results ("nikal") helpers: month maths in India time, coverage words and the change against last month.
// The numbers themselves come from results_month() (database) or the demo backend; nothing here makes one up.
import { todayIST, formatDate, dateOnly, plural } from "./format.js";

/** The first month the results view offers (Search Console and GA4 daily numbers start on 17 Nov 2026). */
export const RESULTS_FIRST_MONTH = "2026-11-01";

const ymParts = (ymd) => { const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number); return { y, m, d }; };
const pad = (n) => String(n).padStart(2, "0");

/** The first day (YYYY-MM-01) of the month that holds `ymd`. */
export const monthOf = (ymd) => `${String(ymd).slice(0, 7)}-01`;
/** The month `n` months after (or before, n < 0) the month of `ymd`, as YYYY-MM-01. */
export function addMonths(ymd, n) {
  const { y, m } = ymParts(ymd);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}-01`;
}
/** Last day (YYYY-MM-DD) of the month of `ymd`. */
export function monthEnd(ymd) {
  const { y, m } = ymParts(ymd);
  return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}
/** "December 2026" */
export const monthLabel = (ymd) => formatDate(dateOnly(ymd), { month: "long", year: "numeric" });
/** "Dec" */
export const monthShort = (ymd) => formatDate(dateOnly(ymd), { month: "short" });
/** "17 Nov" */
export const dayLabel = (ymd) => formatDate(dateOnly(ymd));

/** The months the picker offers, newest first: this month (India time) back to the first results month. */
export function resultsMonths(today = todayIST()) {
  const out = [];
  const first = RESULTS_FIRST_MONTH;
  let m = monthOf(today);
  if (m < first) return [m];
  while (m >= first && out.length < 120) { out.push(m); m = addMonths(m, -1); }
  return out;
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

/** True when the month ends before a record started (so its zero means "not started", not "nothing happened"). */
export const notStarted = (trackingFrom, month) => !trackingFrom || monthEnd(month) < trackingFrom;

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
