// Leads (v6): a ready stub. Another agent builds the real page after the Apple redesign.
//
// Build it with the v6 pieces (UI-SPEC V6.3), not new ones:
// - PageHeader (components/Shell.jsx): the large title. The TopBar picks up "Leads" from NAV by itself.
// - List + ListRow (components/List.jsx): one inset group per section, e.g. "To look at", "Saved", "Not a fit".
//   A lead row: leading={<Avatar …/>} or icon + tile="purple", title = company, subtitle = why it may need Dhiti,
//   detail = a short label, to={`/leads/${id}`}. The detail page is already routed here as `id`.
// - Segmented (components/ui.jsx) for filters, Chip for status, EmptyState for empty groups, Sheet for a bottom sheet.
// - Every number gets a MEASURED / ESTIMATE / UNAVAILABLE label. Real lead data comes from Supabase only, never from
//   files in git; demo data must be obviously fictional (Example Tours Ltd, example.com).
// - Nothing is ever sent to a lead from here without the owner's own tap and approval.
import { UsersRound, Search, ShieldCheck, Hand } from "lucide-react";
import { PageHeader } from "../components/Shell.jsx";
import { List, ListRow } from "../components/List.jsx";
import { EmptyState } from "../components/ui.jsx";

export default function Leads({ id }) {
  return (
    <div className="page page-read" data-testid="leads-page" data-lead={id || undefined}>
      <PageHeader title="Leads" subtitle="Companies that may need Dhiti, with the reason why." />

      <div className="card mb-8" data-testid="leads-empty">
        <EmptyState icon={UsersRound} title="No leads yet">
          Leads will show up here once Studio starts finding them. You decide who to contact. Nothing is sent without you.
        </EmptyState>
      </div>

      <List header="How it will work" footer="This page is being built. It has no buttons yet, so nothing here can change anything.">
        <ListRow icon={Search} tile="indigo" title="Studio finds companies" subtitle="TMCs, hotels, OTAs, tour operators and agencies that may need our help, from public information." />
        <ListRow icon={ShieldCheck} tile="green" title="Every fact is checked" subtitle="Each number says if it is measured, an estimate, or not available." />
        <ListRow icon={Hand} tile="orange" title="You decide" subtitle="No email or message goes out unless you approve it." />
      </List>
    </div>
  );
}
