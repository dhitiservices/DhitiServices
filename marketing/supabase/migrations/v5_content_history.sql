-- v5_content_history (ARCHITECTURE.md v5 addendum B). One row per status change of a content item (and one on
-- insert), with the body at that moment, so first-pass approval, revision rounds and owner edits (the last
-- pending_review body vs the approved body) can be measured. Team read only; only the trigger writes.

create table if not exists public.content_history (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items(id) on delete cascade,
  version integer,
  status text not null,
  body jsonb,
  changed_by text,
  created_at timestamptz not null default now()
);
create index if not exists content_history_item_idx on public.content_history (content_item_id, created_at);

alter table public.content_history enable row level security;
revoke all on public.content_history from public, anon, authenticated;
grant select on public.content_history to authenticated;
grant all on public.content_history to service_role;
drop policy if exists team_read on public.content_history;
create policy team_read on public.content_history for select to authenticated using (public.is_team());

create or replace function public.content_history_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_by text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return null;
  end if;
  v_by := nullif(auth.jwt() ->> 'email', '');
  if v_by is null then
    v_by := case when coalesce(auth.jwt() ->> 'role', '') = 'service_role' then 'engine' else current_user::text end;
  end if;
  insert into public.content_history (content_item_id, version, status, body, changed_by)
  values (new.id, new.version, new.status, new.body, left(v_by, 320));
  return null;
end $$;
revoke all on function public.content_history_log() from public, anon, authenticated;

drop trigger if exists content_items_history on public.content_items;
create trigger content_items_history
  after insert or update of status, body on public.content_items
  for each row execute function public.content_history_log();

-- Baseline: the current state of every existing item (so the next status change has something to compare with).
insert into public.content_history (content_item_id, version, status, body, changed_by, created_at)
select c.id, c.version, c.status, c.body, 'backfill', c.updated_at
from public.content_items c
where not exists (select 1 from public.content_history h where h.content_item_id = c.id);
