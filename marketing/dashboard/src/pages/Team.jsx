// AI Team (v6.6; UI-SPEC "V6.6 AI Team"). Every AI helper working for Dhiti, what it did and what is waiting for the
// owner, from the registry in lib/agents.js and the rows already in Supabase.
//
// /team: one row per helper: status chip, "Waiting for you: N" (links to Review, Leads, Website or Market), last run.
// /team/:key: what it does, when it runs, what it reads, facts (MEASURED / UNAVAILABLE), the last 10 things it did
// and what it costs (UNAVAILABLE unless a run recorded a cost). Read only: nothing is started or sent from here.
import { useMemo } from "react";
import { Bot, ChevronLeft, ChevronRight, RotateCcw, Clock, BookOpen, CalendarClock, AlertTriangle } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate, Link } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { List, ListRow } from "../components/List.jsx";
import { AgentAvatar } from "../components/Agent.jsx";
import { Button, Chip, EmptyState, Card, Skeleton, KindChip, cx } from "../components/ui.jsx";
import { relative, formatDateTime } from "../lib/format.js";
import { AGENTS, AGENT_BY_KEY, AGENT_STATUS, agentView, useTeam } from "../lib/agents.js";

function StateChip({ state, size = "sm" }) {
  const m = AGENT_STATUS[state] || AGENT_STATUS.working;
  return <Chip size={size} tone={m.tone}>{m.label}</Chip>;
}

function WaitingBadge({ w, className }) {
  if (!w?.count) return null;
  return (
    <Link
      to={w.to}
      className={cx("inline-flex min-h-[44px] items-center gap-1 rounded-full text-footnote font-semibold text-ink hover:underline lg:min-h-[32px]", className)}
      data-testid="agent-waiting"
      aria-label={`Waiting for you: ${w.count} ${w.label}. Open`}
    >
      <span className="tnum inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-badge px-1.5 text-caption font-bold text-white" aria-hidden>{w.count}</span>
      <span aria-hidden>Waiting for you</span>
      <ChevronRight className="h-4 w-4" aria-hidden />
    </Link>
  );
}

export default function Team({ id }) {
  const d = useData();
  const { team, failed, load } = useTeam(d.backend);
  const ctx = useMemo(() => ({ ...d, team, teamFailed: failed }), [d, team, failed]);
  if (id) return <AgentDetail key={id} agent={AGENT_BY_KEY[id]} ctx={ctx} onRetry={load} />;
  return <TeamList ctx={ctx} failed={failed} onRetry={load} />;
}

