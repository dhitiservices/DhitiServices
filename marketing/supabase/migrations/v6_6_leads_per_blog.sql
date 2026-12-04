-- v6.4 Leads per blog (owner step 9, Dec 2026: "Measure leads per blog ... show visits, downloads, leads per blog
-- in the weekly digest"). Additive and idempotent: safe to run again. Nothing here is applied by Studio; the owner
-- applies it (Supabase SQL editor or apply_migration), after v6_3_market_and_digest.sql.
--
-- 1. public.lead_sources: one row per enquiry the website delivered, holding ONLY where the visit came from (the blog
--    slug and the utm_* tags, playbook/site-report.md "Leads per blog") and the day (IST). No name, email, phone,
--    company, message, IP address, user agent, timestamp or any identifier of the person. The enquiry itself still
--    goes by email (Web3Forms) and is never stored here.
--    The website (public/site.js) inserts with the publishable key: anon may INSERT these five columns and nothing
--    else; there is no SELECT, UPDATE or DELETE for anon or authenticated. Rows are read only through
--    blog_numbers() / digest_numbers() below, as counts.
-- 2. public.blog_numbers(start, end): per blog, visits (GA4 landing sessions), lead magnet downloads (GA4) and leads
--    (counted here). A value that is not available is null (shown as "—"), never estimated.
-- 3. public.digest_numbers(start, end): unchanged, plus a "blogs" key with blog_numbers(). The intel function stores
--    digest_numbers() with every digest, so no Edge Function change is needed.

create table if not exists public.lead_sources (
  id uuid primary key default gen_random_uuid(),
  created_day date not null default ((now() at time zone 'Asia/Kolkata')::date),
  form text not null check (form in ('business_inquiry', 'training_application'))
);
alter table public.lead_sources add column if not exists source_blog text;
alter table public.lead_sources add column if not exists utm_source text;
alter table public.lead_sources add column if not exists utm_medium text;
alter table public.lead_sources add column if not exists utm_campaign text;
alter table public.lead_sources drop constraint if exists lead_sources_source_blog_ok;
alter table public.lead_sources add constraint lead_sources_source_blog_ok
  check (source_blog is null or (length(source_blog) <= 100 and source_blog ~ '^[a-z0-9]+(-[a-z0-9]+)*$'));
alter table public.lead_sources drop constraint if exists lead_sources_utm_ok;
alter table public.lead_sources add constraint lead_sources_utm_ok check (
  (utm_source is null or utm_source ~ '^[a-z0-9][a-z0-9._-]{0,39}$')
  and (utm_medium is null or utm_medium ~ '^[a-z0-9][a-z0-9._-]{0,39}$')
  and (utm_campaign is null or utm_campaign ~ '^[a-z0-9][a-z0-9._-]{0,99}$')
);
create index if not exists lead_sources_day_idx on public.lead_sources (created_day, source_blog);

alter table public.lead_sources enable row level security;
revoke all on public.lead_sources from anon, authenticated;
-- Column grant: the website can set only these five; id and created_day always take their defaults.
grant insert (form, source_blog, utm_source, utm_medium, utm_campaign) on public.lead_sources to anon;
grant all on public.lead_sources to service_role;
drop policy if exists website_insert on public.lead_sources;
create policy website_insert on public.lead_sources for insert to anon
  with check (created_day = (now() at time zone 'Asia/Kolkata')::date);
-- No select policy and no select grant: nobody reads rows through the API; the team sees counts only.

-- Per-blog numbers for a period (IST days, end inclusive). Weekly periods only for visits and downloads: GA4's
-- per-page numbers are collected as 7-day totals (landing_sessions_7d, lead_magnet_downloads_7d) on the Monday
-- site report, stored on the window's last day, so they match a Monday-to-Sunday week exactly when that day is p_end.
-- For any other period, or before that collection, they are null. GA4 lists the top 25 landing pages only, so a blog
-- outside them has no visits figure (null, not 0). Leads count business enquiries whose first page or link of the
-- visit named the blog; null until the website has recorded its first enquiry source.
create or replace function public.blog_numbers(p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s timestamptz := ((p_end + 1)::timestamp at time zone 'Asia/Kolkata');
  v_week boolean := (p_end - p_start) = 6;
  v_visits boolean := false;
  v_downloads boolean := false;
  v_leads boolean;
  v_rows jsonb;
  v_other int;
begin
  if not (
    coalesce(auth.jwt() ->> 'role', '') = 'service_role'
    or public.is_team()
    or (session_user <> 'authenticator' and nullif(current_setting('request.jwt.claims', true), '') is null)
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'bad period'; end if;
  if v_week then
    v_visits := exists (select 1 from metrics_daily where source = 'ga4' and metric = 'landing_sessions_7d' and day = p_end);
    v_downloads := exists (select 1 from metrics_daily where source = 'ga4' and metric = 'lead_magnet_downloads_7d' and day = p_end);
  end if;
  v_leads := exists (select 1 from lead_sources where created_day <= p_end);

  with pub as (
    select distinct body ->> 'slug' as slug from content_items
    where type = 'blog' and published_at is not null and published_at < s and coalesce(body ->> 'slug', '') ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ), visits as (
    select substring(dimension from '^/blog/([a-z0-9]+(?:-[a-z0-9]+)*)/(?:index\.html)?$') as slug, sum(value) as v
    from metrics_daily
    where v_visits and source = 'ga4' and metric = 'landing_sessions_7d' and day = p_end
      and dimension ~ '^/blog/[a-z0-9]+(-[a-z0-9]+)*/(index\.html)?$'
    group by 1
  ), downloads as (
    select substring(dimension from '^/resources/([a-z0-9]+(?:-[a-z0-9]+)*)\.pdf$') as slug, sum(value) as v
    from metrics_daily
    where v_downloads and source = 'ga4' and metric = 'lead_magnet_downloads_7d' and day = p_end
      and dimension ~ '^/resources/[a-z0-9]+(-[a-z0-9]+)*\.pdf$'
    group by 1
  ), slugs as (
    select slug from pub union select slug from visits union select slug from downloads
  ), leads as (
    select source_blog as slug, count(*)::int as n from lead_sources
    where form = 'business_inquiry' and source_blog is not null and created_day between p_start and p_end
    group by 1
  ), joined as (
    select x.slug, v.v as visits, d.v as downloads, case when v_leads then coalesce(l.n, 0) end as leads,
      row_number() over (order by v.v desc nulls last, l.n desc nulls last, x.slug) as ord
    from slugs x left join visits v using (slug) left join downloads d using (slug) left join leads l using (slug)
    where x.slug is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object('slug', j.slug, 'visits', j.visits, 'downloads', j.downloads, 'leads', j.leads) order by j.ord), '[]'::jsonb)
  into v_rows from joined j where j.ord <= 50;

  -- Business enquiries in the period that no listed blog brought (no blog in the visit, or an unknown slug).
  if v_leads then
    select count(*)::int into v_other from lead_sources l
    where l.form = 'business_inquiry' and l.created_day between p_start and p_end
      and (l.source_blog is null or not exists (select 1 from jsonb_array_elements(v_rows) as r(value) where r.value ->> 'slug' = l.source_blog));
  end if;

  return jsonb_build_object(
    'label', 'MEASURED',
    'period', jsonb_build_object('start', p_start, 'end', p_end, 'timezone', 'Asia/Kolkata'),
    'visits_available', v_visits,
    'downloads_available', v_downloads,
    'leads_available', v_leads,
    'rows', v_rows,
    'leads_without_blog', v_other,
    'note', 'Visits: GA4 sessions that started on the post (7 days, weekly periods only, top 25 landing pages). '
            || 'Downloads: GA4 downloads of the post''s PDF (7 days). Leads: business enquiries whose visit came from the post. '
            || '— means not available yet; nothing is estimated.'
  );
end $$;
revoke all on function public.blog_numbers(date, date) from public, anon;
grant execute on function public.blog_numbers(date, date) to authenticated, service_role;

-- digest_numbers(): exactly as in v6_3_market_and_digest.sql, plus "blogs" (blog_numbers for the same period).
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
    'blogs', public.blog_numbers(p_start, p_end),
    'estimates', '{}'::jsonb,
    'rules', jsonb_build_array('Generated leads are not pipeline.', 'No revenue or potential revenue is reported.',
                               'MEASURED = counted from our own records; UNAVAILABLE = not connected or no data.')
  );
  return m;
end $$;
revoke all on function public.digest_numbers(date, date) from public, anon;
grant execute on function public.digest_numbers(date, date) to authenticated, service_role;
