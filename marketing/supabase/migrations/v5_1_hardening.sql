-- v5_1_hardening (Dhiti Studio v5.1; lead decisions D1, D2, D5, D6, D7, D8 from the independent review).
--
-- D2  Protected text: playbook_text_protected() normalises (NFKC, Unicode format characters removed, lowercase),
--     refuses any letter or combining mark outside ASCII, and matches the protected-subject list. The list is the
--     same text as PROTECTED_TEXT in functions/engine/index.ts and PROTECTED_PROPOSAL_RE in engine/src/config.js;
--     the database spells the JavaScript \b as \y (done below with replace(), so the stored text stays identical).
-- D1  Lessons: a new status 'candidate'. Whatever the engine (service role) writes is a candidate with confidence at
--     most 0.49; only the owner (dashboard) confirms a lesson (-> active, confidence raised to at least 0.5) or
--     dismisses it (-> retired). rule and evidence must pass the protected-text check (CHECK).
-- D6  Column grants: the dashboard may update only the content_items columns it writes for decisions (no body,
--     title, claims, stamps, media_removed_at, version, ids); settings only `data`, and a trigger keeps the
--     owner-only safety keys (stock_only, no_ai_generation) true.
-- D7  LinkedIn video before the voiceover: social_posts.needs_voiceover (kept current by triggers) and a trigger that
--     refuses approved / publishing while the reel has no owner voiceover, or while the post's media was removed.
-- D5  owner_media_busy(): why the owner may not remove an item's media right now (engine function owner_remove_media).
-- D8  blog_metrics.kind ('measured'), and the service-role-only reader of the Vault secret gsc_service_account.

-- ---------------------------------------------------------------------------------------------------------------
-- D2 protected text
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.playbook_protected_pattern() returns text
language sql immutable set search_path = '' as $$
  select 'approv|publish|go.?live|sign.?off|owner|\breview|secur|\btokens?\b|secret|password|\bkeys?\b|api.?key|credential|service.?role|\benv\b|env\.sh|budget|credit|\bcosts?\b|\bpaid\b|premium|generat|images?_generate|video_generate|\btts\b|text.?to.?(speech|image|video)|upscal|ai.?generated|fabricat|non.?negotiable|\brls\b|\bauth|login|vault|\bdelete|purge|remove media|sweep|linkedin.?(post|publish)'::text;
$$;

-- NFKC, then every Unicode format character (category Cf) removed, then lowercase.
create or replace function public.playbook_text_normalise(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(normalize(coalesce(p, ''), NFKC),
    '[­؀-؅؜۝܏࢐࢑࣢᠎​-‏‪-‮⁠-⁤⁦-⁯﻿￹-￻\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]',
    '', 'g'));
$$;

create or replace function public.playbook_text_protected(p text) returns boolean
language sql immutable set search_path = '' as $$
  select n ~* replace(public.playbook_protected_pattern(), '\b', '\y')
      -- letters (any script) or combining marks outside ASCII: look-alikes such as Cyrillic "а" are refused
      or regexp_replace(n, '[\x01-\x7f]', '', 'g') ~ '[[:alpha:]̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]'
  from (select public.playbook_text_normalise(p) as n) x;
