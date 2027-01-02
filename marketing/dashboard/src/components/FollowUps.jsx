// Lead follow-ups (Studio v8): one next step per company, with who does it and by when. Only the team sees them; Studio
// never contacts anyone. Writing goes through lead_followup_set, which also keeps it in the lead's history.
import { useEffect, useRef, useState } from "react";
import { CalendarCheck, ChevronRight } from "lucide-react";
import { Link } from "../lib/router.jsx";
import { Button, Card, Chip, Field, SectionTitle, cx } from "./ui.jsx";
import { useToast } from "./Toast.jsx";
import { useStudio } from "../lib/studio.js";
import { LEAD_STATUS } from "../lib/leads.js";
import { addDays, dateOnly, formatDate, todayIST } from "../lib/format.js";

const day = (v) => formatDate(dateOnly(v), { weekday: "short", day: "numeric", month: "short" });
const dueOf = (v) => { const t = todayIST(); return !v ? ["No date", "neutral"] : v < t ? [`Late, ${day(v)}`, "warn"] : v === t ? ["Today", "brand"] : [day(v), "neutral"]; };

export function FollowUps({ s, focus }) {
  const ref = useRef(null);
  const rows = [...s.followups].sort((a, b) => String(a.due_on || "9").localeCompare(String(b.due_on || "9")));
  useEffect(() => { if (focus && rows.length) ref.current?.scrollIntoView({ block: "start" }); }, [focus, rows.length]);
  if (!rows.length) return null; // nothing to follow up, or the part is not switched on: the list below is enough
  return (
    <section ref={ref} className="mb-8 scroll-mt-20 lg:mb-10" data-testid="followups">
      <SectionTitle>Follow up next</SectionTitle>
      <Card className="overflow-hidden"><ul className="divide-y divide-[var(--hairline)]">{rows.map((f) => { const [words, tone] = dueOf(f.due_on); return (
        <li key={f.company_id}><Link to={`/leads/${f.company_id}`} className="flex min-h-[64px] items-center gap-4 px-4 py-3 transition-colors hover:bg-[var(--hover)] lg:px-5">
          <span className="min-w-0 flex-1"><span className="line-clamp-2 text-headline font-medium text-ink">{f.next_step}</span><span className="block truncate text-footnote text-ink-mute">{[f.name, LEAD_STATUS[f.status]?.label, f.owner].filter(Boolean).join(" · ")}</span></span>
          <Chip size="sm" tone={tone} quiet={tone === "neutral"}>{words}</Chip><ChevronRight className="h-4 w-4 shrink-0 text-ink-icon max-sm:hidden" aria-hidden /></Link></li>); })}</ul></Card>
    </section>
  );
}

export function FollowUpCard({ companyId, onSaved }) {
  const s = useStudio();
  const toast = useToast();
  const cur = s.followups.find((f) => f.company_id === companyId);
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  if (s.loading) return null;
  if (s.followupsPart.off || s.followupsPart.failed) return <p className="px-1 text-footnote text-ink-mute" data-testid="followup-off">{s.followupsPart.failed ? "Couldn't load the follow-up for this lead." : "Follow-ups are not switched on yet."}</p>;
  const save = async (v) => {
    setBusy(true);
    try { await s.d.backend.leadFollowupSet(companyId, v); await Promise.all([s.reload(), onSaved?.()]); setEdit(null); toast({ tone: "ok", title: v.next_step ? "Next step saved" : "Marked as done" }); }
    catch (e) { toast({ tone: "danger", title: "Couldn't save that", description: e.message }); } finally { setBusy(false); }
  };
  const [words, tone] = cur ? dueOf(cur.due_on) : [];
  return (
    <section className={cx("card p-4 lg:p-5")} data-testid="followup-card">
      <div className="flex items-center justify-between gap-2"><h2 className="text-headline font-semibold text-ink">Follow-up</h2>{cur && !edit && <Chip size="sm" tone={tone}>{words}</Chip>}</div>
      {edit ? (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); save(edit); }}>
          <Field label="What is the next step?" hint="Write the role, not a person's name."><input className="input" maxLength={300} required autoFocus value={edit.next_step} onChange={(e) => setEdit({ ...edit, next_step: e.target.value })} data-testid="followup-step" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Who"><input className="input" maxLength={60} value={edit.owner} onChange={(e) => setEdit({ ...edit, owner: e.target.value })} /></Field>
            <Field label="By"><input className="input" type="date" required value={edit.due_on || ""} onChange={(e) => setEdit({ ...edit, due_on: e.target.value })} /></Field>
          </div>
          <div className="flex gap-2"><Button type="submit" variant="primary" size="sm" loading={busy} data-testid="followup-save">Save</Button><Button size="sm" variant="plain" onClick={() => setEdit(null)}>Cancel</Button></div>
        </form>
      ) : (
        <>
          <p className="mt-1.5 text-callout text-ink-soft">{cur ? `${cur.next_step}${cur.owner ? `. ${cur.owner}` : ""}` : "No next step yet. Write one, so this lead is not forgotten."}</p>
          <div className="mt-3 flex gap-2">
            {cur && <Button size="sm" icon={CalendarCheck} loading={busy} onClick={() => save({ owner: cur.owner, next_step: "", due_on: null })}>Done</Button>}
            <Button size="sm" variant={cur ? "plain" : "secondary"} onClick={() => setEdit({ owner: cur?.owner || "", next_step: cur?.next_step || "", due_on: cur?.due_on || addDays(todayIST(), 3) })} data-testid="followup-edit">{cur ? "Change" : "Add a next step"}</Button>
          </div>
        </>
      )}
    </section>
  );
}
