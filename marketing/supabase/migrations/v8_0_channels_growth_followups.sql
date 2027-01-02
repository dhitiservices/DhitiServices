-- v8.0 Studio v8 (owner brief 2 Jan 2027): channel posts made from one live article, growth tests, lead follow-ups.
-- Additive and idempotent: new tables and functions only; no existing table, row, job or policy is changed.
-- NOT applied by Studio: the owner applies it after v6_6_leads_per_blog.sql. Until then the dashboard says these parts
-- are not switched on. Rollback (drops only what this file made): see the last lines.
--
-- Nothing here sends anything. A channel post goes out only when a person posts it and pastes the link ("Mark as
-- posted"), or when a future publisher claims it with channel_post_claim(), which needs the owner's approval of the
-- exact text (content_sha256) and hands out one claim at a time.

create table if not exists public.channel_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (length(slug) <= 100 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  channel text not null check (channel in ('linkedin', 'newsletter', 'carousel', 'instagram')),
  status text not null default 'pending_review' check (status in ('pending_review', 'changes_requested', 'approved', 'posted', 'failed', 'cancelled')),
  body jsonb not null check (jsonb_typeof(body) = 'object' and length(body::text) <= 40000),
  content_sha256 text not null default '',
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'), -- the article version it was written from
  approved_sha256 text,
  approved_at timestamptz,
  scheduled_for date,
  posted_url text check (posted_url is null or (length(posted_url) <= 500 and posted_url ~ '^https://')),
  posted_at timestamptz,
  note text check (note is null or length(note) <= 1000),
  attempts int not null default 0 check (attempts between 0 and 3),
  claim_key uuid,
  claimed_at timestamptz,
  last_error text check (last_error is null or length(last_error) <= 500),
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'posted' or (posted_url is not null and approved_sha256 = content_sha256)),
  check (status <> 'approved' or approved_sha256 = content_sha256)
);
-- One active post per article and channel: a second pack can never lead to a second post.
create unique index if not exists channel_posts_one_active on public.channel_posts (slug, channel) where status <> 'cancelled';

