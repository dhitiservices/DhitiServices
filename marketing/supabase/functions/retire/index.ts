// retire (v6.0, 3 Dec 2026). Owner instruction: "only blogs for now; delete the video files".
// Removes every stored file of items whose type is in settings.data.formats_paused (video / graphic / carousel), that
// were never published, are rejected, and that no live LinkedIn post uses. Blogs and published items are never touched.
// Auth: a session engine token (x-engine-token, sha256 in public.engine_tokens). Dry run unless {"dry_run": false}.
// Each removal is logged in public.storage_purges (actor one_time, reason paused_format) and media_removed_at is set.
// The same logic lives in engine/index.ts (retire_paused_media) for the next engine deploy.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const BUCKET = "marketing";
const MB = (b: number) => Math.round((b / 1048576) * 100) / 100;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return json(405, { error: "POST only" });
    const token = (req.headers.get("x-engine-token") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) return json(401, { error: "missing or invalid engine token" });
    const { data: tok } = await db.from("engine_tokens").select("id, kind").eq("token_hash", await sha256Hex(token))
      .eq("revoked", false).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (!tok || tok.kind !== "session") return json(401, { error: "a valid session token is required" });
    const p = await req.json().catch(() => ({}));
    const dryRun = p?.dry_run !== false;

    const { data: st } = await db.from("settings").select("data").eq("id", 1).maybeSingle();
    const paused = Array.isArray(st?.data?.formats_paused) ? st!.data.formats_paused : [];
    const types = paused.filter((t: unknown) => ["video", "graphic", "carousel"].includes(String(t)));
    if (!types.length) return json(200, { dry_run: dryRun, note: "No format is paused", groups: [] });

    const { data: items, error: e1 } = await db.from("content_items").select("id, type, status, published_at").in("type", types);
    if (e1) throw e1;
    const { data: posts, error: e2 } = await db.from("social_posts").select("source_item_id, status");
    if (e2) throw e2;

    const groups = [];
    let wantFiles = 0, wantBytes = 0, doneFiles = 0, doneBytes = 0;
    for (const it of items ?? []) {
      const { data: rows, error } = await db.rpc("engine_storage_list", { p_prefix: `items/${it.id}/` });
      if (error) throw error;
      const files = (rows ?? []).map((r: { name: string; bytes: number }) => ({ name: r.name, bytes: Number(r.bytes) || 0 }));
      if (!files.length) continue;
      const bytes = files.reduce((a: number, f: { bytes: number }) => a + f.bytes, 0);
      let skipped: string | null = null;
      if (it.published_at || it.status === "published") skipped = "published";
      else if (it.status !== "rejected") skipped = "not rejected";
      else if ((posts ?? []).some((sp) => sp.source_item_id === it.id && !["cancelled", "failed"].includes(sp.status))) skipped = "a LinkedIn post still uses it";
      const g: Record<string, unknown> = { content_item_id: it.id, type: it.type, files: files.length, mb: MB(bytes), skipped };
      if (!skipped) {
        wantFiles += files.length; wantBytes += bytes;
        if (!dryRun) {
          const deleted: string[] = [];
          for (let i = 0; i < files.length; i += 100) {
            const { data, error: re } = await db.storage.from(BUCKET).remove(files.slice(i, i + 100).map((f: { name: string }) => f.name));
            if (re) { g.error = re.message; break; }
            deleted.push(...(data ?? []).map((o) => o.name));
          }
          const size = new Map(files.map((f: { name: string; bytes: number }) => [f.name, f.bytes]));
          const b = deleted.reduce((a, x) => a + (size.get(x) ?? 0), 0);
          if (deleted.length) {
            await db.from("storage_purges").insert({ actor: "one_time", content_item_id: it.id, reason: "paused_format", paths: deleted, bytes: b });
            await db.from("content_items").update({ media_removed_at: new Date().toISOString() }).eq("id", it.id);
          }
          doneFiles += deleted.length; doneBytes += b;
          g.removed_files = deleted.length;
        }
      }
      groups.push(g);
    }
    const { data: usage } = await db.rpc("storage_usage");
    return json(200, { dry_run: dryRun, types, would_remove: { files: wantFiles, mb: MB(wantBytes) },
      removed: dryRun ? null : { files: doneFiles, mb: MB(doneBytes) }, groups, storage_after: usage, kind: "measured" });
  } catch (e) {
    return json(500, { error: e instanceof Error ? e.message : String(e) });
  }
});
