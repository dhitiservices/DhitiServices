-- v5_learning_loop (ARCHITECTURE.md v5 addendum B + D): lessons, playbook_proposals, blog_metrics, scorecards.
-- The team (dashboard) reads all four; it may change only lessons.status (active/retired) and
-- playbook_proposals.status (pending -> approved/rejected). Triggers enforce that, column grants back it up.
-- The engine function (service role) inserts lessons and proposals, and marks approved proposals applied.

-- ---------------------------------------------------------------------------------------------------------------
-- lessons
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rule text not null check (length(btrim(rule)) between 1 and 1000),
  evidence text not null default '' check (length(evidence) <= 4000),
  source_item_ids uuid[] not null default '{}' check (coalesce(array_length(source_item_ids, 1), 0) <= 50),
  confidence numeric not null default 0.5 check (confidence >= 0 and confidence <= 1),
  scope text not null default 'general'
    check (scope in ('writing', 'seo', 'video', 'planning', 'stock', 'linkedin', 'general')),
  status text not null default 'active' check (status in ('active', 'retired')),
  run_id uuid null references public.runs(id) on delete set null
);
create index if not exists lessons_active_idx on public.lessons (status, confidence desc);

alter table public.lessons enable row level security;
revoke all on public.lessons from public, anon, authenticated;
grant select on public.lessons to authenticated;
grant update (status) on public.lessons to authenticated;
grant all on public.lessons to service_role;
drop policy if exists team_read on public.lessons;
create policy team_read on public.lessons for select to authenticated using (public.is_team());
drop policy if exists team_update_status on public.lessons;
create policy team_update_status on public.lessons for update to authenticated using (public.is_team()) with check (public.is_team());

create or replace function public.lessons_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  if (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'only the status of a lesson can be changed here' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.lessons_guard() from public, anon, authenticated;

drop trigger if exists lessons_guard on public.lessons;
create trigger lessons_guard before update on public.lessons for each row execute function public.lessons_guard();
drop trigger if exists lessons_touch on public.lessons;
create trigger lessons_touch before update on public.lessons for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------------------------------------------
-- playbook_proposals
-- ---------------------------------------------------------------------------------------------------------------
-- Protected words (owner rule): a proposal may never touch text about approval, the publish gate, tokens, secrets,
-- passwords, RLS, budgets, credit caps, Magnific generation or security. The engine function runs the same check.
create or replace function public.playbook_text_protected(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p, '') ~* ('approv|publish[[:space:]_-]*gate|token|secret|password|\mrls\M'
    || '|row[[:space:]_-]*level|budget|credit[[:space:]_-]*cap|magnific.{0,60}generat|generat.{0,60}magnific|security');
$$;
revoke all on function public.playbook_text_protected(text) from public, anon;
grant execute on function public.playbook_text_protected(text) to authenticated, service_role;

create table if not exists public.playbook_proposals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  file text not null check (file in (
    'playbook/voice.md', 'playbook/seo.md', 'playbook/blog-writing.md', 'playbook/blog-editing.md',
    'playbook/planning.md', 'playbook/research.md', 'playbook/video.md', 'playbook/stock-selection.md',
    'playbook/linkedin.md')),
  section text not null default '' check (length(section) <= 200),
  before text not null check (length(before) between 1 and 20000),
  after text not null check (length(after) <= 20000),
  rationale text not null default '' check (length(rationale) <= 4000),
  lesson_ids uuid[] not null default '{}' check (coalesce(array_length(lesson_ids, 1), 0) <= 50),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'applied')),
  decided_at timestamptz null,
  decided_by text null,
  applied_at timestamptz null,
  applied_commit text null check (applied_commit is null or applied_commit ~ '^[0-9a-f]{7,40}$'),
  constraint playbook_proposals_changes check (before <> after),
  constraint playbook_proposals_protected check (
    not public.playbook_text_protected(before) and not public.playbook_text_protected(after))
);
create index if not exists playbook_proposals_status_idx on public.playbook_proposals (status, created_at);

alter table public.playbook_proposals enable row level security;
revoke all on public.playbook_proposals from public, anon, authenticated;
grant select on public.playbook_proposals to authenticated;
grant update (status) on public.playbook_proposals to authenticated;
grant all on public.playbook_proposals to service_role;
drop policy if exists team_read on public.playbook_proposals;
create policy team_read on public.playbook_proposals for select to authenticated using (public.is_team());
drop policy if exists team_decide on public.playbook_proposals;
create policy team_decide on public.playbook_proposals for update to authenticated
  using (public.is_team() and status = 'pending')
  with check (public.is_team() and status in ('approved', 'rejected'));