create table if not exists public.channel_post_events (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.channel_posts(id) on delete cascade,
  action text not null,
  from_status text,
  to_status text,
  content_sha256 text,
  note text,
  user_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists channel_post_events_post_idx on public.channel_post_events (post_id, created_at desc);

create table if not exists public.growth_tests (
  key text primary key check (length(key) between 3 and 200),
  title text not null check (length(title) between 3 and 300),
  evidence text not null default '' check (length(evidence) <= 600),
  measure text not null default '' check (length(measure) <= 300),
  status text not null default 'planned' check (status in ('planned', 'running', 'worked', 'no_change', 'dropped')),
  result text check (result is null or length(result) <= 600),
  review_on date,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lead_followups (
  company_id uuid primary key references public.companies(id) on delete cascade, -- gone with the lead (12 months, or on request)
  owner text not null default '' check (length(owner) <= 60),
  next_step text not null default '' check (length(next_step) <= 300),
  due_on date,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
create index if not exists lead_followups_due_idx on public.lead_followups (due_on);

alter table public.channel_posts enable row level security;
alter table public.channel_post_events enable row level security;
alter table public.growth_tests enable row level security;
alter table public.lead_followups enable row level security;
revoke all on public.channel_posts, public.channel_post_events, public.growth_tests, public.lead_followups from anon, authenticated;
grant select on public.channel_posts, public.channel_post_events, public.growth_tests, public.lead_followups to authenticated;
grant all on public.channel_posts, public.channel_post_events, public.growth_tests, public.lead_followups to service_role;
drop policy if exists team_read on public.channel_posts;
create policy team_read on public.channel_posts for select to authenticated using (public.is_team());
drop policy if exists team_read on public.channel_post_events;
create policy team_read on public.channel_post_events for select to authenticated using (public.is_team());
drop policy if exists team_read on public.growth_tests;
create policy team_read on public.growth_tests for select to authenticated using (public.is_team());
drop policy if exists team_read on public.lead_followups;
create policy team_read on public.lead_followups for select to authenticated using (public.is_team());

-- The fingerprint always comes from the database, so an approval can only be for the text that is stored.
create or replace function public.channel_posts_stamp() returns trigger language plpgsql set search_path = public as $$
begin
  new.content_sha256 := encode(sha256(convert_to(new.body::text, 'UTF8')), 'hex');
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists channel_posts_stamp on public.channel_posts;
create trigger channel_posts_stamp before insert or update on public.channel_posts for each row execute function public.channel_posts_stamp();

-- Engine only: save the channels made from one article. Same text again is a no-op (safe to retry); an approved or
-- posted channel is never overwritten.
create or replace function public.channel_pack_save(p_slug text, p_source_sha text, p_posts jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; cur public.channel_posts; v_sha text; v_out jsonb := '[]'::jsonb; v_what text; v_id uuid;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_posts) <> 'object' or p_posts = '{}'::jsonb then raise exception 'no channels in the pack'; end if;
  for r in select key, value from jsonb_each(p_posts) loop
    v_sha := encode(sha256(convert_to(r.value::text, 'UTF8')), 'hex');
    select * into cur from public.channel_posts where slug = p_slug and channel = r.key and status <> 'cancelled' for update;
    if cur.id is null then
      insert into public.channel_posts (slug, channel, body, source_sha256) values (p_slug, r.key, r.value, p_source_sha) returning id into v_id;
      v_what := 'saved';
    elsif cur.content_sha256 = v_sha then
      -- Same words, checked again against a newer article: remember which version they now match.
      if cur.source_sha256 <> p_source_sha then update public.channel_posts set source_sha256 = p_source_sha where id = cur.id; end if;
      v_id := cur.id; v_what := 'unchanged';
    elsif cur.status in ('approved', 'posted') or cur.claim_key is not null then
      v_id := cur.id; v_what := 'kept_' || cur.status;
    else
      update public.channel_posts set body = r.value, source_sha256 = p_source_sha, status = 'pending_review', note = null, last_error = null, version = version + 1,
        attempts = 0, scheduled_for = null, approved_sha256 = null, approved_at = null where id = cur.id; -- new words start clean
      v_id := cur.id; v_what := 'updated';
    end if;
    if v_what in ('saved', 'updated') then
      insert into public.channel_post_events (post_id, action, from_status, to_status, content_sha256) values (v_id, v_what, cur.status, 'pending_review', v_sha);
    end if;
    v_out := v_out || jsonb_build_object('channel', r.key, 'id', v_id, 'result', v_what);
  end loop;
  return jsonb_build_object('ok', true, 'posts', v_out);
end $$;

-- The link a person pastes must be on the channel's own site, so a wrong tab can't be saved as the post.
create or replace function public.channel_link_check(p_channel text, p_url text) returns void language plpgsql immutable set search_path = public as $$
begin
  if p_url is null or p_url !~ '^https://[^/?#@[:space:]]+' then raise exception 'paste the full https link'; end if;
  if p_channel in ('linkedin', 'carousel') and p_url !~* '^https://([a-z0-9-]+\.)*(linkedin\.com|lnkd\.in)(/|$)' then raise exception 'this should be a linkedin.com link'; end if;
  if p_channel = 'instagram' and p_url !~* '^https://([a-z0-9-]+\.)*instagram\.com(/|$)' then raise exception 'this should be an instagram.com link'; end if;
end $$;

-- The owner's buttons. p_sha is the fingerprint of the text on screen: a yes for an older text is refused.
create or replace function public.channel_post_act(p_id uuid, p_action text, p_sha text default null, p_value text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cur public.channel_posts; v_to text; v_val text := nullif(btrim(coalesce(p_value, '')), '');
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into cur from public.channel_posts where id = p_id for update;
  if cur.id is null then raise exception 'post not found'; end if;
  if p_action = 'posted' and cur.status = 'posted' then
    if cur.posted_url = v_val then return to_jsonb(cur); end if; -- the same link again: already done
    raise exception 'this is already posted at another link';
  end if;
  if cur.claim_key is not null and cur.claimed_at > now() - interval '15 minutes' then raise exception 'this is being posted now, try again in a few minutes'; end if;
  -- A posting try whose answer was lost may have gone out. Until a person has looked at the channel, nothing may clear
  -- its key: that would let the same post go out twice.
  if cur.claim_key is not null and p_action not in ('posted', 'not_posted') then raise exception 'the last posting try gave no answer. Look at the channel first, then say if it went out'; end if;
  if p_action = 'approve' then
    if cur.status not in ('pending_review', 'changes_requested') then raise exception 'cannot approve a post that is %', cur.status; end if;
    if p_sha is distinct from cur.content_sha256 then raise exception 'the text changed since you opened it, read it again'; end if;
    v_to := 'approved';
    update public.channel_posts set status = v_to, approved_sha256 = content_sha256, approved_at = now(), note = null where id = p_id;
  elsif p_action = 'undo' then
    if cur.status not in ('approved', 'failed') then raise exception 'nothing to undo'; end if;
    v_to := 'pending_review';
    update public.channel_posts set status = v_to, approved_sha256 = null, approved_at = null, scheduled_for = null, attempts = 0, last_error = null, claim_key = null, claimed_at = null where id = p_id;
  elsif p_action = 'changes' then
    if cur.status not in ('pending_review', 'changes_requested') then raise exception 'undo the approval first'; end if;
    if v_val is null or length(v_val) > 1000 then raise exception 'say what to change (1000 characters max)'; end if;
    v_to := 'changes_requested';
    update public.channel_posts set status = v_to, note = v_val where id = p_id;
  elsif p_action = 'schedule' then
    if cur.status <> 'approved' then raise exception 'approve it first'; end if;
    if v_val::date < (now() at time zone 'Asia/Kolkata')::date then raise exception 'pick today or a later day'; end if;
    v_to := 'approved';
    update public.channel_posts set scheduled_for = v_val::date where id = p_id;
  elsif p_action = 'posted' then
    if cur.status not in ('approved', 'failed') then raise exception 'approve it first'; end if;
    if cur.approved_sha256 is distinct from cur.content_sha256 then raise exception 'approve it again, the text changed'; end if;
    perform public.channel_link_check(cur.channel, v_val);
    v_to := 'posted';
    update public.channel_posts set status = v_to, posted_url = v_val, posted_at = now(), last_error = null, claim_key = null, claimed_at = null where id = p_id;
  elsif p_action = 'not_posted' then
    if cur.claim_key is null then raise exception 'there is no open posting try'; end if;
    v_to := 'failed';
    update public.channel_posts set status = v_to, last_error = 'A person looked: it did not go out', claim_key = null, claimed_at = null where id = p_id;
  elsif p_action = 'fix_link' then
    if cur.status <> 'posted' then raise exception 'it is not posted yet'; end if;
    perform public.channel_link_check(cur.channel, v_val);
    v_to := 'posted';
    update public.channel_posts set posted_url = v_val where id = p_id;
  elsif p_action = 'cancel' then
    if cur.status = 'posted' then raise exception 'it is already posted'; end if;
    v_to := 'cancelled';
    update public.channel_posts set status = v_to, claim_key = null, claimed_at = null where id = p_id;
  else raise exception 'unknown action'; end if;
  insert into public.channel_post_events (post_id, action, from_status, to_status, content_sha256, note, user_id)
  values (p_id, p_action, cur.status, v_to, cur.content_sha256, case when p_action in ('changes', 'schedule', 'posted') then v_val when p_action = 'fix_link' then left('was ' || cur.posted_url, 1000) end, auth.uid());
  select * into cur from public.channel_posts where id = p_id;
  return to_jsonb(cur);
end $$;

-- For a future publisher (service role only; nothing calls these today). A claim needs the approved text, a date that
-- has come, and no other claim in the last 15 minutes; 3 tries at most, then the post waits for a person. A try whose
-- answer was lost keeps its claim_key, so the publisher can look the post up by that key instead of posting again.
create or replace function public.channel_post_claim(p_id uuid, p_sha text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur public.channel_posts; v_open boolean;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into cur from public.channel_posts where id = p_id for update;
  if cur.id is null then raise exception 'post not found'; end if;
  v_open := cur.claim_key is not null; -- an earlier try never reported back: the publisher must look it up before posting
  if cur.status = 'posted' then return jsonb_build_object('ok', false, 'reason', 'already_posted', 'url', cur.posted_url); end if;
  if cur.status not in ('approved', 'failed') or cur.approved_sha256 is distinct from cur.content_sha256 or p_sha is distinct from cur.approved_sha256 then
    return jsonb_build_object('ok', false, 'reason', 'not_approved');
  end if;
  if cur.scheduled_for is null or cur.scheduled_for > (now() at time zone 'Asia/Kolkata')::date then return jsonb_build_object('ok', false, 'reason', 'not_due'); end if;
  if cur.claim_key is not null and cur.claimed_at > now() - interval '15 minutes' then return jsonb_build_object('ok', false, 'reason', 'claimed'); end if;
  if cur.attempts >= 3 then return jsonb_build_object('ok', false, 'reason', 'no_tries_left'); end if;
  update public.channel_posts set attempts = attempts + 1, claimed_at = now(), claim_key = coalesce(claim_key, gen_random_uuid()) where id = p_id returning * into cur;
  insert into public.channel_post_events (post_id, action, from_status, to_status, content_sha256, note) values (p_id, 'claimed', cur.status, cur.status, cur.content_sha256, 'try ' || cur.attempts);
  return jsonb_build_object('ok', true, 'claim_key', cur.claim_key, 'attempt', cur.attempts, 'previous_outcome', case when v_open then 'unknown' else 'none' end, 'body', cur.body);
end $$;
create or replace function public.channel_post_result(p_id uuid, p_claim uuid, p_url text default null, p_error text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur public.channel_posts;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into cur from public.channel_posts where id = p_id for update;
  if cur.status = 'posted' and cur.posted_url = p_url then return jsonb_build_object('ok', true, 'status', 'posted'); end if;
  if cur.claim_key is null or cur.claim_key <> p_claim then raise exception 'this claim is not valid'; end if;
  if p_url is not null then
    update public.channel_posts set status = 'posted', posted_url = p_url, posted_at = now(), claim_key = null, claimed_at = null, last_error = null where id = p_id;
  else
    -- Known not posted: the next try gets a fresh key.
    update public.channel_posts set status = 'failed', last_error = left(coalesce(p_error, 'unknown error'), 500), claim_key = null, claimed_at = null where id = p_id;
  end if;
  insert into public.channel_post_events (post_id, action, from_status, to_status, content_sha256, note)
  values (p_id, 'result', cur.status, case when p_url is not null then 'posted' else 'failed' end, cur.content_sha256, left(coalesce(p_url, p_error), 500));
  return jsonb_build_object('ok', true, 'status', case when p_url is not null then 'posted' else 'failed' end);
end $$;

create or replace function public.growth_test_set(p_key text, p_title text, p_status text, p_evidence text default '', p_measure text default '', p_result text default null, p_review_on date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur public.growth_tests;
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status in ('worked', 'no_change') and nullif(btrim(coalesce(p_result, '')), '') is null then raise exception 'write what the numbers showed'; end if;
  insert into public.growth_tests as g (key, title, status, evidence, measure, result, review_on, updated_by)
  values (p_key, p_title, p_status, coalesce(p_evidence, ''), coalesce(p_measure, ''), p_result, p_review_on, auth.uid())
  on conflict (key) do update set status = excluded.status, 
    title = case when excluded.status in ('planned', 'running') then excluded.title else g.title end, -- closing keeps what it was started on
    evidence = case when excluded.status in ('planned', 'running') then excluded.evidence else g.evidence end,
    measure = case when excluded.status in ('planned', 'running') then excluded.measure else g.measure end,
    result = case when excluded.status in ('planned', 'running') then null else coalesce(excluded.result, g.result) end, review_on = coalesce(excluded.review_on, g.review_on), updated_by = excluded.updated_by, updated_at = now()
  returning * into cur;
  return to_jsonb(cur);
end $$;

create or replace function public.lead_followup_set(p_company uuid, p_owner text, p_next_step text, p_due date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur public.lead_followups; v_step text := btrim(coalesce(p_next_step, '')); v_owner text := btrim(coalesce(p_owner, ''));
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'lead not found'; end if;
  if v_step = '' and p_due is not null then raise exception 'write the next step'; end if;
  insert into public.lead_followups (company_id, owner, next_step, due_on, updated_by) values (p_company, v_owner, v_step, p_due, auth.uid())
  on conflict (company_id) do update set owner = excluded.owner, next_step = excluded.next_step, due_on = excluded.due_on, updated_by = excluded.updated_by, updated_at = now()
  returning * into cur;
  insert into public.lead_activity (company_id, actor, action, reason, user_id)
  values (p_company, 'owner', 'followup', case when v_step = '' then 'Follow-up cleared' else v_step || coalesce(' (by ' || p_due::text || ')', '') end, auth.uid());
  return to_jsonb(cur);
end $$;

revoke all on function public.channel_posts_stamp(), public.channel_link_check(text, text), public.channel_pack_save(text, text, jsonb), public.channel_post_act(uuid, text, text, text), public.channel_post_claim(uuid, text),
  public.channel_post_result(uuid, uuid, text, text), public.growth_test_set(text, text, text, text, text, text, date), public.lead_followup_set(uuid, text, text, date) from public, anon, authenticated;
grant execute on function public.channel_post_act(uuid, text, text, text), public.growth_test_set(text, text, text, text, text, text, date), public.lead_followup_set(uuid, text, text, date) to authenticated, service_role;
grant execute on function public.channel_pack_save(text, text, jsonb), public.channel_post_claim(uuid, text), public.channel_post_result(uuid, uuid, text, text) to service_role;

-- Rollback, if the owner wants these parts gone again (this also deletes what was saved in them):
--   drop function if exists public.channel_pack_save, public.channel_post_act, public.channel_post_claim, public.channel_post_result, public.channel_link_check, public.growth_test_set, public.lead_followup_set;
--   drop table if exists public.channel_post_events, public.channel_posts, public.growth_tests, public.lead_followups;
--   drop function if exists public.channel_posts_stamp;
