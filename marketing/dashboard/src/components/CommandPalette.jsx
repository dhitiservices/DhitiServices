import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Search, CornerDownLeft, Play, Sun, Moon, ArrowRight } from "lucide-react";
import { NAV, useTheme } from "./Shell.jsx";
import { navigate } from "../lib/router.jsx";
import { useData } from "../lib/store.jsx";
import { TYPE_META, ITEM_STATUS, itemTitle } from "../lib/model.js";
import { spring } from "../lib/motion.js";
import { cx, Kbd } from "./ui.jsx";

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
      { id: "act:run", group: "Actions", label: "Make this week's blogs now", icon: Play, run: () => data.actions.runWeekly(), s: score("make this week blogs now run weekly", q) },
      { id: "act:light", group: "Actions", label: "Use the light look", icon: Sun, run: () => setTheme("light"), s: score("light theme appearance", q) },
      { id: "act:dark", group: "Actions", label: "Use the dark look", icon: Moon, run: () => setTheme("dark"), s: score("dark theme appearance", q) },
    ];
    const items = data.items
      .filter((i) => i.status !== "rejected")
      .map((i) => {
        const topic = data.topicById.get(i.topic_id);
        const label = itemTitle(i, topic);
        return {
          id: `item:${i.id}`, group: "Blogs and posts", label, icon: TYPE_META[i.type]?.icon,
          hint: `${TYPE_META[i.type]?.label} · ${ITEM_STATUS[i.status]?.label || i.status}`,
          run: () => navigate(`/review/${i.id}`),
          s: q ? score(`${label} ${i.type} ${topic?.title || ""} ${i.status}`, q) : 0,
        };
      });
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
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}
            className="absolute inset-0 bg-[#120d0c]/30 dark:bg-black/55"
            onClick={onClose}
          />
          <motion.div
            initial={touch ? { y: "100%" } : { opacity: 0, scale: 0.97, y: -6 }}
            animate={touch ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={touch ? { y: "100%", transition: { duration: 0.24, ease: [0.4, 0, 1, 1] } } : { opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
            transition={spring}
            className={cx(
              "popover relative w-full overflow-hidden",
              touch ? "flex h-[92dvh] flex-col rounded-b-none rounded-t-[14px] pb-[var(--safe-bottom)]" : "max-w-[620px] !bg-surface-raised/95 backdrop-blur-2xl",
            )}
            role="dialog"
            aria-modal="true"
            aria-label="Command menu"
          >
            {touch && <div className="flex justify-center pb-1 pt-2.5" aria-hidden><div className="h-[5px] w-9 rounded-full bg-ink-icon/60" /></div>}
            <div className={cx("hairline-b flex items-center gap-3", touch ? "pl-4 pr-1" : "px-4")}>
              <Search className="h-[18px] w-[18px] text-ink-mute" strokeWidth={2} />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKey}
                placeholder="Search blogs, posts and pages"
                className="h-[54px] min-w-0 flex-1 bg-transparent text-headline tracking-[-0.01em] text-ink outline-none placeholder:text-ink-faint focus-visible:outline-none"
                aria-label="Search"
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls="cmdk-list"
                aria-autocomplete="list"
                aria-activedescendant={results[index] ? `cmdk-opt-${index}` : undefined}
              />
              {touch ? (
                <button type="button" onClick={onClose} className="h-11 shrink-0 rounded-xl px-3 text-callout font-semibold text-ink active:bg-fill">Cancel</button>
              ) : <Kbd>esc</Kbd>}
            </div>
            <div ref={listRef} id="cmdk-list" role="listbox" aria-label="Results" className={cx("overflow-y-auto overscroll-contain p-2", touch ? "min-h-0 flex-1" : "max-h-[min(420px,60vh)]")}>
              {results.length === 0 && <div className="px-3 py-10 text-center text-body text-ink-mute">No matches for “{q}”</div>}
              {results.map((r, i) => {
                const header = r.group !== lastGroup ? r.group : null;
                lastGroup = r.group;
                const Icon = r.icon || ArrowRight;
                const active = i === index;
                return (
                  <div key={r.id} role="presentation">
                    {header && <div role="presentation" className="px-3 pb-1 pt-2.5 text-footnote font-semibold text-ink-mute">{header}</div>}
                    <button
                      id={`cmdk-opt-${i}`}
                      role="option"
                      aria-selected={active}
                      tabIndex={-1}
                      data-index={i}
                      onMouseMove={() => !touch && setIndex(i)}
                      onClick={() => run(r)}
                      className={cx("relative flex w-full items-center gap-3 rounded-xl px-3 text-left transition-colors duration-100", touch ? "h-[52px]" : "h-11", active && !touch ? "bg-ink/[0.06]" : "bg-transparent", touch && "active:bg-fill")}
                    >
                      <span className={cx("relative flex h-7 w-7 items-center justify-center rounded-lg", active && !touch ? "bg-accent text-on-accent" : "bg-fill text-ink-soft")}>
                        <Icon className="h-[15px] w-[15px]" strokeWidth={2.1} />
                      </span>
                      <span className="relative flex-1 truncate text-body font-medium text-ink">{r.label}</span>
                      {r.hint && <span className="relative hidden text-footnote text-ink-mute sm:block">{r.hint}</span>}
                      {active && !touch && <CornerDownLeft className="relative h-4 w-4 text-ink-mute" />}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className={cx("hairline-t items-center gap-4 px-4 py-2.5 text-caption text-ink-mute", touch ? "hidden" : "hidden sm:flex")}>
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
