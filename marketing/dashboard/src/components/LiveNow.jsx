// Website "Live now" (v6.12; UI-SPEC "V6.12 Website: Live now + where visitors come from").
//
// The card at the top of /website: people on the site in the last 30 minutes (GA4 realtime activeUsers), minute by
// minute, with their countries, the pages they are on and their devices, then today's totals and channels. Data:
// backend.siteLive() (the `site-live` Edge Function, which reads Google Analytics with the service account). It
// refreshes every 60 s while the tab is visible, pauses when hidden and refreshes on coming back.
// Every number is MEASURED by Google. When Google Analytics is not connected (or the function is not deployed) the
// card says so with the reason; nothing is ever estimated or filled in. In demo mode the numbers are made up and the
// card says "Sample numbers for the demo (made up)".
import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { RefreshCw, Radio, AlertTriangle, RotateCcw, KeyRound } from "lucide-react";
import { Button, IconButton, KindChip, Skeleton, cx } from "./ui.jsx";
import { IconTile } from "./List.jsx";
import { BarList } from "./BarList.jsx";
import { relative, formatDate, dateOnly } from "../lib/format.js";
import { readLive, flagOf, channelWords, DEVICES } from "../lib/site.js";

const REFRESH_MS = 60_000;
const STOP_CODES = ["UNAVAILABLE", "UNAUTHORIZED", "FORBIDDEN"];
const int = (v) => (v == null ? "–" : Math.round(v).toLocaleString("en-IN"));

/** Loads backend.siteLive() now, then every minute while the page is visible. */
export function useLive(backend) {
  const [state, setState] = useState({ phase: "loading", live: null, error: null, at: 0, busy: false, stale: false });
  const inflight = useRef(false);
  const alive = useRef(true);
  const last = useRef(0);
  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setState((s) => ({ ...s, busy: true }));
    try {
      if (!backend?.siteLive) throw Object.assign(new Error("Live analytics is not switched on yet on the server."), { code: "UNAVAILABLE" });
      const live = readLive(await backend.siteLive());
      last.current = Date.now();
      if (alive.current) setState({ phase: "ready", live, error: null, at: Date.now(), busy: false, stale: false });
    } catch (error) {
      last.current = Date.now();
      if (!alive.current) return;
      // A failed refresh keeps the numbers already on screen (marked as not refreshed); a first load shows the error.
      setState((s) => (s.live?.status === "ok" && error?.code !== "UNAVAILABLE"
        ? { ...s, busy: false, stale: true, error }
        : { phase: "failed", live: null, error, at: Date.now(), busy: false, stale: false }));
    } finally { inflight.current = false; }
  }, [backend]);

  // Keep refreshing while it can come right on its own (a network blip, a server error). Stop only when it cannot:
  // the function is not deployed, the sign-in has ended or this person is not on the team, or GA4 is not connected.
  const polling = state.phase === "loading" || state.live?.status === "ok" || state.live?.status === "error"
    || (state.phase === "failed" && !STOP_CODES.includes(state.error?.code));
  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; };
  }, [load]);
  useEffect(() => {
    if (!polling) return undefined;
    const visible = () => document.visibilityState === "visible";
    const timer = setInterval(() => { if (visible()) load(); }, REFRESH_MS);
    const onVis = () => { if (visible() && Date.now() - last.current >= REFRESH_MS) load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVis); };
  }, [polling, load]);
  return { ...state, load };
}

/** Re-renders every `ms` (for "Updated 2 minutes ago"). */
function useTick(ms) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
}

/** Counts up (or down) to `value` in 0.7 s; straight to it with reduced motion. Starts from 0 on the first show. */
function CountUp({ value, className }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce || from.current === value) { from.current = value; setShown(value); return undefined; }
    const a = from.current, b = value, t0 = performance.now();
    let raf = 0;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / 700);
      const e = 1 - (1 - k) ** 3;
      setShown(Math.round(a + (b - a) * e));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = b; };
  }, [value, reduce]);
  return <span className={className} aria-hidden>{shown.toLocaleString("en-IN")}</span>;
}

function LiveDot({ on = true }) {
  return (
    <span className="relative inline-flex h-2.5 w-2.5 shrink-0" aria-hidden>
      {on && <span className="live-ping absolute inset-0 rounded-full bg-switch-on" />}
      <span className={cx("relative inline-flex h-2.5 w-2.5 rounded-full", on ? "bg-switch-on" : "bg-ink-icon")} />
    </span>
  );
}

