import { useEffect, useMemo, useState } from "react";
import { m as motion } from "framer-motion";
import { Globe2, ChevronRight, HardDrive, AlertTriangle } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate, useLocation } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Segmented, Skeleton, EmptyState, Card, Chip, cx } from "../components/ui.jsx";
import { ItemThumb } from "../components/ItemBits.jsx";
import { StatusDot } from "../components/Agent.jsx";
import { TYPE_META, itemTitle } from "../lib/model.js";
import { formatDate } from "../lib/format.js";
import { list, listItem } from "../lib/motion.js";
import { storageState, mb } from "../lib/learning.js";

/**
 * Measured size of each row's stored files (storage list, read only), loaded a few at a time. Missing or failed
 * sizes show nothing rather than a guess.
 */
function useSizes(rows, load) {
  const [sizes, setSizes] = useState({});
  const ids = rows.filter((i) => !i.media_removed_at).map((i) => i.id).join(",");
  useEffect(() => {
    let alive = true;
    const todo = rows.filter((i) => !i.media_removed_at && sizes[i.id] === undefined);
    (async () => {
      for (let k = 0; k < todo.length && alive; k += 4) {
        const part = todo.slice(k, k + 4);
        const got = await Promise.all(part.map((i) => load(i).then((r) => [i.id, r?.bytes ?? null]).catch(() => [i.id, null])));
        if (alive) setSizes((m) => ({ ...m, ...Object.fromEntries(got) }));
      }
    })();
    return () => { alive = false; };
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  return sizes;
}

export default function Published() {
  const d = useData();
  const { search } = useLocation();
  const loading = d.status === "loading";
  const [tab, setTab] = useState("blog");
  const [withFiles, setWithFiles] = useState(search.get("files") === "1");
  const all = useMemo(() => d.items.filter((i) => i.status === "published" && (tab === "blog" ? i.type === "blog" : i.type !== "blog")), [d.items, tab]);
  const sizes = useSizes(all, d.actions.itemBytes);
  // "Free up space": only posts that still hold files, biggest first (critique 2 #9).
  const rows = useMemo(() => (withFiles
    ? all.filter((i) => !i.media_removed_at && sizes[i.id] !== 0).sort((a, b) => (sizes[b.id] || 0) - (sizes[a.id] || 0) || (a.published_at || "").localeCompare(b.published_at || ""))
    : [...all].sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""))), [all, withFiles, sizes]);
  const counts = { blog: d.items.filter((i) => i.status === "published" && i.type === "blog").length, social: d.items.filter((i) => i.status === "published" && i.type !== "blog").length };
  const s = storageState(d.storage, d.settings?.storage_sweep_live === true);

  return (
    <div className="page">
      <PageHeader title="Live" subtitle="Everything that is live on dhitiservices.com or posted on social media." />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented className="w-full [&>button]:flex-1 sm:w-auto" value={tab} onChange={setTab} layoutId="pub-tab" label="Show" options={[{ value: "blog", label: "Blogs", count: counts.blog }, { value: "social", label: "Social posts", count: counts.social }]} />
        <button type="button" onClick={() => setWithFiles((v) => !v)} aria-pressed={withFiles} className={cx("hit relative inline-flex h-11 shrink-0 items-center gap-1.5 rounded-control px-4 text-callout font-semibold transition-colors lg:h-10", withFiles ? "bg-ink text-canvas" : "btn-secondary text-ink-soft")} data-testid="free-space-filter">
          <HardDrive className="h-4 w-4" aria-hidden /> Free up space
        </button>
      </div>
      {s && s.level !== "calm" && (
        <p className="mb-5 flex items-start gap-3 rounded-card bg-warn-tint px-4 py-3 text-callout text-ink" data-testid="storage-hint">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" strokeWidth={2} aria-hidden />
          <span>Storage is filling up. Open an older post with big files, save a copy, then delete its files.</span>
        </p>
      )}
      {withFiles && <p className="mb-3 text-footnote text-ink-mute">Posts that still keep files, biggest first. Sizes are measured from storage.</p>}
      {loading ? (
        <div className="card overflow-hidden">{[0, 1, 2, 3].map((i) => (
          <div key={i} className={cx("flex min-h-[80px] items-center gap-4 px-4 lg:px-5", i > 0 && "hairline-t")}>
            <Skeleton className="h-14 w-14 rounded-control" />
            <span className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3 rounded-tag" /><Skeleton className="h-3 w-1/4 rounded-tag" /></span>
          </div>
        ))}</div>
      ) : !rows.length ? (
        <Card><EmptyState icon={Globe2} title={withFiles ? "No files to delete" : tab === "blog" ? "No blogs live yet" : "Nothing posted yet"}>{withFiles ? "Every live post here has had its files deleted." : tab === "blog" ? "Approved blogs go live by themselves at the time you picked." : "Tap I posted it in To post."}</EmptyState></Card>
      ) : (
        <motion.ul key={`${tab}-${withFiles}`} variants={list} initial="initial" animate="animate" className="card overflow-hidden">
          {rows.map((i, k) => {
            const topic = d.topicById.get(i.topic_id);
            const size = sizes[i.id];
            return (
              <motion.li key={i.id} variants={listItem} className="relative">
                {k > 0 && <span className="pointer-events-none absolute left-[92px] right-0 top-0 hairline-t lg:left-[96px]" aria-hidden />}
                {/* The whole row opens the Live viewer (Back to Live); "See it live" is the viewer's main button. */}
                <button onClick={() => navigate(`/published/${i.id}`)} className="group flex min-h-[80px] w-full items-center gap-4 px-4 py-3 text-left transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill lg:px-5" data-testid="live-row">
                  <ItemThumb item={i} className="h-14 w-14" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-headline font-semibold text-ink">{i.type === "blog" ? itemTitle(i, topic) : `${TYPE_META[i.type].label} · ${topic?.title || ""}`}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-footnote text-ink-mute">
                      <span className="inline-flex items-center gap-2">
                        <StatusDot status="live" size={8} />
                        <span className="tnum">Live since {formatDate(i.published_at, { day: "numeric", month: "short" })}</span>
                      </span>
                      {i.media_removed_at && <Chip size="sm">Files cleaned up</Chip>}
                    </span>
                  </span>
                  {/* Sizes are housekeeping: shown only while choosing what to free up, never on the showcase list. */}
                  {withFiles && !i.media_removed_at && size != null && size > 0 && <span className="tnum shrink-0 text-footnote font-medium text-ink-mute" title="Measured from storage" data-testid="live-size">{mb(size)}</span>}
                  <ChevronRight className="h-5 w-5 shrink-0 text-ink-icon transition-transform duration-quick group-hover:translate-x-0.5" aria-hidden />
                </button>
              </motion.li>
            );
          })}
        </motion.ul>
      )}
    </div>
  );
}