$$;
revoke all on function public.playbook_protected_pattern() from public, anon;
revoke all on function public.playbook_text_normalise(text) from public, anon;
revoke all on function public.playbook_text_protected(text) from public, anon;
grant execute on function public.playbook_protected_pattern() to authenticated, service_role;
grant execute on function public.playbook_text_normalise(text) to authenticated, service_role;
grant execute on function public.playbook_text_protected(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- D1 lessons
-- ---------------------------------------------------------------------------------------------------------------
alter table public.lessons drop constraint if exists lessons_status_check;
alter table public.lessons add constraint lessons_status_check check (status in ('candidate', 'active', 'retired'));
alter table public.lessons alter column status set default 'candidate';
alter table public.lessons alter column confidence set default 0.3;
alter table public.lessons drop constraint if exists lessons_protected;
alter table public.lessons add constraint lessons_protected
  check (not public.playbook_text_protected(rule) and not public.playbook_text_protected(evidence));

create or replace function public.lessons_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if current_user = 'service_role' then
    -- The engine: everything it writes is a suggestion (candidate, below the house-rule level of 0.5).
    if tg_op = 'UPDATE' and old.status <> 'candidate' then
      raise exception 'only the owner changes a confirmed or dismissed lesson' using errcode = '42501';
    end if;
    if tg_op = 'INSERT' or new.status not in ('candidate', 'retired') then
      new.status := 'candidate';
    end if;
    new.confidence := least(new.confidence, 0.49);
    return new;
  end if;
  -- The team (dashboard): only the status, and only to confirm (active) or dismiss (retired).
  if tg_op <> 'UPDATE' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'only the status of a lesson can be changed here' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if new.status not in ('active', 'retired') then
      raise exception 'a lesson can only be confirmed or dismissed' using errcode = '42501';
    end if;
    if new.status = 'active' then
      -- Confirmed by the owner: from now on it is a house rule.
      new.confidence := greatest(old.confidence, 0.5);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.lessons_guard() from public, anon, authenticated;
drop trigger if exists lessons_guard on public.lessons;
create trigger lessons_guard before insert or update on public.lessons for each row execute function public.lessons_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- D6 column grants
-- ---------------------------------------------------------------------------------------------------------------
-- content_items: the dashboard writes status, feedback, scheduled_for, approved_at/approved_by and, for "Mark as
-- posted", published_at/published_url. Blog text edits go through the engine function (owner_save_blog).
revoke update on public.content_items from authenticated;
revoke update (id, topic_id, parent_id, type, title, status, body, feedback, version, scheduled_for, approved_at,
               approved_by, published_at, published_url, error, created_at, updated_at, media_removed_at)
  on public.content_items from authenticated;
grant update (status, feedback, scheduled_for, approved_at, approved_by, published_at, published_url)
  on public.content_items to authenticated;

-- social_posts: unchanged (caption, first_comment, format, scheduled_for, status; the guard trigger checks the rest).
-- lessons / playbook_proposals: status only (unchanged). settings: data only.
revoke update on public.settings from authenticated;
revoke update (id, data, updated_at) on public.settings from authenticated;
grant update (data) on public.settings to authenticated;

create or replace function public.settings_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if jsonb_typeof(new.data) is distinct from 'object' then
    raise exception 'settings must be an object' using errcode = '22023';
  end if;
  if new.data ? 'storage_sweep_live' and jsonb_typeof(new.data -> 'storage_sweep_live') <> 'boolean' then
    raise exception 'storage_sweep_live must be true or false' using errcode = '22023';
  end if;
  if current_user not in ('postgres', 'supabase_admin') then
    -- Owner-only safety rules stay on whatever the dashboard sends (the engine also ignores any other value).
    new.data := new.data || '{"stock_only": true, "no_ai_generation": true}'::jsonb;
  end if;
  if tg_op = 'UPDATE' and current_user not in ('postgres', 'supabase_admin', 'service_role') and new.id is distinct from old.id then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.settings_guard() from public, anon, authenticated;
drop trigger if exists settings_guard on public.settings;
create trigger settings_guard before insert or update on public.settings for each row execute function public.settings_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- D7 LinkedIn video posts wait for the owner's voiceover; D5 removed media is never posted
-- ---------------------------------------------------------------------------------------------------------------
alter table public.social_posts add column if not exists needs_voiceover boolean not null default false;
comment on column public.social_posts.needs_voiceover is
  'A video post whose reel has no owner voiceover yet (LINKEDIN.md 5.1). It cannot be approved until the voice is in.';

-- The reel carries the owner's voiceover: it left awaiting_voiceover and its body records the recording.
create or replace function public.reel_has_voiceover(p_item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select ci.type = 'video' and ci.status <> 'awaiting_voiceover'
       and (nullif(ci.body #>> '{voiceover,library_asset_id}', '') is not null
            or coalesce(nullif(ci.body #>> '{voiceover,duration}', ''), '0') !~ '^0*(\.0*)?$')
    from public.content_items ci where ci.id = p_item), false);
$$;
-- Only the (security definer) triggers and the service role need it (applied as v5_1_reel_voiceover_grant).
revoke all on function public.reel_has_voiceover(uuid) from public, anon, authenticated;
grant execute on function public.reel_has_voiceover(uuid) to service_role;

-- Runs after social_posts_guard (triggers fire in name order), so it sees the source item the guard picked.
create or replace function public.social_posts_media_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_reel uuid;
  v_src uuid;
begin
  if new.format = 'video' then
    v_reel := new.source_item_id;
    if v_reel is null then
      select ci.id into v_reel from public.content_items ci
       where ci.parent_id = new.blog_item_id and ci.type = 'video' order by ci.created_at desc, ci.id desc limit 1;
    end if;
    new.needs_voiceover := not public.reel_has_voiceover(v_reel);
  else
    new.needs_voiceover := false;
  end if;
  if new.status in ('approved', 'publishing') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    if new.needs_voiceover then
      raise exception 'Record your voice first: this video post needs the reel with your voiceover' using errcode = '23514';
    end if;
    v_src := new.source_item_id;
    if v_src is null then
      select ci.id into v_src from public.content_items ci
       where ci.parent_id = new.blog_item_id and ci.type = new.format order by ci.created_at desc, ci.id desc limit 1;
    end if;
    if exists (select 1 from public.content_items ci where ci.id = v_src and ci.media_removed_at is not null) then
      raise exception 'This post''s media was removed, so it cannot be posted' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.social_posts_media_gate() from public, anon, authenticated;
drop trigger if exists social_posts_zz_media_gate on public.social_posts;
create trigger social_posts_zz_media_gate before insert or update on public.social_posts
  for each row execute function public.social_posts_media_gate();

-- Keeps needs_voiceover current when a reel changes (voiceover added, re-rendered, new reel for the blog).
create or replace function public.social_posts_refresh_voiceover() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.type = 'video' and new.parent_id is not null then
    update public.social_posts p
       set needs_voiceover = not public.reel_has_voiceover(coalesce(p.source_item_id, new.id))
     where p.format = 'video' and p.blog_item_id = new.parent_id
       and (p.source_item_id = new.id or p.source_item_id is null)
       and p.needs_voiceover is distinct from (not public.reel_has_voiceover(coalesce(p.source_item_id, new.id)));
  end if;
  return null;
end $$;
revoke all on function public.social_posts_refresh_voiceover() from public, anon, authenticated;
drop trigger if exists content_items_social_voiceover on public.content_items;
create trigger content_items_social_voiceover after insert or update of status, body on public.content_items
  for each row execute function public.social_posts_refresh_voiceover();

-- Existing rows (only video posts can need a voiceover).
update public.social_posts p
   set needs_voiceover = true
 where p.format = 'video' and not p.needs_voiceover
   and not public.reel_has_voiceover(coalesce(p.source_item_id, (
     select ci.id from public.content_items ci where ci.parent_id = p.blog_item_id and ci.type = 'video'
      order by ci.created_at desc, ci.id desc limit 1)));

-- D5: why the owner may not remove an item's media now (null when allowed). Used by owner_remove_media.
-- Final LinkedIn post states: published, failed, cancelled (the enum has no rejected); anything else uses the item.
create or replace function public.owner_media_busy(p_item uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when ci.id is null then 'We could not find this post.'
    when ci.status not in ('approved', 'published') then 'You can remove media only after a post is approved or live.'
    when ci.type = 'blog' and ci.status <> 'published' then 'This blog is not live yet. Its cover is needed to post it.'
    when exists (
      select 1 from public.social_posts p
       where p.status not in ('published', 'failed', 'cancelled')
         and (p.source_item_id = ci.id or p.blog_item_id = ci.id
              or (p.source_item_id is null and p.format = ci.type and p.blog_item_id = ci.parent_id)))
      then 'A LinkedIn post still uses this. Post it or cancel it first.'
    else null end
  from (select p_item as id) want
  left join public.content_items ci on ci.id = want.id;
$$;
revoke all on function public.owner_media_busy(uuid) from public, anon, authenticated;
grant execute on function public.owner_media_busy(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- D8 Search Console metrics (dormant until the owner adds the Vault secret gsc_service_account)
-- ---------------------------------------------------------------------------------------------------------------
alter table public.blog_metrics add column if not exists kind text not null default 'measured';
alter table public.blog_metrics drop constraint if exists blog_metrics_kind_check;
alter table public.blog_metrics add constraint blog_metrics_kind_check check (kind in ('measured', 'estimate'));

create or replace function public.metrics_gsc_secret() returns text
language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'gsc_service_account' limit 1;
$$;
revoke all on function public.metrics_gsc_secret() from public, anon, authenticated;
grant execute on function public.metrics_gsc_secret() to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- D6 (same review for topics): the dashboard only skips / restores a topic (status).
-- Applied as its own migration: v5_1_topics_grant. (Live migrations of this file: v5_1_hardening, v5_1_topics_grant,
-- v5_1_reel_voiceover_grant.)
-- ---------------------------------------------------------------------------------------------------------------
revoke update on public.topics from authenticated;
revoke update (id, brief_id, week_start, title, angle, primary_keyword, secondary_keywords, audience, category,
               rationale, priority, planned_publish_date, status, error, created_at) on public.topics from authenticated;
grant update (status) on public.topics to authenticated;