/* ------------------------------------------------------------------ the card */
export function LiveCard({ backend, onHelp }) {
  const live = useLive(backend);
  useTick(15_000);
  const data = live.live;

  if (live.phase === "loading") {
    return (
      <section className="mb-8" data-testid="website-live" data-status="loading" aria-busy aria-label="Live now">
        <div className="card p-4 sm:p-5">
          <div className="flex items-center justify-between"><Skeleton className="h-5 w-28" /><Skeleton className="h-5 w-24" /></div>
          <div className="mt-5 grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div><Skeleton className="h-16 w-24" /><Skeleton className="mt-2 h-4 w-40" /></div>
            <Skeleton className="h-[96px] rounded-control" />
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-control" />)}</div>
        </div>
      </section>
    );
  }

  // Not connected: the secrets are missing, or the function is not deployed yet.
  const unavailable = live.phase === "failed" && live.error?.code === "UNAVAILABLE";
  if (unavailable || data?.status === "not_connected") {
    return (
      <Compact
        status="not_connected"
        icon={Radio}
        tile="gray"
        title="Live visitors: not connected yet"
        text={unavailable ? live.error.message : data.detail || "Google Analytics is not connected for live numbers yet."}
        action={<Button size="sm" variant="secondary" icon={KeyRound} onClick={() => onHelp?.("ga4")} data-testid="live-help">How to connect</Button>}
      />
    );
  }
  if (live.phase === "failed" || data?.status === "error" || !data?.realtime) {
    // Status ok without realtime: only the live calls failed. Say why (the function's detail) and still show today.
    const partial = live.phase !== "failed" && data?.status === "ok";
    const text = live.phase === "failed"
      ? live.error?.message || "Couldn't load the live numbers."
      : data?.detail || "Google Analytics did not send live numbers.";
    return (
      <Compact
        status={partial ? "partial" : "error"}
        icon={AlertTriangle}
        tile="orange"
        title="Live visitors: couldn't load"
        text={text}
        action={<Button size="sm" variant="secondary" icon={RotateCcw} loading={live.busy} disabled={live.busy} onClick={live.load} data-testid="live-retry">Try again</Button>}
      >
        {partial && data.today && <TodayRow today={data.today} />}
      </Compact>
    );
  }

  const rt = data.realtime;
  const today = data.today;
  const updated = live.stale
    ? `Couldn't refresh. Numbers from ${relative(live.at)}`
    : `Updated ${relative(data.fetchedAt && Date.parse(data.fetchedAt) <= Date.now() ? data.fetchedAt : live.at)}`;
  return (
    <section className="mb-8" data-testid="website-live" data-status="ok" aria-labelledby="live-h">
      <div className="card overflow-hidden">
        <div className="p-4 sm:p-5">
          <div className="flex items-center gap-2.5">
            <LiveDot on={!live.stale} />
            <h2 id="live-h" className="text-headline font-semibold text-ink">Live now</h2>
            <span className="min-w-0 flex-1" />
            <span className={cx("min-w-0 truncate text-footnote", live.stale ? "text-warn" : "text-ink-mute")} data-testid="live-updated">{updated}</span>
            <IconButton icon={RefreshCw} label="Refresh the live numbers" size="sm" className={cx("hit -mr-1.5", live.busy && "[&>svg]:animate-spin")} onClick={live.load} disabled={live.busy} data-testid="live-refresh" />
          </div>

          <div className="mt-4 grid items-end gap-x-8 gap-y-5 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
            <div data-testid="live-active">
              <div className="flex items-baseline gap-2">
                <CountUp value={rt.active} className="num text-[64px] leading-[64px] tracking-[-0.03em] text-ink sm:text-[72px] sm:leading-[72px]" />
              </div>
              <p className="mt-1.5 text-callout text-ink-mute">
                <span className="sr-only">{int(rt.active)} </span>
                {rt.active === 1 ? "person" : "people"} on the site in the last 30 minutes
              </p>
            </div>
            <MinuteBars minutes={rt.minutes} />
          </div>
        </div>

        <div className="grid border-t border-[var(--hairline)] sm:grid-cols-3 sm:divide-x sm:divide-[var(--hairline)]">
          <Panel title="Where they are" testid="live-countries">
            {rt.countries.length ? (
              <BarList dense rows={rt.countries.map((c) => ({ key: c.country, label: c.country, lead: flagOf(c.country) || null, value: c.users }))} unit="people" label="Countries, people in the last 30 minutes" />
            ) : <Empty />}
          </Panel>
          <Panel title="Pages they are on" testid="live-pages">
            {rt.pages.length ? (
              <BarList dense rows={rt.pages.map((p) => ({ key: p.page, label: p.page, value: p.users }))} unit="people" label="Pages, people in the last 30 minutes" />
            ) : <Empty />}
          </Panel>
          <Panel title="Devices" testid="live-devices">
            {rt.devices.length ? <DeviceSplit devices={rt.devices} /> : <Empty />}
          </Panel>
        </div>

        {today && <TodayRow today={today} />}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 px-4">
        <KindChip kind="measured" />
        <p className="text-footnote text-ink-mute" data-testid="live-footnote">
          {data.detail ? `${data.detail.replace(/\.$/, "")}. ` : ""}It refreshes every minute while this page is open.
        </p>
      </div>
    </section>
  );
}

