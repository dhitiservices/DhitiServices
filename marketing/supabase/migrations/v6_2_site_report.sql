-- v6.2 Module 2: Website & SEO weekly report (owner brief 3 Dec 2026).
-- A read-only GitHub Action (.github/workflows/site-report.yml) collects Search Console, GA4 (service account,
-- read-only), PageSpeed Insights, crawl checks (sitemap, robots, links, metadata, canonical) and uptime, and sends
-- them to the `site` edge function, which writes these tables. Every value is MEASURED; a source that is not
-- connected is recorded as such in site_runs.sources and shown as UNAVAILABLE, never estimated.
-- Website fixes are never made here: the owner can ask for a fix, and the session opens a branch + PR for approval.

create table if not exists public.site_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean not null default false,
  trigger text not null default 'schedule' check (trigger in ('schedule', 'manual')),
  -- per source: {"status":"ok"|"not_connected"|"error","detail":"..."} for gsc, ga4, psi, crawl, uptime
  sources jsonb not null default '{}'::jsonb check (jsonb_typeof(sources) = 'object'),
  pages_checked int not null default 0 check (pages_checked >= 0),
  notes text
);
create index if not exists site_runs_started_idx on public.site_runs (started_at desc);

create table if not exists public.metrics_daily (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  source text not null check (source in ('gsc', 'ga4', 'psi', 'uptime', 'crawl')),
  metric text not null check (metric ~ '^[a-z0-9_]{1,60}$'),
  -- '' = site total; otherwise a page path, a query, or a strategy such as 'mobile:/'
  dimension text not null default '' check (length(dimension) <= 500),
  value numeric not null,
  kind text not null default 'measured' check (kind in ('measured', 'estimate')),
  run_id uuid references public.site_runs(id) on delete set null,
  collected_at timestamptz not null default now(),
  unique (day, source, metric, dimension)
);
create index if not exists metrics_daily_lookup_idx on public.metrics_daily (source, metric, day desc);

create table if not exists public.site_issues (
  id uuid primary key default gen_random_uuid(),
  check_key text not null check (check_key ~ '^[a-z0-9_]{2,60}$'),
  url text not null check (length(url) <= 1000),
  severity text not null check (severity in ('high', 'medium', 'low')),
  detail text not null default '' check (length(detail) <= 1000),
  status text not null default 'open' check (status in ('open', 'fixed', 'ignored', 'fix_requested')),
  owner_note text check (owner_note is null or length(owner_note) <= 500),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  resolved_at timestamptz,
  fix_pr_url text check (fix_pr_url is null or fix_pr_url ~ '^https://github\.com/'),
  unique (check_key, url)
);
create index if not exists site_issues_status_idx on public.site_issues (status, severity);

create table if not exists public.site_reports (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  run_id uuid references public.site_runs(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.site_runs enable row level security;
alter table public.metrics_daily enable row level security;
alter table public.site_issues enable row level security;
alter table public.site_reports enable row level security;
revoke all on public.site_runs, public.metrics_daily, public.site_issues, public.site_reports from anon, authenticated;
grant select on public.site_runs, public.metrics_daily, public.site_issues, public.site_reports to authenticated;
grant all on public.site_runs, public.metrics_daily, public.site_issues, public.site_reports to service_role;
drop policy if exists team_read on public.site_runs;
create policy team_read on public.site_runs for select to authenticated using (public.is_team());
drop policy if exists team_read on public.metrics_daily;
create policy team_read on public.metrics_daily for select to authenticated using (public.is_team());
drop policy if exists team_read on public.site_issues;
create policy team_read on public.site_issues for select to authenticated using (public.is_team());
drop policy if exists team_read on public.site_reports;
create policy team_read on public.site_reports for select to authenticated using (public.is_team());

-- Owner actions on an issue: ask for a fix (the daily session opens a branch + PR, never pushes to main),
-- ignore it (with a reason), or reopen it. Fixed is set only by the collector when the check passes again.
create or replace function public.site_issue_set(p_issue uuid, p_status text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_from text; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status not in ('fix_requested', 'ignored', 'open') then raise exception 'status must be fix_requested, ignored or open'; end if;
  if v_note is not null and length(v_note) > 500 then raise exception 'note too long (500 max)'; end if;
  select status into v_from from public.site_issues where id = p_issue for update;
  if v_from is null then raise exception 'issue not found'; end if;
  if v_from = 'fixed' then raise exception 'this issue is already fixed'; end if;
  if p_status = 'ignored' and v_note is null then raise exception 'a reason is required'; end if;
  update public.site_issues set status = p_status, owner_note = coalesce(v_note, owner_note) where id = p_issue;
  return jsonb_build_object('ok', true, 'from', v_from, 'to', p_status);
end $$;
revoke all on function public.site_issue_set(uuid, text, text) from public, anon;
grant execute on function public.site_issue_set(uuid, text, text) to authenticated, service_role;

-- Keep 400 days of daily metrics.
select cron.unschedule('site-metrics-retention') where exists (select 1 from cron.job where jobname = 'site-metrics-retention');
select cron.schedule('site-metrics-retention', '23 21 * * 0', $job$ delete from public.metrics_daily where day < current_date - 400; $job$);
