import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m as motion } from "framer-motion";
import { Search, CornerDownLeft, Play, Sun, Moon, ArrowRight } from "lucide-react";
import { NAV, useTheme } from "./Shell.jsx";
import { navigate } from "../lib/router.jsx";
import { useData } from "../lib/store.jsx";
import { TYPE_META, ITEM_STATUS, itemTitle, pieceTitle } from "../lib/model.js";
import { softSpring, dur, easeDecel, easeAccel } from "../lib/motion.js";
import { cx, Kbd } from "./ui.jsx";
import { ARTICLES } from "../lib/articles.js";
import { Globe2 } from "lucide-react";
import { AgentAvatar } from "./Agent.jsx";
import { AGENT_BY_KEY } from "../lib/agents-registry.js";

// Desktop scrim blur (2.6 blur-scrim), inline so it costs no CSS and never runs on a phone.
const SCRIM_BLUR = { backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" };

const norm = (s) => String(s || "").toLowerCase();
function score(text, q) {
  if (!q) return 1;
  const t = norm(text);
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.every((w) => t.includes(w))) return 0;
  return t.startsWith(words[0]) ? 3 : t.includes(` ${words[0]}`) ? 2 : 1;
}

/** Phones and touch tablets get a large bottom sheet with the keyboard up and no key hints (UI-SPEC E.15). */
function useTouchLayout() {
  const q = "(max-width: 1023px), (pointer: coarse)";
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

export function CommandPalette({ open, onClose }) {
  const data = useData();
  const touch = useTouchLayout();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const [, setTheme] = useTheme();
  const listRef = useRef(null);

  // Focus returns to whatever opened the palette.
  useEffect(() => {
    if (!open) return;
    setQ(""); setIndex(0);
    const prev = document.activeElement;
    return () => { if (prev && prev !== document.body) prev.focus?.({ preventScroll: true }); };
  }, [open]);

  const results = useMemo(() => {
    const out = [];
    const pages = NAV.map((n) => ({ id: `nav:${n.to}`, group: "Go to", label: n.label, icon: n.icon, run: () => navigate(n.to), s: score(n.label, q) }));
    const acts = [
      { id: "act:run", group: "Actions", label: "Ask for this week's blogs", icon: Play, agent: "blog-writer", run: () => navigate("/content?stage=idea&ask=blogs"), s: score("make this week blogs now run weekly", q) },
      { id: "act:light", group: "Actions", label: "Use the light look", icon: Sun, run: () => setTheme("light"), s: score("light theme appearance", q) },
      { id: "act:dark", group: "Actions", label: "Use the dark look", icon: Moon, run: () => setTheme("dark"), s: score("dark theme appearance", q) },
    ];
    const items = data.items
      .filter((i) => i.status !== "rejected")
      .map((i) => {
        const topic = data.topicById.get(i.topic_id);
        // Rows say what the piece is ("Carousel · 6 pages", "Quote graphic"); the blog's title and the status go on
        // the line below, so five pieces of one blog can be told apart (critique 2 #6).
        const blog = i.type === "blog" ? i : data.itemById.get(i.parent_id);
        const blogName = itemTitle(blog, topic) || topic?.title || "";
        const status = ITEM_STATUS[i.status]?.label || i.status;
        const label = pieceTitle(i, topic, data.assets);
        return {
          id: `item:${i.id}`, group: "Blogs and posts", label, icon: TYPE_META[i.type]?.icon,
          sub: i.type === "blog" ? `Blog · ${status}` : `${blogName} · ${status}`,
          run: () => navigate(i.status === "published" ? `/published/${i.id}` : `/review/${i.id}?filter=all`),
          s: q ? score(`${label} ${blogName} ${i.type} ${topic?.title || ""} ${status}`, q) : 0,
        };
      });
    const made = new Set(data.items.filter((i) => i.type === "blog" && i.status !== "rejected").map((i) => i.body?.slug).filter(Boolean));
    if (q) items.push(...ARTICLES.filter((a) => !made.has(a.slug)).map((a) => ({ id: `live:${a.slug}`, group: "Blogs and posts", label: a.title, icon: Globe2, sub: "Blog · Live", run: () => navigate(`/content/${a.slug}`), s: score(`${a.title} ${a.map?.keyword || ""} ${a.category}`, q) })));
    for (const r of [...pages, ...acts]) if (r.s) out.push(r);
    out.push(...items.filter((r) => r.s).sort((a, b) => b.s - a.s).slice(0, 8));
    return out;
  }, [q, data, setTheme]);

  useEffect(() => { setIndex(0); }, [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const run = (r) => { onClose(); setTimeout(() => r.run(), 10); };

  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(results.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); results[index] && run(results[index]); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "Tab") e.preventDefault(); // modal: focus stays in the search field (options are aria-activedescendant)
  };

  let lastGroup = null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={cx("fixed inset-0 z-[75] flex justify-center", touch ? "items-end" : "items-start px-3 pt-[12vh] sm:px-6")}>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="absolute inset-0 bg-[var(--scrim)]"
            style={touch ? undefined : SCRIM_BLUR}
            onClick={onClose}
          />
          {/* 3.7 dialog: phone bottom sheet (softSpring in, 240 ms out); desktop fades and scales up from .96 in 240 ms. */}
          <motion.div
            initial={touch ? { y: "100%" } : { opacity: 0, scale: 0.96 }}
            animate={touch ? { y: 0, transition: softSpring } : { opacity: 1, scale: 1, transition: { duration: dur.standard, ease: easeDecel } }}
            exit={touch ? { y: "100%", transition: { duration: dur.standard, ease: easeAccel } } : { opacity: 0, scale: 0.98, transition: { duration: 0.12, ease: easeAccel } }}
            className={cx(
              "popover relative flex w-full flex-col overflow-hidden",
              touch ? "h-[92dvh] rounded-b-none rounded-t-sheet pb-[var(--safe-bottom)]" : "max-w-[600px]",
            )}
            role="dialog"
            aria-modal="true"
            aria-label="Command menu"
          >
            {touch && <div className="flex justify-center pb-1 pt-2.5" aria-hidden><div className="h-[5px] w-9 rounded-full bg-fill-strong" /></div>}
            <div className={cx("hairline-b flex shrink-0 items-center gap-3", touch ? "pl-4 pr-1" : "pl-5 pr-4")}>
              <Search className="h-5 w-5 shrink-0 text-ink-mute" strokeWidth={1.75} aria-hidden />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKey}
                placeholder="Search blogs, posts and pages"
                className="h-[52px] min-w-0 flex-1 bg-transparent text-title-3 text-ink outline-none placeholder:text-ink-mute focus-visible:outline-none lg:h-14"
                aria-label="Search"
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls="cmdk-list"
                aria-autocomplete="list"
                aria-activedescendant={results[index] ? `cmdk-opt-${index}` : undefined}
              />
              {touch ? (
                <button type="button" onClick={onClose} className="h-11 shrink-0 rounded-control px-3 text-callout font-semibold text-ink active:bg-fill">Cancel</button>
              ) : <Kbd>esc</Kbd>}
            </div>
            <div ref={listRef} id="cmdk-list" role="listbox" aria-label="Results" className={cx("overflow-y-auto overscroll-contain p-2", touch ? "min-h-0 flex-1" : "max-h-[min(420px,60vh)]")}>
              {results.length === 0 && <div className="px-3 py-12 text-center text-body text-ink-mute">No matches for “{q}”</div>}
              {results.map((r, i) => {
                const header = r.group !== lastGroup ? r.group : null;
                lastGroup = r.group;
                const Icon = r.icon || ArrowRight;
                const active = i === index;
                return (
                  <div key={r.id} role="presentation">
                    {header && <div role="presentation" className={cx("px-3 pb-1.5 text-footnote font-semibold text-ink-mute", i ? "pt-3" : "pt-1.5")}>{header}</div>}
                    <button
                      id={`cmdk-opt-${i}`}
                      role="option"
                      aria-selected={active}
                      tabIndex={-1}
                      data-index={i}
                      onMouseMove={() => !touch && setIndex(i)}
                      onClick={() => run(r)}
                      className={cx("relative flex w-full items-center gap-3 rounded-control px-3 text-left transition-colors duration-100", r.sub ? (touch ? "min-h-[60px] py-2" : "min-h-[52px] py-1.5") : touch ? "h-[52px]" : "h-11", active && !touch ? "bg-fill-strong" : "bg-transparent", touch && "active:bg-fill")}
                    >
                      {r.agent && AGENT_BY_KEY[r.agent] ? (
                        <AgentAvatar agent={AGENT_BY_KEY[r.agent]} size={28} />
                      ) : (
                        <span className={cx("relative flex h-7 w-7 shrink-0 items-center justify-center rounded-tag transition-colors duration-100", active && !touch ? "bg-surface text-ink shadow-xs" : "bg-fill text-ink-soft")} aria-hidden>
                          <Icon className="h-4 w-4" strokeWidth={1.75} />
                        </span>
                      )}
                      <span className="relative min-w-0 flex-1">
                        <span className="block truncate text-body font-medium text-ink">{r.label}</span>
                        {r.sub && <span className="block truncate text-footnote text-ink-mute">{r.sub}</span>}
                      </span>
                      {active && !touch && <CornerDownLeft className="relative h-4 w-4 text-ink-mute" />}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className={cx("hairline-t shrink-0 items-center gap-4 bg-surface-sunken/40 px-5 py-2.5 text-caption text-ink-mute", touch ? "hidden" : "hidden sm:flex")}>
              <span className="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
              <span className="flex items-center gap-1.5"><Kbd>↵</Kbd> open</span>
              <span className="ml-auto flex items-center gap-1.5">Review shortcuts: <Kbd>J</Kbd><Kbd>K</Kbd><Kbd>A</Kbd><Kbd>R</Kbd></span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
