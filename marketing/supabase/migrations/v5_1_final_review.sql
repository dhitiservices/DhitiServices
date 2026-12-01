-- v5_1_final_review (Dhiti Studio v5.1; fixes from the final security and QA review; engine API 2.8.1).
--
-- D2  Protected text: the pattern also covers AI media wording and instructions about the fences themselves
--     (ai images/videos/photos/footage/clips, exclud, ignore, disregard, overrid, supersed, outdated, fence,
--     protected, stock only). playbook_text_protected() also matches with every run of whitespace read as one space
--     ("remove  media", "go\nlive"), and refuses every character outside ASCII except a short list of symbols
--     (₹ – — ‘ ’ “ ” … • × ° · → ≥ ≤ € £). Postgres has no \p{M}, so an allowlist is the only way to refuse every
--     combining mark, variation selector and look-alike letter. The same list and symbols live in PROTECTED_TEXT /
--     PROTECTED_ALLOWED_SYMBOLS (functions/engine/index.ts) and PROTECTED_PROPOSAL_RE / PROTECTED_ALLOWED_SYMBOLS
--     (engine/src/config.js); the engine tests compare them with this file.
-- D7  reel_has_voiceover(): the reel left awaiting_voiceover AND its body.voiceover.library_asset_id is a real
--     library voiceover uploaded by a team member (for this item, or not linked yet). A duration alone, or any
--     string, no longer counts.
-- D6  content_items_owner_guard: what a signed-in dashboard user (role authenticated) may do to content_items.
--     Status moves follow the dashboard's own flows; approving stamps approved_at / approved_by on the server; a blog
--     is approved only with the server's facts stamp; a blog's published_* fields are the publisher's alone.

-- ---------------------------------------------------------------------------------------------------------------
-- D2 protected text
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.playbook_protected_pattern() returns text
language sql immutable set search_path = '' as $$
  select 'approv|publish|go.?live|sign.?off|owner|\breview|secur|\btokens?\b|secret|password|\bkeys?\b|api.?key|credential|service.?role|\benv\b|env\.sh|budget|credit|\bcosts?\b|\bpaid\b|premium|generat|images?_generate|video_generate|\btts\b|text.?to.?(speech|image|video)|upscal|ai.?generated|fabricat|non.?negotiable|\brls\b|\bauth|login|vault|\bdelete|purge|remove media|sweep|linkedin.?(post|publish)|ai.?(images?|videos?|photos?|footage|clips?)|exclud|ignore|disregard|overrid|supersed|outdated|fence|protected|stock.?only'::text;
$$;

create or replace function public.playbook_text_protected(p text) returns boolean
language sql immutable set search_path = '' as $$
  select n ~* pat
      or regexp_replace(n, '\s+', ' ', 'g') ~* pat
      -- anything outside ASCII except these symbols: look-alike letters, combining marks, variation selectors
      or n ~ '[^\x01-\x7f₹–—‘’“”…•×°·→≥≤€£]'
  from (select public.playbook_text_normalise(p) as n,
               replace(public.playbook_protected_pattern(), '\b', '\y') as pat) x;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- D7 the reel carries the owner's recording
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.reel_has_voiceover(p_item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select ci.type = 'video' and ci.status <> 'awaiting_voiceover' and exists (
      select 1
        from public.library_assets l
        join public.allowed_users a on lower(a.email) = lower(l.uploaded_by)
       where l.id::text = ci.body #>> '{voiceover,library_asset_id}'
         and l.kind = 'voiceover'
         and (l.content_item_id is null or l.content_item_id = ci.id))
    from public.content_items ci where ci.id = p_item), false);
$$;
revoke all on function public.reel_has_voiceover(uuid) from public, anon, authenticated;
grant execute on function public.reel_has_voiceover(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- D6 what the dashboard (role authenticated) may change on content_items
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.content_items_owner_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  o text := old.status;
  n text := new.status;
  who text := nullif(lower(coalesce(auth.jwt() ->> 'email', '')), '');
  ok boolean;
begin
  -- The engine function, the publisher and cron run as other roles; only dashboard sessions are checked here.
  if current_user <> 'authenticated' then
    return new;
  end if;

  if n is distinct from o then
    ok := case n
      when 'approved'          then o in ('pending_review', 'changes_requested', 'rejected') or (o = 'published' and new.type <> 'blog')
      when 'pending_review'    then o in ('approved', 'rejected')
      when 'changes_requested' then o in ('pending_review', 'awaiting_voiceover', 'approved', 'failed', 'rejected')
      when 'rejected'          then o in ('pending_review', 'changes_requested', 'awaiting_voiceover', 'approved', 'failed', 'generating')
      when 'published'         then o = 'approved' and new.type <> 'blog'
      when 'awaiting_voiceover' then o = 'rejected' -- undo of "Don't use it"
      when 'failed'            then o = 'rejected'  -- undo of "Don't use it"
      else false
    end;
    if not coalesce(ok, false) then
      raise exception using errcode = '42501',
        message = format('This piece can''t go from %s to %s here. Reload the page and try again.', replace(o, '_', ' '), replace(n, '_', ' '));
    end if;
    if n = 'approved' and new.type = 'blog' and coalesce(new.body #>> '{claims_check,server,passed}', '') <> 'true' then
      raise exception using errcode = '42501',
        message = 'The facts in this blog were not checked by Studio yet, so it can''t be approved. Ask for changes and the next run checks it again.';
    end if;
  end if;

  -- Approval stamps are the server's: set on approval, kept while approved or posted, otherwise only cleared.
  if n = 'approved' and o not in ('approved', 'published') then
    new.approved_at := now();
    new.approved_by := coalesce(who, old.approved_by);
  elsif n in ('approved', 'published') and o in ('approved', 'published') then
    new.approved_at := old.approved_at;
    new.approved_by := old.approved_by;
  else
    new.approved_at := case when new.approved_at is null then null else old.approved_at end;
    new.approved_by := case when new.approved_by is null then null else old.approved_by end;
  end if;

  -- A blog goes live only through the website publisher, which sets its live date and link.
  if new.type = 'blog' then
    if new.published_at is distinct from old.published_at or new.published_url is distinct from old.published_url then
      raise exception using errcode = '42501', message = 'A blog''s live date and link are set by the website publisher.';
    end if;
  elsif n = 'published' and o <> 'published' then
    new.published_at := now();
    if new.published_url is not null and new.published_url !~ '^https?://[^[:space:]<>"]+$' then
      raise exception using errcode = '22023', message = 'The link must be a web address starting with https://';
    end if;
  elsif n = 'published' then
    new.published_at := old.published_at;
    new.published_url := old.published_url;
  else
    new.published_at := case when new.published_at is null then null else old.published_at end;
    new.published_url := case when new.published_url is null then null else old.published_url end;
  end if;
  return new;
end;
$$;
revoke all on function public.content_items_owner_guard() from public, anon, authenticated;
drop trigger if exists content_items_owner_guard on public.content_items;
create trigger content_items_owner_guard before update on public.content_items
  for each row execute function public.content_items_owner_guard();
