-- v6.3 Module 3 (Market & Competitor Intelligence) and Module 4 (Overview, weekly digest, monthly leadership report).
-- Owner brief 3 Dec 2026. Competitors are proposed by Studio and only watched after the owner confirms them.
-- A script (GitHub Action) snapshots confirmed competitor pages; the `intel` function stores only what changed, and
-- the weekly session reads only those changes. The weekly brief holds at most 5 items, each with a source URL,
-- published date and verified date. Digest numbers come from public.digest_numbers() (database queries only);
-- generated leads are never pipeline, and measured and estimated values are kept apart.

-- ---------------------------------------------------------------------------------------------------------------
-- Module 3
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.competitors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 1 and 200),
  website text check (website is null or website ~ '^https://'),
  why text not null check (length(why) between 1 and 600),
  evidence_url text check (evidence_url is null or evidence_url ~ '^https://'),
  status text not null default 'proposed' check (status in ('proposed', 'confirmed', 'rejected')),
  owner_note text check (owner_note is null or length(owner_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.competitor_pages (
  id uuid primary key default gen_random_uuid(),
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  url text not null unique check (url ~ '^https://'),
  label text not null default 'page' check (length(label) <= 60),
  last_hash text,
  last_text text check (last_text is null or length(last_text) <= 200000),
  last_checked timestamptz,
  last_changed timestamptz,
  last_error text
);

create table if not exists public.competitor_changes (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.competitor_pages(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  detected_at timestamptz not null default now(),
  added text not null default '' check (length(added) <= 20000),
  removed text not null default '' check (length(removed) <= 20000),
  lines_added int not null default 0,
  lines_removed int not null default 0,
  reviewed boolean not null default false,
  note text check (note is null or length(note) <= 1000)
);
create index if not exists competitor_changes_open_idx on public.competitor_changes (reviewed, detected_at desc);

create table if not exists public.market_items (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  kind text not null check (kind in ('market', 'competitor', 'regulation', 'customer', 'technology')),
  title text not null check (length(title) between 5 and 200),
  why_it_matters text not null check (length(why_it_matters) between 5 and 600),
  quote text check (quote is null or length(quote) <= 300),
  source_url text not null check (source_url ~ '^https://'),
  source_title text,
  published_date date,
  verified_on date not null,
  competitor_id uuid references public.competitors(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists market_items_week_idx on public.market_items (week_start desc);

create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  kind text not null check (kind in ('blog_topic', 'lead_search')),
  title text not null check (length(title) between 5 and 200),
  rationale text not null check (length(rationale) between 5 and 800),
  service text,
  audience text,
  market_item_ids uuid[] not null default '{}',
  status text not null default 'new' check (status in ('new', 'queued', 'used', 'dismissed')),
  owner_note text check (owner_note is null or length(owner_note) <= 500),
  used_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists opportunities_status_idx on public.opportunities (status, created_at desc);

create table if not exists public.competitor_reviews (
  id uuid primary key default gen_random_uuid(),
  month date not null unique check (extract(day from month) = 1),
  -- {competitors:[{competitor_id, name, strengths[], weaknesses[], gaps_for_dhiti[], sources[]}], summary}
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------------------------
-- Module 4
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.digests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('weekly', 'monthly')),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  numbers jsonb not null check (jsonb_typeof(numbers) = 'object'),   -- from digest_numbers(), never edited
  english text not null check (length(english) between 10 and 8000),
  marathi text not null check (length(marathi) between 10 and 2000),
  created_at timestamptz not null default now(),
  unique (kind, period_start)
);

-- ---------------------------------------------------------------------------------------------------------------
-- RLS: team reads everything; owner changes go through RPCs; writes from the session/Action go through `intel`.
-- ---------------------------------------------------------------------------------------------------------------
alter table public.competitors enable row level security;
alter table public.competitor_pages enable row level security;
alter table public.competitor_changes enable row level security;
alter table public.market_items enable row level security;
alter table public.opportunities enable row level security;
alter table public.competitor_reviews enable row level security;
alter table public.digests enable row level security;
revoke all on public.competitors, public.competitor_pages, public.competitor_changes, public.market_items,
  public.opportunities, public.competitor_reviews, public.digests from anon, authenticated;
grant select on public.competitors, public.competitor_changes, public.market_items, public.opportunities,
  public.competitor_reviews, public.digests to authenticated;
grant select (id, competitor_id, url, label, last_checked, last_changed, last_error) on public.competitor_pages to authenticated;
grant all on public.competitors, public.competitor_pages, public.competitor_changes, public.market_items,
  public.opportunities, public.competitor_reviews, public.digests to service_role;
do $$ declare t text; begin
  foreach t in array array['competitors','competitor_pages','competitor_changes','market_items','opportunities','competitor_reviews','digests'] loop
    execute format('drop policy if exists team_read on public.%I', t);
    execute format('create policy team_read on public.%I for select to authenticated using (public.is_team())', t);
  end loop;
end $$;

-- Owner confirms or rejects a proposed competitor (only confirmed ones are watched).
create or replace function public.competitor_set_status(p_id uuid, p_status text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_from text; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status not in ('confirmed', 'rejected', 'proposed') then raise exception 'status must be confirmed, rejected or proposed'; end if;
  if v_note is not null and length(v_note) > 500 then raise exception 'note too long (500 max)'; end if;
  select status into v_from from public.competitors where id = p_id for update;
  if v_from is null then raise exception 'competitor not found'; end if;
  if (select count(*) from public.competitors where status = 'confirmed' and id <> p_id) >= 8 and p_status = 'confirmed' then
    raise exception 'at most 8 competitors can be watched';
  end if;
  update public.competitors set status = p_status, owner_note = coalesce(v_note, owner_note), updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'from', v_from, 'to', p_status);
end $$;
revoke all on function public.competitor_set_status(uuid, text, text) from public, anon;
grant execute on function public.competitor_set_status(uuid, text, text) to authenticated, service_role;

-- One click on an opportunity: queue it (a blog topic goes to the next weekly planning; a lead search goes to the
-- lead researcher), dismiss it (reason required) or bring it back.
create or replace function public.opportunity_act(p_id uuid, p_action text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_from text; v_to text; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_note is not null and length(v_note) > 500 then raise exception 'note too long (500 max)'; end if;
  select status into v_from from public.opportunities where id = p_id for update;
  if v_from is null then raise exception 'opportunity not found'; end if;
  v_to := case p_action when 'queue' then 'queued' when 'dismiss' then 'dismissed' when 'reopen' then 'new' else null end;
  if v_to is null then raise exception 'action must be queue, dismiss or reopen'; end if;
  if v_from = 'used' then raise exception 'already used'; end if;
  if p_action = 'queue' and v_from <> 'new' then raise exception 'only a new opportunity can be queued'; end if;
  if p_action = 'dismiss' and v_note is null then raise exception 'a reason is required'; end if;
  if p_action = 'reopen' and v_from not in ('dismissed', 'queued') then raise exception 'nothing to reopen'; end if;
  update public.opportunities set status = v_to, owner_note = coalesce(v_note, owner_note), updated_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'from', v_from, 'to', v_to);
end $$;
revoke all on function public.opportunity_act(uuid, text, text) from public, anon;
grant execute on function public.opportunity_act(uuid, text, text) to authenticated, service_role;

-- Numbers for the weekly digest and the monthly leadership report. Database queries only. Every value is labelled
-- MEASURED (counted from our own tables) or UNAVAILABLE (source not connected / no data). Leads are counts of
-- companies, never pipeline or revenue; no money figure exists anywhere in this function.
create or replace function public.digest_numbers(p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s timestamptz := (p_start::timestamp at time zone 'Asia/Kolkata');
  e timestamptz := ((p_end + 1)::timestamp at time zone 'Asia/Kolkata');
  m jsonb := '{}'::jsonb;
  v_gsc numeric; v_ga4 numeric; v_runs int;
  measured jsonb;
begin
  -- (inside security definer current_user is always the owner, so check the caller the same way storage_usage() does)
  if not (
    coalesce(auth.jwt() ->> 'role', '') = 'service_role'
    or public.is_team()
    or (session_user <> 'authenticator' and nullif(current_setting('request.jwt.claims', true), '') is null)
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  measured := jsonb_build_object(
    'blogs_published', (select count(*) from content_items where type = 'blog' and published_at >= s and published_at < e),
    'blogs_approved', (select count(*) from content_items where type = 'blog' and approved_at >= s and approved_at < e),
    'blogs_waiting_review', (select count(*) from content_items where type = 'blog' and status = 'pending_review'),
    'leads_generated', (select count(*) from lead_activity where action = 'loaded' and created_at >= s and created_at < e),
    'leads_reviewed', (select count(*) from lead_activity where action = 'status' and to_status = 'reviewed' and created_at >= s and created_at < e),
    'leads_handed_to_sales', (select count(*) from lead_activity where action = 'status' and to_status = 'handed_to_sales' and created_at >= s and created_at < e),
    'leads_accepted_by_sales', (select count(*) from lead_activity where action = 'status' and to_status = 'accepted' and created_at >= s and created_at < e),
    'leads_meetings_booked', (select count(*) from lead_activity where action = 'status' and to_status = 'meeting_booked' and created_at >= s and created_at < e),
    'leads_rejected_by_sales', (select count(*) from lead_activity where action = 'status' and to_status = 'rejected' and created_at >= s and created_at < e),
    'leads_waiting_review', (select count(*) from companies where status = 'new'),
    'site_issues_open_high', (select count(*) from site_issues where status in ('open', 'fix_requested') and severity = 'high'),
    'site_issues_open', (select count(*) from site_issues where status in ('open', 'fix_requested')),
    'site_issues_fixed', (select count(*) from site_issues where resolved_at >= s and resolved_at < e),
    'market_items', (select count(*) from market_items where created_at >= s and created_at < e),
    'opportunities_new', (select count(*) from opportunities where created_at >= s and created_at < e),
    'opportunities_queued', (select count(*) from opportunities where status in ('queued', 'used') and updated_at >= s and updated_at < e),
    'competitor_changes', (select count(*) from competitor_changes where detected_at >= s and detected_at < e),
    'runs_total', (select count(*) from runs where started_at >= s and started_at < e),
    'runs_failed', (select count(*) from runs where status = 'failed' and started_at >= s and started_at < e),
    'site_checks', (select count(*) from site_runs where started_at >= s and started_at < e),
    'storage_pct', (select (public.storage_usage() ->> 'pct')::numeric)
  );
  select sum(value) into v_gsc from metrics_daily where source = 'gsc' and metric = 'clicks' and dimension = '' and day between p_start and p_end;
  select sum(value) into v_ga4 from metrics_daily where source = 'ga4' and metric = 'sessions' and dimension = '' and day between p_start and p_end;
  m := jsonb_build_object(
    'period', jsonb_build_object('start', p_start, 'end', p_end, 'timezone', 'Asia/Kolkata'),
    'measured', measured,
    'search_clicks', case when v_gsc is null then jsonb_build_object('label', 'UNAVAILABLE', 'reason', 'Search Console not connected or no data')
                          else jsonb_build_object('label', 'MEASURED', 'value', v_gsc) end,
    'website_sessions', case when v_ga4 is null then jsonb_build_object('label', 'UNAVAILABLE', 'reason', 'GA4 not connected or no data')
                             else jsonb_build_object('label', 'MEASURED', 'value', v_ga4) end,
    'estimates', '{}'::jsonb,
    'rules', jsonb_build_array('Generated leads are not pipeline.', 'No revenue or potential revenue is reported.',
                               'MEASURED = counted from our own records; UNAVAILABLE = not connected or no data.')
  );
  return m;
end $$;
revoke all on function public.digest_numbers(date, date) from public, anon;
grant execute on function public.digest_numbers(date, date) to authenticated, service_role;

-- One row per weekly brief, so "nothing material" (0 items) is told apart from "no brief yet".
create table if not exists public.market_briefs (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique,
  summary text not null check (length(summary) between 5 and 600),
  item_count int not null check (item_count between 0 and 5),
  nothing_material boolean not null,
  changes_read int not null default 0,
  created_at timestamptz not null default now(),
  check (nothing_material = (item_count = 0))
);
alter table public.market_briefs enable row level security;
revoke all on public.market_briefs from anon, authenticated;
grant select on public.market_briefs to authenticated;
grant all on public.market_briefs to service_role;
drop policy if exists team_read on public.market_briefs;
create policy team_read on public.market_briefs for select to authenticated using (public.is_team());