function TeamList({ ctx, failed, onRetry }) {
  const views = AGENTS.map((a) => ({ a, v: agentView(a, ctx) }));
  const waiting = views.reduce((t, x) => t + (x.v.waiting?.count || 0), 0);
  const attention = views.filter((x) => x.v.state === "attention");
  const loading = ctx.status === "loading";
  return (
    <div className="page" data-testid="team-page">
      <div>
        <PageHeader title="AI Team" subtitle="Every AI helper working for Dhiti, what it did and what is waiting for you." />

        {!loading && (
          <div className="card mb-8 grid grid-cols-3 px-2 py-3" data-testid="team-summary">
            {[
              [views.filter((x) => !["planned", "paused"].includes(x.v.state)).length, "Active"],
              [waiting, "Waiting for you"],
              [attention.length, "Need attention"],
            ].map(([n, label]) => (
              <div key={label} className="min-w-0 px-1 text-center">
                <div className={cx("tnum text-title-2 font-bold", label === "Need attention" && n ? "text-danger" : "text-ink")}>{n}</div>
                <div className="text-caption text-ink-mute">{label}</div>
              </div>
            ))}
          </div>
        )}
        {failed && (
          <div className="mb-6 flex items-center gap-3 rounded-control bg-warn-tint px-4 py-3 text-callout text-ink" role="status">
            <AlertTriangle className="h-5 w-5 shrink-0 text-warn" aria-hidden />
            <span className="flex-1">Couldn't load leads, website checks, market, reports and the clean-up log. Their numbers show as UNAVAILABLE.</span>
            <Button size="sm" variant="secondary" icon={RotateCcw} onClick={onRetry}>Try again</Button>
          </div>
        )}

        {loading ? (
          <div className="space-y-px overflow-hidden rounded-control">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[76px] rounded-none" />)}</div>
        ) : (
          <List footer="Helpers are listed in the order they were added. Open one to see what it did lately." data-testid="team-list">
            {views.map(({ a, v }) => (
              // A stretched link: the whole row opens the helper; the "Waiting for you" link sits above it.
              <div key={a.key} className="relative flex items-stretch transition-colors duration-100 hover:bg-fill active:bg-fill-strong" data-testid="agent-row" data-agent={a.key} data-state={v.state}>
                <span className="flex shrink-0 py-3 pl-4"><AgentAvatar agent={a} size={32} /></span>
                <span className="relative flex min-h-[64px] min-w-0 flex-1 items-center gap-3 py-3 pl-3 pr-4">
                  <span className="row-sep pointer-events-none absolute inset-x-0 top-0 hidden h-px bg-[var(--hairline)] [transform:scaleY(0.5)] [transform-origin:top]" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <Link to={`/team/${a.key}`} className="block text-body font-semibold text-ink after:absolute after:inset-0 after:content-[''] focus-visible:underline" data-testid="agent-link">
                      {a.name}{a.nick && <span className="font-normal text-ink-mute"> · {a.nick}</span>}<span className="sr-only">: {AGENT_STATUS[v.state].label}</span>
                    </Link>
                    <span className="mt-0.5 block text-footnote text-ink-mute">{a.does}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      {v.state === "waiting" && v.waiting?.count > 0 ? (
                        <>
                          <Chip size="sm" tone="brand" className="sm:hidden">Waiting for you: {v.waiting.count}</Chip>
                          <WaitingBadge w={v.waiting} className="relative z-[1] max-sm:hidden" />
                        </>
                      ) : <StateChip state={v.state} />}
                      <span className="text-footnote text-ink-mute" data-testid="agent-last">
                        {v.loading ? "Loading…" : ["paused", "setup", "attention", "planned"].includes(v.state) && v.note ? v.note : v.last ? `${v.last.label} ${relative(v.last.at)}` : v.note || a.schedule}
                      </span>
                      {v.state !== "waiting" && v.waiting?.count > 0 && (
                        <>
                          <span className="text-footnote font-semibold text-ink sm:hidden">· {v.waiting.count} waiting for you</span>
                          <WaitingBadge w={v.waiting} className="relative z-[1] max-sm:hidden" />
                        </>
                      )}
                    </span>
                  </span>
                  <ChevronRight className="-mr-1 h-[18px] w-[18px] shrink-0 text-ink-icon" strokeWidth={2.25} aria-hidden />
                </span>
              </div>
            ))}
          </List>
        )}

        {/* On a phone the "Waiting for you" links get their own rows (one tap each, never on top of a row). */}
        {!loading && waiting > 0 && (
          <List header="Waiting for you" className="mt-8 sm:hidden" data-testid="team-waiting">
            {views.filter((x) => x.v.waiting?.count > 0).map(({ a, v }) => (
              <ListRow key={a.key} icon={a.icon} tile={a.tile} title={`${v.waiting.count} ${v.waiting.label}`} subtitle={a.name} to={v.waiting.to} testid="agent-waiting-row" />
            ))}
          </List>
        )}
      </div>
    </div>
  );
}

