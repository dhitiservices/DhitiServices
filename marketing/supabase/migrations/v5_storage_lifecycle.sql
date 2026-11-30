-- v5_storage_lifecycle (ARCHITECTURE.md v5 addendum B + C).
-- content_items.media_removed_at, storage_purges (the deletion log), storage_usage() (measured from storage.objects),
-- and engine_storage_list() (service role only: the engine function's file list with sizes for storage_sweep).

alter table public.content_items add column if not exists media_removed_at timestamptz null;
comment on column public.content_items.media_removed_at is
  'Set when the owner removed the stored files (owner_remove_media). The row, caption, published_url and assets.meta.stock stay.';

create table if not exists public.storage_purges (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor text not null check (actor in ('sweep', 'owner', 'one_time')),
  content_item_id uuid null references public.content_items(id) on delete set null,
  reason text not null check (reason in ('superseded_version', 'src_after_final', 'failed_7d', 'published_cover_copy',
                                         'owner_remove_media', 'one_time')),
  paths text[] not null default '{}' check (coalesce(array_length(paths, 1), 0) <= 5000),
  bytes bigint not null default 0 check (bytes >= 0),
  run_id uuid null references public.runs(id) on delete set null
);
create index if not exists storage_purges_created_idx on public.storage_purges (created_at desc);
create index if not exists storage_purges_item_idx on public.storage_purges (content_item_id);

alter table public.storage_purges enable row level security;
revoke all on public.storage_purges from public, anon, authenticated;
grant select on public.storage_purges to authenticated;
grant all on public.storage_purges to service_role;
drop policy if exists team_read on public.storage_purges;
create policy team_read on public.storage_purges for select to authenticated using (public.is_team());

-- Measured storage use (all buckets count toward the 1 GB free-plan limit). Team or service role only.
create or replace function public.storage_usage() returns json
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit constant bigint := 1073741824;
  r record;
begin
  if not (
    coalesce(auth.jwt() ->> 'role', '') = 'service_role'
    or public.is_team()
    -- a direct database session (SQL editor / migrations): no API JWT at all
    or (session_user <> 'authenticator' and nullif(current_setting('request.jwt.claims', true), '') is null)
  ) then
    raise exception 'storage_usage: not allowed' using errcode = '42501';
  end if;
  select
    coalesce(sum(b), 0)::bigint as used,
    coalesce(sum(b) filter (where m and name ~ '^items/[^/]+/src/'), 0)::bigint as items_src,
    coalesce(sum(b) filter (where m and name ~ '^items/[^/]+/' and name !~ '^items/[^/]+/src/'), 0)::bigint as items_versions,
    coalesce(sum(b) filter (where m and name like 'sources/%'), 0)::bigint as sources,
    coalesce(sum(b) filter (where m and name like 'library/%'), 0)::bigint as library,
    coalesce(sum(b) filter (where m and name like 'code/%'), 0)::bigint as code,
    count(*)::bigint as files
  into r
  from (select o.name, o.bucket_id = 'marketing' as m, coalesce((o.metadata ->> 'size')::bigint, 0) as b
        from storage.objects o) x;
  return json_build_object(
    'used_bytes', r.used,
    'limit_bytes', v_limit,
    'pct', round(r.used * 100.0 / v_limit, 1),
    'files', r.files,
    'by_prefix', json_build_object(
      'items_src', r.items_src, 'items_versions', r.items_versions, 'sources', r.sources,
      'library', r.library, 'code', r.code,
      'other', r.used - r.items_src - r.items_versions - r.sources - r.library - r.code),
    'kind', 'measured',
    'measured_at', now());
end $$;
revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated, service_role;

-- File list with sizes under items/ (bucket marketing), for the engine function's storage_sweep / owner_media_list.
create or replace function public.engine_storage_list(p_prefix text)
returns table (name text, bytes bigint, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_prefix is null or p_prefix !~ '^items/([0-9a-f-]{36}/)?$' then
    raise exception 'engine_storage_list: prefix must be items/ or items/<uuid>/' using errcode = '22023';
  end if;
  return query
    select o.name, coalesce((o.metadata ->> 'size')::bigint, 0), o.created_at, o.updated_at
    from storage.objects o
    where o.bucket_id = 'marketing' and left(o.name, length(p_prefix)) = p_prefix
    order by o.name;
end $$;
revoke all on function public.engine_storage_list(text) from public, anon, authenticated;
grant execute on function public.engine_storage_list(text) to service_role;
