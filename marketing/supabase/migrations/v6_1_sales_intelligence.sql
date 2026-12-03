-- v6.1 Module 1: Sales Intelligence (owner brief 3 Dec 2026).
-- Lead, contact and evidence data live ONLY here (RLS, team-only). Nothing of it goes in git, logs or commits.
-- Contacts are business contacts from public or licensed sources, with the source recorded. There is deliberately
-- no email or phone column: no guessed emails can be stored. Non-converted leads are deleted after 12 months
-- (pg_cron), and the owner can delete a company or a contact on request (DPDP Act / GDPR).
-- The score (0-100) is computed by marketing/engine/src/leads/score.js, never by AI; score_breakdown keeps the parts.

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,80}$'),
  name text not null check (length(name) between 1 and 200),
  website text check (website is null or website ~ '^https://'),
  domain text,
  website_status text not null default 'unavailable' check (website_status in ('verified', 'search_result', 'unavailable')),
  website_source_url text,
  hq_city text,
  hq_country text,
  regions_served text[] not null default '{}',
  category text not null,
  size_band text not null default 'unknown' check (size_band in ('1-10', '11-50', '51-200', '201-500', '501-1000', '1000+', 'unknown')),
  size_source_url text,
  summary text not null,
  pain_hypothesis text not null,
  pain_label text not null default 'HYPOTHESIS' check (pain_label in ('HYPOTHESIS', 'EVIDENCED')),
  pain_evidence_refs int[] not null default '{}',
  service text not null check (service in ('Back-office operations', 'Accounts and finance support', 'Reporting and MIS',
    'Customer and partner support', 'Sales and marketing support', 'Quality and audit')),
  audience text not null check (audience in ('Corporate travel and TMCs', 'Hotels and hospitality', 'OTAs and travel technology',
    'DMCs, tour operators and agencies')),
  service_why text not null,
  approach_angle text not null,
  channel_suggestion text,
  outreach_draft text not null,
  confidence_level text not null check (confidence_level in ('high', 'medium', 'low')),
  confidence_reason text not null,
  score int not null check (score between 0 and 100),
  score_breakdown jsonb not null,
  score_version text not null,
  checks jsonb not null default '{}'::jsonb,
  status text not null default 'new' check (status in ('new', 'reviewed', 'handed_to_sales', 'accepted', 'rejected',
    'meeting_booked', 'dismissed')),
  status_reason text,
  batch text not null,
  retain_until timestamptz not null default (now() + interval '12 months'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists companies_status_idx on public.companies (status, score desc);

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (length(name) between 2 and 120),
  title text not null,
  source_url text not null check (source_url ~ '^https://' and source_url !~* '^https://([a-z]+\.)?linkedin\.com/'),
  source_type text not null check (source_type in ('news', 'company_site', 'public_filing', 'event', 'licensed')),
  verified_on date not null,
  lawful_basis text not null default 'legitimate_interest_b2b',
  created_at timestamptz not null default now()
);
create index if not exists contacts_company_idx on public.contacts (company_id);

create table if not exists public.lead_evidence (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  idx int not null check (idx >= 1),
  kind text not null check (kind in ('funding', 'expansion', 'hiring', 'development', 'size', 'partnership', 'leadership', 'pain', 'tech', 'other')),
  is_hypothesis boolean not null default false,
  claim text not null,
  quote text not null check (length(quote) <= 300),
  source_url text not null check (source_url ~ '^https://'),
  source_title text,
  published_date date,
  verified_on date not null,
  quote_check text not null default 'not_checked' check (quote_check in ('match', 'no_match', 'not_checked')),
  unique (company_id, idx)
);

