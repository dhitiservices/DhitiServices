import { useEffect, useState } from "react";
import { m as motion, AnimatePresence } from "framer-motion";
import { ChevronLeft, ChevronRight, FileDown, Download } from "lucide-react";
import { useData } from "../../lib/store.jsx";
import { assetsFor } from "../../lib/model.js";
import { downloadPath, downloadMany, downloadName } from "../../lib/media.js";
import { useHotkeys } from "../../lib/hotkeys.js";
import { spring } from "../../lib/motion.js";
import { SignedImage } from "../Media.jsx";
import { Glide } from "../Glide.jsx";
import { startDrag } from "../../lib/drag.js";
import { Button, CopyButton, Segmented, EmptyState, cx } from "../ui.jsx";
import { MetaSection, CaptionBox, Hashtags, useAutoPost, AutoPostNote } from "./Meta.jsx";
import { markPageSeen } from "../../lib/linkedin.js";

export function slidesOf(assets, item) {
  return assetsFor(assets, item.id).filter((a) => a.kind === "carousel_slide");
}

export function CarouselStage({ item }) {
  const { assets } = useData();
  const slides = slidesOf(assets, item);
  const [[rawIndex, dir], setIndex] = useState([0, 0]);
  useEffect(() => setIndex([0, 0]), [item.id]);
  // A revision can arrive with fewer slides while a later slide is open: clamp instead of reading past the end.
  const index = Math.max(0, Math.min(rawIndex, slides.length - 1));
  useEffect(() => { if (slides.length && rawIndex > slides.length - 1) setIndex([slides.length - 1, 0]); }, [slides.length, rawIndex]);
  const go = (n) => setIndex(([i]) => [Math.max(0, Math.min(slides.length - 1, i + n)), n]);
  useEffect(() => { if (slides.length) markPageSeen(item.id, index); }, [item.id, index, slides.length]);

  useHotkeys({ arrowright: () => go(1), arrowleft: () => go(-1) });

  if (!slides.length) return <EmptyState title="The slides aren't ready yet" />;

  return (
    <div className="mx-auto flex w-full max-w-[560px] flex-col items-center">
      <div className="relative w-full">
        <div className="relative aspect-[4/5] w-full overflow-hidden rounded-control bg-surface-sunken">
          <AnimatePresence initial={false} custom={dir}>
            <motion.div
              key={index}
              custom={dir}
              variants={{
                enter: (d) => ({ x: d > 0 ? "100%" : d < 0 ? "-100%" : 0, opacity: d ? 1 : 0 }),
                center: { x: 0, opacity: 1 },
                exit: (d) => ({ x: d > 0 ? "-30%" : "30%", opacity: 0 }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={spring}
              onPointerDown={(e) => startDrag(e, e.currentTarget.firstElementChild, {
                axis: "x",
                follow: (d) => d * 0.18,
                onEnd: ({ offset, velocity }) => {
                  if (offset < -60 || velocity < -400) go(1);
                  else if (offset > 60 || velocity > 400) go(-1);
                  return false;
                },
              })}
              className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing"
            >
              <div className="h-full w-full">
                <SignedImage path={slides[index]?.storage_path} className="h-full w-full" eager alt={`Slide ${index + 1}`} />
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
        <button onClick={() => go(-1)} disabled={index === 0} aria-label="Previous slide" className="absolute -left-5 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface-raised text-ink shadow-lift transition-opacity disabled:opacity-0 sm:flex">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button onClick={() => go(1)} disabled={index === slides.length - 1} aria-label="Next slide" className="absolute -right-5 top-1/2 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface-raised text-ink shadow-lift transition-opacity disabled:opacity-0 sm:flex">
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
      {/* One page counter (no dots as well: critique 2 #17). */}
      <div className="tnum mt-3 text-footnote text-ink-mute" aria-live="polite" data-testid="page-count">Page {index + 1} of {slides.length}</div>
      <div className="no-scrollbar mt-4 hidden max-w-full gap-2 overflow-x-auto px-1 py-1 lg:flex">
        {slides.map((s, i) => (
          <button key={s.id} onClick={() => setIndex([i, i > index ? 1 : -1])} className="relative shrink-0" aria-label={`Slide ${i + 1}`}>
            <SignedImage path={s.storage_path} className={cx("h-[60px] w-12 rounded-tag transition-opacity", i === index ? "opacity-100" : "opacity-55 hover:opacity-90")} />
            {i === index && <Glide id={`slide-ring-${item.id}`} className="absolute -inset-[3px] rounded-[11px] shadow-[0_0_0_2px_rgb(var(--ink))]" />}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CarouselMeta({ item, baseName }) {
  const { assets } = useData();
  const b = item.body || {};
  const auto = useAutoPost(item);
  const [pick, setTab] = useState("linkedin");
  const tab = auto ? "instagram" : pick;
  const pdf = assetsFor(assets, item.id).find((a) => a.kind === "carousel_pdf");
  const slides = slidesOf(assets, item);
  const caption = tab === "linkedin" ? b.caption_linkedin : b.caption_instagram;
  const tags = (b.hashtags || []).map((h) => `#${h.replace(/^#/, "")}`).join(" ");
  const full = [caption, tags].filter(Boolean).join("\n\n");
  return (
    <>
      {/* After the owner removed the media there is nothing to download. */}
      {!item.media_removed_at && (
        <MetaSection title="Files">
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="secondary" icon={FileDown} disabled={!pdf} onClick={() => downloadPath(pdf.storage_path, downloadName(baseName, pdf, "carousel"))}>Slides (PDF)</Button>
            <Button size="sm" variant="secondary" icon={Download} disabled={!slides.length} onClick={() => downloadMany(slides.map((s, i) => ({ path: s.storage_path, name: downloadName(baseName, s, `slide-${i + 1}`) })))}>
              {slides.length} pictures
            </Button>
          </div>
        </MetaSection>
      )}
      {auto && <AutoPostNote item={item} post={auto} />}
      <MetaSection title="Caption">
        {!auto && <Segmented size="sm" value={tab} onChange={setTab} className="mb-2.5 w-full [&>button]:flex-1 [&>button]:justify-center" label="Caption for" options={[{ value: "linkedin", label: "LinkedIn" }, { value: "instagram", label: "Instagram" }]} />}
        <CaptionBox text={caption} />
        <Hashtags tags={b.hashtags} />
        <CopyButton text={full} label="Copy caption" className="mt-3 w-full" />
      </MetaSection>
    </>
  );
}