function Compact({ status, icon, tile, title, text, action, children }) {
  return (
    <section className="mb-8" data-testid="website-live" data-status={status} aria-label="Live now">
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3 p-4">
          <IconTile icon={icon} tile={tile} size={32} />
          <div className="min-w-0 flex-1 basis-[14rem]">
            <div className="text-body font-semibold text-ink">{title}</div>
            <p className="mt-0.5 text-footnote text-ink-mute" data-testid="live-detail">{text}</p>
          </div>
          <div className="shrink-0">{action}</div>
        </div>
        {children}
      </div>
      {children && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 px-4">
          <KindChip kind="measured" />
          <p className="text-footnote text-ink-mute">Today so far is from Google Analytics. It refreshes every minute while this page is open.</p>
        </div>
      )}
    </section>
  );
}

function Panel({ title, children, testid }) {
  return (
    <div className="min-w-0 border-t border-[var(--hairline)] px-2.5 pb-3 pt-3 first:border-t-0 sm:border-t-0 sm:px-3" data-testid={testid}>
      <h3 className="mb-1.5 px-1.5 text-footnote font-semibold text-ink-mute">{title}</h3>
      {children}
    </div>
  );
}
const Empty = () => <p className="px-1.5 py-2 text-footnote text-ink-mute">Nobody right now.</p>;

