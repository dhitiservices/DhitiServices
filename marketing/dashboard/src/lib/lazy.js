// Lazy pages that can recover (critique v7 perf #1, #2). React.lazy keeps a rejected import for good, so after a chunk
// fails (a dropped connection, or an old tab whose files were replaced by a new deploy) "Try again" could never work.
// retryable() builds a fresh lazy component after a failure, but only when the error boundary is reset (never in the
// middle of React's own retry, which would loop while the network is down).
import { createElement, lazy } from "react";

const failed = new Set();
let userLoadAt = 0;

/** Clears every page whose chunk failed, so the next render imports it again. Called when an error boundary resets. */
export function retryFailedPages() {
  failed.forEach((reset) => reset());
  failed.clear();
}

/** loader: () => import("./X.jsx"), resolving to a module with a default export. */
export function retryable(loader) {
  let L = null;
  const make = () => (L = lazy(() => {
    userLoadAt = Date.now();
    return loader().catch((e) => { failed.add(() => { L = null; }); throw e; });
  }));
  return function RetryablePage(props) {
    return createElement(L || make(), props);
  };
}

/** True for the errors browsers give when a script chunk could not be fetched or is not JavaScript any more. */
export const isChunkError = (e) => /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(String(e?.message || e));

/**
 * A chunk the user asked for (a page opened, search opened) failed while online: reload once, which fetches the new
 * build after a deploy. Idle prefetches are ignored (no reload under someone's hands), and a second failure within a
 * minute is left to the error boundary, which says what happened and offers Reload.
 */
export function reloadOnStaleChunks() {
  window.addEventListener("vite:preloadError", () => {
    if (Date.now() - userLoadAt > 8000 || navigator.onLine === false) return;
    try {
      const last = Number(sessionStorage.getItem("dhiti.chunkReload") || 0);
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem("dhiti.chunkReload", String(Date.now()));
    } catch { return; }
    window.location.reload();
  });
}