create or replace function public.playbook_proposals_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_keep constant text[] := array['status', 'decided_at', 'decided_by', 'applied_at', 'applied_commit'];
begin
  if current_user in ('postgres', 'supabase_admin') then
    return new;
  end if;
  if current_user = 'service_role' then
    -- The engine: new proposals start pending; the only later change is approved -> applied.
    if tg_op = 'INSERT' then
      if new.status <> 'pending' or new.decided_at is not null or new.decided_by is not null
         or new.applied_at is not null or new.applied_commit is not null then
        raise exception 'a new proposal must be pending' using errcode = '42501';
      end if;
      return new;
    end if;
    if (to_jsonb(new) - v_keep) is distinct from (to_jsonb(old) - v_keep)
       or new.decided_at is distinct from old.decided_at or new.decided_by is distinct from old.decided_by then
      raise exception 'the engine may only mark an approved proposal applied' using errcode = '42501';
    end if;
    if new.status is distinct from old.status or new.applied_at is distinct from old.applied_at
       or new.applied_commit is distinct from old.applied_commit then
      if not (old.status = 'approved' and new.status = 'applied' and new.applied_at is not null) then
        raise exception 'the engine may only mark an approved proposal applied' using errcode = '42501';
      end if;
    end if;
    return new;
  end if;
  -- The team (dashboard): only pending -> approved / rejected, nothing else.
  if tg_op <> 'UPDATE' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if old.status <> 'pending' or new.status not in ('approved', 'rejected') then
    raise exception 'a proposal can only be approved or rejected while it is pending' using errcode = '42501';
  end if;
  if (to_jsonb(new) - v_keep) is distinct from (to_jsonb(old) - v_keep)
     or new.applied_at is distinct from old.applied_at or new.applied_commit is distinct from old.applied_commit then
    raise exception 'only the status of a proposal can be changed here' using errcode = '42501';
  end if;
  new.decided_at := now();
  new.decided_by := left(coalesce(nullif(auth.jwt() ->> 'email', ''), 'team'), 320);
  return new;
end $$;
revoke all on function public.playbook_proposals_guard() from public, anon, authenticated;

drop trigger if exists playbook_proposals_guard on public.playbook_proposals;
create trigger playbook_proposals_guard before insert or update on public.playbook_proposals
  for each row execute function public.playbook_proposals_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- blog_metrics (filled by the dormant `metrics` function once the owner connects Search Console / LinkedIn)
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.blog_metrics (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  source text not null check (source in ('gsc', 'linkedin')),
  window_days integer not null check (window_days in (7, 30, 90)),
  clicks integer null check (clicks is null or clicks >= 0),
  impressions integer null check (impressions is null or impressions >= 0),
  ctr numeric null check (ctr is null or (ctr >= 0 and ctr <= 1)),
  position numeric null check (position is null or position >= 0),
  reactions integer null check (reactions is null or reactions >= 0),
  comments integer null check (comments is null or comments >= 0),
  shares integer null check (shares is null or shares >= 0),
  measured_at timestamptz not null default now(),
  unique (content_item_id, source, window_days)
);
alter table public.blog_metrics enable row level security;
revoke all on public.blog_metrics from public, anon, authenticated;
grant select on public.blog_metrics to authenticated;
grant all on public.blog_metrics to service_role;
drop policy if exists team_read on public.blog_metrics;
create policy team_read on public.blog_metrics for select to authenticated using (public.is_team());

-- ---------------------------------------------------------------------------------------------------------------
-- scorecards (one per week; every metric is {value, unit, kind: measured|estimate, note})
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.scorecards (
  week_start date primary key,
  metrics jsonb not null default '{}'::jsonb check (jsonb_typeof(metrics) = 'object'),
  created_at timestamptz not null default now()
);
alter table public.scorecards enable row level security;
revoke all on public.scorecards from public, anon, authenticated;
grant select on public.scorecards to authenticated;
grant all on public.scorecards to service_role;
drop policy if exists team_read on public.scorecards;
create policy team_read on public.scorecards for select to authenticated using (public.is_team());