/* ------------------------------------------------------------------ 30 bars, one per minute */
function MinuteBars({ minutes }) {
  const [hover, setHover] = useState(null);
  const box = useRef(null);
  // A little room above the busiest minute, so the tallest bar does not touch the top.
  const max = Math.max(2, ...minutes.map((m) => m.users)) * 1.12;
  const h = minutes[hover];
  // On touch the finger lifting counts as leaving, so a tapped minute stays until a tap outside the bars.
  useEffect(() => {
    if (hover == null) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) setHover(null); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [hover]);
  return (
    <figure className="relative min-w-0" data-testid="live-minutes">
      <div ref={box} className="relative" onPointerLeave={(e) => { if (e.pointerType !== "touch") setHover(null); }}>
        <div className="flex h-[96px] items-end gap-[2px]" aria-hidden>
          {minutes.map((m, i) => {
            const f = m.users / max;
            return (
              <div
                key={i}
                className="relative flex h-full min-w-0 flex-1 items-end"
                onPointerEnter={() => setHover(i)}
                onPointerDown={() => setHover(i)}
              >
                {/* a faint base for every minute, so a minute with nobody still has its place */}
                <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-fill-strong" />
                <span className="relative h-full w-full overflow-hidden">
                  <span
                    className={cx("live-bar absolute inset-0 rounded-t-[4px]", m.ago === 0 ? "bg-chart-highlight" : "bg-chart-1/70", hover === i && m.ago !== 0 && "!bg-chart-1")}
                    style={{ transform: `translateY(${(1 - f) * 100}%)` }}
                  />
                </span>
              </div>
            );
          })}
        </div>
        {h && (
          <span
            className="tnum pointer-events-none absolute z-10 whitespace-nowrap rounded-tag bg-surface-raised px-2 py-1 text-footnote text-ink shadow-md"
            data-testid="live-minute-tip"
            style={{
              // just above the hovered bar
              left: `${((hover + 0.5) / minutes.length) * 100}%`,
              bottom: `calc(${((h.users / max) * 100).toFixed(2)}% + 6px)`,
              transform: `translateX(${hover > 20 ? "-100%" : hover < 9 ? "0" : "-50%"})`,
            }}
          >
            <span className="font-semibold">{h.users}</span> {h.users === 1 ? "person" : "people"}
            <span className="text-ink-mute">{h.ago === 0 ? " this minute" : `, ${h.ago} min ago`}</span>
          </span>
        )}
      </div>
      <figcaption className="mt-2 flex justify-between text-caption text-ink-mute" aria-hidden>
        <span>30 min ago</span>
        <span>now</span>
      </figcaption>
      {/* A table ignores sr-only's 1 px width, so the clipping box is a div around it (else it widens the page on a phone). */}
      <div className="sr-only">
        <table>
          <caption>People on the site, minute by minute, last 30 minutes</caption>
          <thead><tr><th scope="col">Minutes ago</th><th scope="col">People</th></tr></thead>
          <tbody>{minutes.map((m) => <tr key={m.ago}><td>{m.ago}</td><td>{m.users}</td></tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
}

/* ------------------------------------------------------------------ device split: a thin segmented bar */
const SERIES = ["--series-1", "--series-2", "--series-3"];
function DeviceSplit({ devices }) {
  const by = new Map(devices.map((d) => [String(d.device).toLowerCase(), d.users]));
  const known = DEVICES.map((d, i) => ({ ...d, users: by.get(d.key) || 0, color: `rgb(var(${SERIES[i]}))` }));
  const other = devices.filter((d) => !DEVICES.some((k) => k.key === String(d.device).toLowerCase())).reduce((t, d) => t + d.users, 0);
  const parts = other ? [...known, { key: "other", label: "Other", users: other, color: "rgb(var(--ink-icon))" }] : known;
  const total = parts.reduce((t, p) => t + p.users, 0) || 1;
  const pct = (n) => Math.round((n / total) * 100);
  return (
    <div className="px-1.5 pt-1" data-testid="device-split">
      <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.filter((p) => p.users).map((p) => `${p.label} ${pct(p.users)}%`).join(", ")}>
        {parts.filter((p) => p.users > 0).map((p) => (
          <span key={p.key} className="h-full rounded-full first:rounded-l-full last:rounded-r-full" style={{ flexGrow: p.users, flexBasis: 0, background: p.color }} title={`${p.label}: ${p.users}`} />
        ))}
      </div>
      <ul className="mt-3 space-y-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2 text-callout">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="flex-1 text-ink">{p.label}</span>
            <span className="tnum font-semibold text-ink">{p.users}</span>
            <span className="tnum w-10 text-right text-footnote text-ink-mute">{pct(p.users)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ today so far */
function TodayRow({ today }) {
  const stats = [
    ["Visits", today.sessions],
    ["Visitors", today.users],
    ["Engaged visits", today.engaged],
    ["Key events", today.keyEvents],
  ];
  const day = today.date ? formatDate(dateOnly(today.date), { weekday: "short", day: "numeric", month: "short" }) : "";
  const total = today.channels.reduce((t, c) => t + c.sessions, 0);
  return (
    <div className="border-t border-[var(--hairline)] p-4 sm:p-5" data-testid="live-today">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-headline font-semibold text-ink">Today so far</h3>
        {day && <span className="text-footnote text-ink-mute">{day}, from midnight</span>}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(([label, v]) => (
          <div key={label} className="rounded-control bg-fill px-3.5 py-3" data-testid="today-stat" data-kind={v == null ? "unavailable" : "measured"}>
            <dt className="text-footnote font-semibold text-ink-mute">{label}</dt>
            <dd className={cx("mt-0.5 text-title-2 font-bold", v == null ? "text-ink-mute" : "text-ink")}>{v == null ? "–" : <CountUp value={v} />}{v != null && <span className="sr-only">{int(v)}</span>}</dd>
          </div>
        ))}
      </dl>
      {today.channels.length > 0 && (
        <div className="mt-4" data-testid="live-channels">
          <h4 className="mb-1.5 text-footnote font-semibold text-ink-mute">How they found the site today</h4>
          <BarList dense share total={total} rows={today.channels.map((c) => ({ key: c.channel, label: c.channel, sub: channelWords(c.channel) || null, value: c.sessions }))} unit="visits" label="Channels, visits today" columns className="-mx-1" />
        </div>
      )}
    </div>
  );
}