create table if not exists public.lead_activity (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  actor text not null check (actor in ('owner', 'sales', 'system')),
  action text not null,
  from_status text,
  to_status text,
  reason text,
  user_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists lead_activity_company_idx on public.lead_activity (company_id, created_at desc);

-- Deletion log without personal data: slug and reason only.
create table if not exists public.lead_deletions (
  id uuid primary key default gen_random_uuid(),
  company_slug text not null,
  scope text not null check (scope in ('company', 'contact')),
  reason text not null check (reason in ('owner_request', 'subject_request', 'retention_12m')),
  note text,
  deleted_at timestamptz not null default now()
);

alter table public.companies enable row level security;
alter table public.contacts enable row level security;
alter table public.lead_evidence enable row level security;
alter table public.lead_activity enable row level security;
alter table public.lead_deletions enable row level security;

revoke all on public.companies, public.contacts, public.lead_evidence, public.lead_activity, public.lead_deletions from anon, authenticated;
grant select on public.companies, public.contacts, public.lead_evidence, public.lead_activity, public.lead_deletions to authenticated;
grant all on public.companies, public.contacts, public.lead_evidence, public.lead_activity, public.lead_deletions to service_role;

drop policy if exists team_read on public.companies;
create policy team_read on public.companies for select to authenticated using (public.is_team());
drop policy if exists team_read on public.contacts;
create policy team_read on public.contacts for select to authenticated using (public.is_team());
drop policy if exists team_read on public.lead_evidence;
create policy team_read on public.lead_evidence for select to authenticated using (public.is_team());
drop policy if exists team_read on public.lead_activity;
create policy team_read on public.lead_activity for select to authenticated using (public.is_team());
drop policy if exists team_read on public.lead_deletions;
create policy team_read on public.lead_deletions for select to authenticated using (public.is_team());

-- Status flow. New -> Reviewed by me -> Handed to Sales -> Sales feedback (accepted / rejected + reason /
-- meeting booked). The owner can dismiss a lead at New or Reviewed (reason required), or move it back to New.
create or replace function public.lead_set_status(p_company uuid, p_to text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_from text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_actor text;
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  select status into v_from from public.companies where id = p_company for update;
  if v_from is null then raise exception 'lead not found'; end if;
  if v_reason is not null and length(v_reason) > 500 then raise exception 'reason too long (500 max)'; end if;
  if not (
       (v_from = 'new' and p_to in ('reviewed', 'dismissed'))
    or (v_from = 'reviewed' and p_to in ('handed_to_sales', 'dismissed', 'new'))
    or (v_from = 'handed_to_sales' and p_to in ('accepted', 'rejected', 'meeting_booked', 'reviewed'))
    or (v_from = 'accepted' and p_to in ('meeting_booked', 'rejected'))
    or (v_from in ('dismissed', 'rejected') and p_to = 'reviewed')
  ) then
    raise exception 'cannot move a lead from % to %', v_from, p_to;
  end if;
  if p_to in ('rejected', 'dismissed') and v_reason is null then
    raise exception 'a reason is required';
  end if;
  v_actor := case when p_to in ('accepted', 'rejected', 'meeting_booked') then 'sales' else 'owner' end;
  update public.companies
     set status = p_to,
         status_reason = case when p_to in ('rejected', 'dismissed') then v_reason else null end,
         -- a booked meeting is a converted lead: keep it 24 months from now instead of 12 from creation
         retain_until = case when p_to = 'meeting_booked' then greatest(retain_until, now() + interval '24 months') else retain_until end,
         updated_at = now()
   where id = p_company;
  insert into public.lead_activity (company_id, actor, action, from_status, to_status, reason, user_id)
  values (p_company, v_actor, 'status', v_from, p_to, v_reason, auth.uid());
  return jsonb_build_object('ok', true, 'from', v_from, 'to', p_to);
end $$;
revoke all on function public.lead_set_status(uuid, text, text) from public, anon;
grant execute on function public.lead_set_status(uuid, text, text) to authenticated, service_role;

-- Owner note on a lead (sales feedback detail, follow-up), logged as activity.
create or replace function public.lead_add_note(p_company uuid, p_note text, p_actor text default 'owner')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_note text := btrim(coalesce(p_note, ''));
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_actor not in ('owner', 'sales') then raise exception 'bad actor'; end if;
  if length(v_note) < 2 or length(v_note) > 1000 then raise exception 'note must be 2 to 1000 characters'; end if;
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'lead not found'; end if;
  insert into public.lead_activity (company_id, actor, action, reason, user_id) values (p_company, p_actor, 'note', v_note, auth.uid());
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.lead_add_note(uuid, text, text) from public, anon;
grant execute on function public.lead_add_note(uuid, text, text) to authenticated, service_role;

-- Deletion on request: a whole company (with its contacts, evidence and activity) or one contact.
create or replace function public.lead_delete(p_company uuid, p_contact uuid default null, p_reason text default 'owner_request')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_slug text;
begin
  if not public.is_team() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_reason not in ('owner_request', 'subject_request') then raise exception 'bad reason'; end if;
  select slug into v_slug from public.companies where id = p_company;
  if v_slug is null then raise exception 'lead not found'; end if;
  if p_contact is not null then
    delete from public.contacts where id = p_contact and company_id = p_company;
    if not found then raise exception 'contact not found'; end if;
    insert into public.lead_deletions (company_slug, scope, reason) values (v_slug, 'contact', p_reason);
    insert into public.lead_activity (company_id, actor, action, reason, user_id)
    values (p_company, 'owner', 'contact_deleted', p_reason, auth.uid());
  else
    delete from public.companies where id = p_company;
    insert into public.lead_deletions (company_slug, scope, reason) values (v_slug, 'company', p_reason);
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.lead_delete(uuid, uuid, text) from public, anon;
grant execute on function public.lead_delete(uuid, uuid, text) to authenticated, service_role;

-- 12-month retention for non-converted leads (accepted and meeting_booked are kept until retain_until too,
-- which a booked meeting extends). Runs daily from pg_cron as postgres.
create or replace function public.lead_retention_purge()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with gone as (
    delete from public.companies where retain_until < now() returning slug
  )
  insert into public.lead_deletions (company_slug, scope, reason) select slug, 'company', 'retention_12m' from gone;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.lead_retention_purge() from public, anon, authenticated;

select cron.unschedule('lead-retention-purge') where exists (select 1 from cron.job where jobname = 'lead-retention-purge');
select cron.schedule('lead-retention-purge', '17 21 * * *', $job$ select public.lead_retention_purge(); $job$);

-- Sales feedback signals for blog topic and lesson selection (planning reads this; counts only, no contact data).
create or replace view public.lead_feedback_signals with (security_invoker = true) as
select service, audience,
  count(*) filter (where status = 'handed_to_sales') as with_sales,
  count(*) filter (where status = 'accepted') as accepted,
  count(*) filter (where status = 'meeting_booked') as meetings_booked,
  count(*) filter (where status = 'rejected') as rejected,
  array_remove(array_agg(status_reason) filter (where status = 'rejected'), null) as rejection_reasons
from public.companies group by service, audience;
grant select on public.lead_feedback_signals to authenticated, service_role;

-- Weekly scorecard numbers for leads (counts are MEASURED from this table; generated leads are never pipeline).
create or replace view public.leads_weekly with (security_invoker = true) as
select date_trunc('week', (a.created_at at time zone 'Asia/Kolkata'))::date as week,
  count(*) filter (where a.action = 'status' and a.to_status = 'reviewed') as reviewed,
  count(*) filter (where a.action = 'status' and a.to_status = 'handed_to_sales') as handed_to_sales,
  count(*) filter (where a.action = 'status' and a.to_status = 'accepted') as accepted,
  count(*) filter (where a.action = 'status' and a.to_status = 'rejected') as rejected,
  count(*) filter (where a.action = 'status' and a.to_status = 'meeting_booked') as meetings_booked,
  count(*) filter (where a.action = 'status' and a.to_status = 'dismissed') as dismissed,
  count(*) filter (where a.action = 'loaded') as generated
from public.lead_activity a group by 1;
grant select on public.leads_weekly to authenticated, service_role;
