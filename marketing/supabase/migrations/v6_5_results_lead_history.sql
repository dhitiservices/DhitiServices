-- v6.5 Results report fixes (review of v6.4, 4 Dec 2026). Additive: one new table, one trigger function, one trigger
-- that only copies rows, and results_month() replaced with the same signature, guard and grants.
--
-- 1. Past months must not change. lead_activity rows go when a lead is deleted (ON DELETE CASCADE from companies:
--    lead_delete() by hand, lead_retention_purge() after 12 months), so v6.4's counts for a past month could shrink
--    and "Lead finding started on" could move later. public.lead_history keeps a copy of every 'loaded' and 'status'
--    row, made by a trigger on insert, and is never deleted from. It holds no names, contacts or reasons: the
--    company id (which no longer leads anywhere once the company is deleted), the action, the statuses and the time.
--    The existing rows are copied in once (activity_id is the key, so running this again copies nothing twice).
-- 2. "Reviewed by you" counts first reviews only (new -> reviewed), not leads moved back to reviewed later.
-- "Still waiting for review" stays today's status of the companies found in the month (the dashboard says "now").
create table if not exists public.lead_history (
  activity_id uuid primary key,
  company_id uuid not null,
  action text not null check (action in ('loaded', 'status')),
  from_status text,
  to_status text,
  created_at timestamptz not null
);
create index if not exists lead_history_created_idx on public.lead_history (created_at);
alter table public.lead_history enable row level security;
revoke all on public.lead_history from public, anon, authenticated;
grant select on public.lead_history to authenticated, service_role;
drop policy if exists team_read on public.lead_history;
create policy team_read on public.lead_history for select to authenticated using (public.is_team());

create or replace function public.lead_history_copy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.lead_history (activity_id, company_id, action, from_status, to_status, created_at)
  values (new.id, new.company_id, new.action, new.from_status, new.to_status, new.created_at)
  on conflict (activity_id) do nothing;
  return null;
end $$;
revoke all on function public.lead_history_copy() from public, anon, authenticated;

drop trigger if exists lead_history_copy on public.lead_activity;
create trigger lead_history_copy after insert on public.lead_activity
  for each row when (new.action in ('loaded', 'status')) execute function public.lead_history_copy();

insert into public.lead_history (activity_id, company_id, action, from_status, to_status, created_at)
select id, company_id, action, from_status, to_status, created_at
  from public.lead_activity where action in ('loaded', 'status')
on conflict (activity_id) do nothing;

