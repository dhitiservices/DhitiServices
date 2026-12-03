// Leads (v6.4, Module 1 "Sales Intelligence"): words, the status flow and the CSV export. Pure helpers, no data.
// The flow mirrors public.lead_set_status (supabase/migrations/v6_1_sales_intelligence.sql). The database is the
// judge: the UI only offers moves it allows, and the demo backend applies the same table.
import { hostOf, todayIST, formatDate, dateOnly } from "./format.js";

/** "20 Nov 2026" for a YYYY-MM-DD (or ISO) date; "" when missing. */
export const leadDate = (v) => (v ? formatDate(dateOnly(v), { day: "numeric", month: "short", year: "numeric" }) : "");

/** Status words and chip tones. Red is never used here: a rejected lead is a normal answer, not an error. */
export const LEAD_STATUS = {
  new: { label: "New", tone: "brand" },
  reviewed: { label: "Reviewed by me", tone: "info" },
  handed_to_sales: { label: "With Sales", tone: "active" },
  accepted: { label: "Sales accepted", tone: "ok" },
  meeting_booked: { label: "Meeting booked", tone: "ok" },
  rejected: { label: "Sales rejected", tone: "neutral" },
  dismissed: { label: "Dismissed", tone: "neutral" },
};

/** Allowed moves (from -> to), exactly as lead_set_status checks them. */
export const LEAD_MOVES = {
  new: ["reviewed", "dismissed"],
  reviewed: ["handed_to_sales", "dismissed", "new"],
  handed_to_sales: ["accepted", "rejected", "meeting_booked", "reviewed"],
  accepted: ["meeting_booked", "rejected"],
  dismissed: ["reviewed"],
  rejected: ["reviewed"],
  meeting_booked: [],
};
export const canMove = (from, to) => (LEAD_MOVES[from] || []).includes(to);
/** A reason is required for these (max 500 characters). */
export const NEEDS_REASON = new Set(["rejected", "dismissed"]);
/** Recorded as Sales feedback (actor 'sales') by the database. */
export const SALES_FEEDBACK = new Set(["accepted", "rejected", "meeting_booked"]);
export const REASON_MAX = 500;
export const NOTE_MAX = 1000;

/** The status filter (Segmented): which statuses each tab holds. */
export const STATUS_TABS = [
  { value: "new", label: "New", statuses: ["new"] },
  { value: "reviewed", label: "Reviewed", statuses: ["reviewed"] },
  { value: "sales", label: "With Sales", statuses: ["handed_to_sales"] },
  { value: "feedback", label: "Feedback", statuses: ["accepted", "rejected", "meeting_booked"] },
  { value: "all", label: "All", statuses: null },
];

/** The four steps the owner asked for, for the small progress line on a lead. */
export const FLOW_STEPS = [
  { key: "new", label: "New" },
  { key: "reviewed", label: "Reviewed" },
  { key: "handed_to_sales", label: "With Sales" },
  { key: "feedback", label: "Feedback" },
];
export function flowStep(status) {
  if (status === "new") return 0;
  if (status === "reviewed") return 1;
  if (status === "handed_to_sales") return 2;
  if (SALES_FEEDBACK.has(status)) return 3;
  return -1; // dismissed: off the flow
}

export const SERVICES = ["Back-office operations", "Accounts and finance support", "Reporting and MIS", "Customer and partner support", "Sales and marketing support", "Quality and audit"];
export const AUDIENCES = ["Corporate travel and TMCs", "Hotels and hospitality", "OTAs and travel technology", "DMCs, tour operators and agencies"];
export const CONFIDENCE = { high: "High", medium: "Medium", low: "Low" };

/** Score parts in a fixed order, with plain names. */
export const SCORE_PARTS = [
  { key: "icp", label: "Fits the companies we serve" },
  { key: "need", label: "Signs they need help" },
  { key: "service", label: "Matches one of our services" },
  { key: "timing", label: "How recent the news is" },
  { key: "data_confidence", label: "How sure the facts are" },
];

export const SORTS = [
  { value: "score", label: "Highest score" },
  { value: "newest", label: "Newest fact" },
  { value: "name", label: "Name A to Z" },
];

/** The newest dated fact of a lead (YYYY-MM-DD) from its evidence, else the score's timing part. */
export function newestFact(company, evidence = []) {
  let best = null;
  for (const e of evidence) if (e.published_date && (!best || e.published_date > best)) best = e.published_date;
  return best || company?.score_breakdown?.timing?.detail?.newest_fact || null;
}

/** Index the loaded rows by company: { contacts: Map, evidence: Map } (evidence sorted by idx). */
export function indexLeads({ contacts = [], evidence = [] }) {
  const c = new Map();
  const e = new Map();
  for (const r of contacts) (c.get(r.company_id) || c.set(r.company_id, []).get(r.company_id)).push(r);
  for (const r of evidence) (e.get(r.company_id) || e.set(r.company_id, []).get(r.company_id)).push(r);
  for (const list of e.values()) list.sort((a, b) => a.idx - b.idx);
  for (const list of c.values()) list.sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
  return { contacts: c, evidence: e };
}

/** One CSV cell: always quoted, quotes doubled. A cell that a spreadsheet would run as a formula gets a leading '. */
export function csvCell(v) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export const CSV_COLUMNS = [
  "company", "website", "country", "service", "audience", "score", "status", "status_reason",
  "top_contact_name", "top_contact_title", "top_contact_source", "newest_fact_date", "first_evidence_url",
];

/** The filtered rows as CSV text (UTF-8, CRLF line ends, header first). */
export function leadsCsv(rows, idx) {
  const lines = [CSV_COLUMNS.map(csvCell).join(",")];
  for (const c of rows) {
    const contact = idx.contacts.get(c.id)?.[0];
    const ev = idx.evidence.get(c.id) || [];
    lines.push([
      c.name,
      c.website_status === "unavailable" ? "" : c.website,
      c.hq_country,
      c.service,
      c.audience,
      c.score,
      LEAD_STATUS[c.status]?.label || c.status,
      c.status_reason,
      contact?.name,
      contact?.title,
      contact?.source_url,
      newestFact(c, ev),
      ev[0]?.source_url,
    ].map(csvCell).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

export const csvFilename = (now = new Date()) => `leads-${todayIST(now)}.csv`;

/** Saves text as a file in the browser (a Blob link). */
export function downloadText(text, filename, type = "text/csv;charset=utf-8") {
  const blob = new Blob(["﻿", text], { type }); // BOM so Excel reads UTF-8
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** The timing part's detail ({newest_fact, age_days}) or any other detail value, in plain words. */
export function partDetail(key, detail) {
  if (detail == null || detail === "") return "";
  if (typeof detail === "string") return detail;
  if (typeof detail === "number") return String(detail);
  if (key === "timing" && typeof detail === "object") {
    const { newest_fact: d, age_days: a } = detail;
    if (!d) return "No dated fact found.";
    return `Newest fact is from ${leadDate(d)}${Number.isFinite(a) ? `, ${a === 1 ? "1 day" : `${a} days`} ago` : ""}.`;
  }
  if (Array.isArray(detail)) return detail.join(", ");
  return Object.entries(detail).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(", ");
}

/** "[2] and [3]" style citations -> parts [{text} | {ref}], so the page can turn them into links. */
export function splitRefs(text = "") {
  const out = [];
  let last = 0;
  const re = /\[(\d{1,3})\]/g;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ ref: Number(m[1]) });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export const domainOf = (url) => hostOf(url) || "";