function AgentDetail({ agent, ctx, onRetry }) {
  if (!agent) {
    return (
      <div className="page page-read" data-testid="team-page">
        <Back />
        <Card><EmptyState icon={Bot} title="This helper isn't here" action={<Button variant="secondary" onClick={() => navigate("/team")}>Back to AI Team</Button>}>It may have been renamed.</EmptyState></Card>
      </div>
    );
  }
  const v = agentView(agent, ctx);
  return (
    <div className="page page-read" data-testid="team-page" data-agent={agent.key}>
      <Back />
      <header className="mb-6 flex items-start gap-4">
        <AgentAvatar agent={agent} size={56} />
        <div className="min-w-0 flex-1">
          {agent.subtitle && <div className="text-footnote font-semibold text-ink-mute">{agent.subtitle}</div>}
          <h1 className="break-words font-display text-display-m text-ink" data-testid="agent-name">{agent.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2" data-testid="agent-state"><StateChip state={v.state} size="md" /></div>
        </div>
      </header>
      <p className="mb-6 text-body text-ink-soft">{agent.does}</p>
      {v.note && <p className={cx("mb-6 rounded-control px-4 py-3 text-callout", v.state === "attention" ? "bg-danger-tint text-ink" : "bg-fill text-ink")} data-testid="agent-note">{v.note}</p>}

      {v.waiting?.count > 0 && (
        <List>
          <ListRow icon={agent.icon} tile="red" title={<span className="font-semibold">Waiting for you: {v.waiting.count}</span>} subtitle={`${v.waiting.count} ${v.waiting.label}`} to={v.waiting.to} testid="agent-waiting-row" />
        </List>
      )}

      {v.loading ? <Skeleton className="mb-8 h-40 rounded-control" /> : v.facts.length > 0 && (
        <List header="Now" data-testid="agent-facts" footer={v.facts.some((f) => f.kind === "unavailable") ? <button type="button" onClick={onRetry} className="hit font-semibold text-ink underline underline-offset-2">Try loading again</button> : null}>
          {v.facts.map((f) => (
            <ListRow
              key={f.label}
              title={f.label}
              subtitle={f.sub}
              accessory={<span className="flex shrink-0 items-center gap-2">{f.value != null && <span className="tnum text-body text-ink-mute">{f.value}</span>}{f.kind && <KindChip kind={f.kind} />}</span>}
            />
          ))}
        </List>
      )}

      <List header="How it works">
        <ListRow icon={CalendarClock} tile="gray" title="When it runs" subtitle={agent.schedule} />
        {agent.reads.length > 0 && <ListRow icon={BookOpen} tile="gray" title="What it reads to show this page" subtitle={agent.reads.join(" · ")} />}
        {v.last && <ListRow icon={Clock} tile="gray" title={v.last.label} subtitle={formatDateTime(v.last.at)} detail={relative(v.last.at)} />}
      </List>

      {agent.status !== "planned" && (
        <List header="What it did lately" footer={v.activity.length ? "The last 10 things, newest first." : null} data-testid="agent-activity">
          {v.loading ? <div className="px-4 py-3"><Skeleton className="h-10" /></div>
            : v.activity.length ? v.activity.map((x, i) => (
              <ListRow
                key={i}
                leading={<span className={cx("mt-[9px] h-2.5 w-2.5 rounded-full", x.tone === "danger" ? "bg-danger" : x.tone === "ok" ? "bg-ok" : "bg-ink-icon")} aria-hidden />}
                title={x.title}
                subtitle={[x.sub, formatDateTime(x.at)].filter(Boolean).join(" · ")}
                to={x.to || undefined}
                testid="agent-activity-row"
              />
            )) : <ListRow title={<span className="text-ink-mute">Nothing yet.</span>} />}
        </List>
      )}

      <List header="What it costs" footer={v.cost.note} data-testid="agent-cost">
        {v.cost.rows.length ? v.cost.rows.map((r) => (
          <ListRow key={r.label} title={r.label} accessory={<span className="flex shrink-0 items-center gap-2"><span className="tnum text-body text-ink-mute">{r.value}</span><KindChip kind="measured" /></span>} />
        )) : <ListRow title="Cost" accessory={<span className="flex shrink-0 items-center gap-2"><span className="text-body text-ink-mute">–</span><KindChip kind="unavailable" /></span>} />}
      </List>
    </div>
  );
}

function Back() {
  return (
    <button type="button" onClick={() => navigate("/team")} className="-ml-2 mb-4 flex h-11 items-center gap-0.5 rounded-control pr-3 text-body font-medium text-ink-soft hover:text-ink active:opacity-60" data-testid="team-back">
      <ChevronLeft className="h-7 w-7" strokeWidth={2} aria-hidden /> AI Team
    </button>
  );
}