-- results_month(): as v6.4, with the leads counted from lead_history.
create or replace function public.results_month(p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_month date;
  v_m date;
  m_end date;
  s timestamptz;
  e timestamptz;
  i int;
  g record;
  a record;
  bc jsonb;
  blogs jsonb;
  v_content_from date;
  v_leads_from date;
  figs jsonb := '[]'::jsonb;
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_month is null then raise exception 'a month is required'; end if;
  v_month := date_trunc('month', p_month)::date;
  if v_month > date_trunc('month', v_today)::date then raise exception 'that month has not started yet'; end if;
  if v_month < date '2020-01-01' then raise exception 'month out of range'; end if;

  -- When each record starts (India time), so a month before it reads "not started", not "0".
  select (min(created_at) at time zone 'Asia/Kolkata')::date into v_content_from from public.content_items;
  select (min(created_at) at time zone 'Asia/Kolkata')::date into v_leads_from from public.lead_history;

  for i in 0..1 loop
    v_m := (v_month - make_interval(months => i))::date;
    m_end := ((v_m + interval '1 month')::date - 1);
    s := (v_m::timestamp at time zone 'Asia/Kolkata');
    e := ((m_end + 1)::timestamp at time zone 'Asia/Kolkata');

    -- Search Console: daily site totals only.
    select min(day) as first_day, max(day) as last_day, count(distinct day) as days,
           sum(value) filter (where metric = 'impressions') as impressions,
           sum(value) filter (where metric = 'clicks') as clicks
      into g
      from public.metrics_daily
     where source = 'gsc' and dimension = '' and metric in ('impressions', 'clicks') and day between v_m and m_end;

    -- GA4: daily totals only.
    select min(day) as first_day, max(day) as last_day, count(distinct day) as days,
           sum(value) filter (where metric = 'sessions') as sessions,
           sum(value) filter (where metric = 'total_users') as users,
           sum(value) filter (where metric = 'engaged_sessions') as engaged,
           sum(value) filter (where metric = 'key_events') as key_events
      into a
      from public.metrics_daily
     where source = 'ga4' and dimension = '' and metric in ('sessions', 'total_users', 'engaged_sessions', 'key_events')
       and day between v_m and m_end;

    -- Clicks on our own published blogs. Search Console page rows are 7-day windows (page_clicks_7d), so the latest
    -- window that ends inside the month is used as it is (never added up across days). Paths are compared without
    -- host, case or a trailing index.html.
    with pub as (
      select ci.id,
             regexp_replace(regexp_replace(lower(ci.published_url), '^https?://[^/]+', ''), 'index\.html$', '') as path
        from public.content_items ci
       where ci.type = 'blog' and ci.status = 'published' and ci.published_url is not null and ci.published_at < e
    ), pages as (
      select md.day, md.metric, md.value,
             regexp_replace(regexp_replace(lower(md.dimension), '^https?://[^/]+', ''), 'index\.html$', '') as path
        from public.metrics_daily md
       where md.source = 'gsc' and md.metric in ('page_clicks_7d', 'page_impressions_7d')
         and md.day = (select max(x.day) from public.metrics_daily x
                        where x.source = 'gsc' and x.metric = 'page_clicks_7d' and x.day between v_m and m_end)
    ), hit as (
      select p.day, p.metric, p.value, pub.id from pages p join pub on pub.path = p.path
    )
    select case when count(*) = 0 then null else jsonb_build_object(
             'source', 'gsc_pages', 'window_days', 7, 'window_end', max(day),
             'pages_matched', count(distinct id),
             'clicks', coalesce(sum(value) filter (where metric = 'page_clicks_7d'), 0),
             'impressions', coalesce(sum(value) filter (where metric = 'page_impressions_7d'), 0)) end
      into bc from hit;

    if bc is null then
      -- blog_metrics: the latest Search Console row of each published blog measured inside the month.
      with latest as (
        select distinct on (bm.content_item_id) bm.content_item_id, bm.clicks, bm.impressions, bm.window_days, bm.measured_at
          from public.blog_metrics bm
          join public.content_items ci on ci.id = bm.content_item_id and ci.type = 'blog'
         where bm.source = 'gsc' and bm.measured_at >= s and bm.measured_at < e
         order by bm.content_item_id, bm.measured_at desc
      )
      select case when count(*) = 0 then null else jsonb_build_object(
               'source', 'blog_metrics', 'window_days', max(window_days),
               'window_end', (max(measured_at) at time zone 'Asia/Kolkata')::date,
               'pages_matched', count(*), 'clicks', coalesce(sum(clicks), 0), 'impressions', coalesce(sum(impressions), 0)) end
        into bc from latest;
    end if;

    figs := figs || jsonb_build_array(jsonb_build_object(
      'month', v_m,
      'month_end', m_end,
      'content', jsonb_build_object(
        'tracking_from', v_content_from,
        'blogs_published', (select count(*) from public.content_items
                             where type = 'blog' and status = 'published' and published_at >= s and published_at < e)),
      'google', jsonb_build_object(
        'measured_from', g.first_day, 'measured_to', g.last_day, 'days_measured', g.days,
        'impressions', g.impressions, 'clicks', g.clicks, 'blog_clicks', bc),
      'visits', jsonb_build_object(
        'measured_from', a.first_day, 'measured_to', a.last_day, 'days_measured', a.days,
        'sessions', a.sessions, 'users', a.users, 'engaged_sessions', a.engaged, 'key_events', a.key_events),
      'leads', jsonb_build_object(
        'tracking_from', v_leads_from,
        'found', (select count(*) from public.lead_history where action = 'loaded' and created_at >= s and created_at < e),
        'reviewed', (select count(distinct company_id) from public.lead_history where action = 'status' and from_status = 'new' and to_status = 'reviewed' and created_at >= s and created_at < e),
        'handed_to_sales', (select count(distinct company_id) from public.lead_history where action = 'status' and to_status = 'handed_to_sales' and created_at >= s and created_at < e),
        'accepted', (select count(distinct company_id) from public.lead_history where action = 'status' and to_status = 'accepted' and created_at >= s and created_at < e),
        'meeting_booked', (select count(distinct company_id) from public.lead_history where action = 'status' and to_status = 'meeting_booked' and created_at >= s and created_at < e),
        'rejected', (select count(distinct company_id) from public.lead_history where action = 'status' and to_status = 'rejected' and created_at >= s and created_at < e),
        'dismissed', (select count(distinct company_id) from public.lead_history where action = 'status' and to_status = 'dismissed' and created_at >= s and created_at < e),
        'still_new', (select count(distinct c.id) from public.companies c
                       join public.lead_history h on h.company_id = c.id and h.action = 'loaded'
                      where c.status = 'new' and h.created_at >= s and h.created_at < e))
    ));
  end loop;

  -- The blogs that went live in the chosen month: title, live date (India time) and link.
  select coalesce(jsonb_agg(jsonb_build_object('title', title, 'live_on', (published_at at time zone 'Asia/Kolkata')::date,
                                               'url', published_url) order by published_at), '[]'::jsonb)
    into blogs
    from public.content_items
   where type = 'blog' and status = 'published'
     and published_at >= (v_month::timestamp at time zone 'Asia/Kolkata')
     and published_at < (((v_month + interval '1 month')::date)::timestamp at time zone 'Asia/Kolkata');

  return jsonb_build_object(
    'month', v_month,
    'today', v_today,
    'timezone', 'Asia/Kolkata',
    'current', figs -> 0,
    'previous', figs -> 1,
    'blogs', blogs,
    'rules', jsonb_build_array(
      'Counted from the database. Nothing is estimated or typed by hand.',
      'A figure with no data is empty (not measured), never 0.',
      'Key events are key actions on the website, not inquiries or deals. Found leads are not sales pipeline.')
  );
end $$;
revoke all on function public.results_month(date) from public, anon;
grant execute on function public.results_month(date) to authenticated;
