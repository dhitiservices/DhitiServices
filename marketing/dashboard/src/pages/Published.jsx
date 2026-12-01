import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Globe2, ArrowUpRight, HardDrive } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate, useLocation } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Segmented, Skeleton, EmptyState, Card, Chip } from "../components/ui.jsx";
import { ItemThumb } from "../components/ItemBits.jsx";
import { TYPE_META, itemTitle, blogUrl } from "../lib/model.js";
import { formatDate, hostOf } from "../lib/format.js";
import { list, listItem } from "../lib/motion.js";
import { safeHref } from "../lib/safe.js";
import { storageState } from "../lib/learning.js";
import { cx } from "../components/ui.jsx";

export default function Published() {
  const d = useData();
  const { search } = useLocation();
  const loading = d.status === "loading";
  const [tab, setTab] = useState("blog");
  const [withFiles, setWithFiles] = useState(search.get("files") === "1");
  const rows = useMemo(() => d.items
    .filter((i) => i.status === "published" && (tab === "blog" ? i.type === "blog" : i.type !== "blog") && (!withFiles || !i.media_removed_at))
    .sort((a, b) => (withFiles ? (a.published_at || "").localeCompare(b.published_at || "") : (b.published_at || "").localeCompare(a.published_at || ""))), [d.items, tab, withFiles]);
  const counts = { blog: d.items.filter((i) => i.status === "published" && i.type === "blog").length, social: d.items.filter((i) => i.status === "published" && i.type !== "blog").length };
  const s = storageState(d.storage, d.settings?.storage_sweep_live === true);

  return (
    <div className="mx-auto max-w-[1040px] px-4 pb-8 pt-2 md:px-6 md:pt-4 lg:px-10 lg:pt-10">
      <PageHeader title="Live" subtitle="Everything that is live on dhitiservices.com or posted on social media." />
      <Segmented className="mb-5 w-full [&>button]:flex-1 lg:w-auto" value={tab} onChange={setTab} layoutId="pub-tab" label="Show" options={[{ value: "blog", label: "Blogs", count: counts.blog }, { value: "social", label: "Social posts", count: counts.social }]} />
      {s && s.level !== "calm" && (
        <div className="mb-5 flex flex-col gap-3 rounded-2xl bg-warn-tint p-4 sm:flex-row sm:items-center" data-testid="storage-hint">
          <HardDrive className="hidden h-5 w-5 shrink-0 text-warn sm:block" />
          <p className="min-w-0 flex-1 text-callout text-ink">Storage is filling up. Save a copy and delete files from older posts.</p>
          <button type="button" onClick={() => setWithFiles((v) => !v)} aria-pressed={withFiles} className={cx("hit h-9 shrink-0 rounded-full px-4 text-footnote font-semibold", withFiles ? "bg-accent text-on-accent" : "bg-surface text-ink")}>
            Show posts with files
          </button>
        </div>
      )}
      {loading ? (
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[68px] rounded-2xl" />)}</div>
      ) : !rows.length ? (
        <Card><EmptyState icon={Globe2} title={tab === "blog" ? "No blogs live yet" : "Nothing posted yet"}>{tab === "blog" ? "Approved blogs go live by themselves at the time you picked." : "Tap I posted it in To post."}</EmptyState></Card>
      ) : (
        <motion.div key={tab} variants={list} initial="initial" animate="animate" className="card overflow-hidden">
          {rows.map((i, k) => {
            const topic = d.topicById.get(i.topic_id);
            const url = i.type === "blog" ? blogUrl(i) : i.published_url;
            return (
              <motion.div key={i.id} variants={listItem} className={cx("flex min-h-[68px] items-center gap-3 pl-4 transition-colors hover:bg-fill", k > 0 && "hairline-t")}>
                <button onClick={() => navigate(`/review/${i.id}?filter=all`)} className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left" data-testid="live-row">
                  <ItemThumb item={i} className={i.type === "blog" ? "h-10 w-14" : "h-11 w-11"} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-headline font-medium text-ink">{i.type === "blog" ? itemTitle(i, topic) : `${TYPE_META[i.type].label} · ${topic?.title || ""}`}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-footnote text-ink-mute">
                      Live since {formatDate(i.published_at, { day: "numeric", month: "short" })}
                      {i.media_removed_at && <Chip size="sm">Files deleted</Chip>}
                    </span>
                  </span>
                </button>
                {url ? (
                  <a href={safeHref(url)} target="_blank" rel="noopener noreferrer" aria-label={i.type === "blog" ? "See it live on dhitiservices.com" : `See it live on ${hostOf(url)}`} className="mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-fill-strong hover:text-ink">
                    <ArrowUpRight className="h-5 w-5" />
                  </a>
                ) : <span className="mr-4 text-footnote text-ink-mute">No link</span>}
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </div>
  );
}
