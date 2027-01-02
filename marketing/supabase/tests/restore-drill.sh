#!/usr/bin/env bash
# Rehearsal on throwaway local databases with made-up rows: can we get back, and how? Touches nothing else.
# 1. dump, apply v8_0, restore the dump into a new database: identical to before (the full way back)
# 2. v8_0 in one transaction that fails at the end: nothing of it stays (all or nothing)
# 3. the soft way back: rows saved in the new tables stay, nobody can change them, existing parts are identical
# 4. switched on again: the same saved rows are usable
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; mig="$here/../migrations/v8_0_channels_growth_followups.sql"
bin="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"; d="$(mktemp -d)"; run=()
if [ "$(id -u)" = 0 ]; then chown postgres "$d"; run=(runuser -u postgres --); fi
trap '"${run[@]}" "$bin/pg_ctl" -D "$d/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
cp "$here"/{fingerprint,soft-off,soft-on}.sql "$mig" "$d/"; mig="$d/$(basename "$mig")"; chmod 755 "$d"; chmod 644 "$d"/*.sql
"${run[@]}" "$bin/initdb" -D "$d/db" -A trust >/dev/null
"${run[@]}" "$bin/pg_ctl" -D "$d/db" -o "-k $d -c listen_addresses='' -c fsync=off" -w start >/dev/null
sql() { "${run[@]}" psql -h "$d" -q -X -A -t -v ON_ERROR_STOP=1 "$@"; }
same() { sql -d "$2" -f "$d/fingerprint.sql" > "$d/now.txt"; cmp "$d/before.txt" "$d/now.txt" || { echo "FAILED: $1"; exit 1; }; echo "ok: $1"; }
is() { [ "$2" = "$3" ] || { echo "FAILED: $1 (got $2, expected $3)"; exit 1; }; echo "ok: $1"; }

sql -d postgres -c "create role anon; create role authenticated; create role service_role;" -c "create database live;"
sql -d live <<'SQL'
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('test.jwt', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create function public.is_team() returns boolean language sql stable as $$ select coalesce(auth.jwt() ->> 'team', '') = 'yes' $$;
grant usage on schema auth, public to anon, authenticated, service_role;
create table public.companies (id uuid primary key default gen_random_uuid(), name text, note jsonb, seen timestamptz default now());
create table public.lead_activity (id uuid primary key default gen_random_uuid(), company_id uuid references public.companies(id) on delete cascade, actor text, action text, from_status text, to_status text, reason text, user_id uuid, created_at timestamptz default now());
alter table public.companies enable row level security;
create policy team_read on public.companies for select to authenticated using (public.is_team());
insert into public.companies (name, note) select 'Made Up Tours ' || g, jsonb_build_object('text', 'É, "quotes", ' || chr(10) || ' new line', 'n', g) from generate_series(1, 200) g;
insert into public.lead_activity (company_id, actor, action) select id, 'test', 'created' from public.companies;
SQL
sql -d live -f "$d/fingerprint.sql" > "$d/before.txt"

"${run[@]}" "$bin/pg_dump" -h "$d" --format=custom --schema=public --no-owner -d live --file="$d/live.dump" # the command in RELEASE-V8.md
( cat "$mig"; echo "select 1/0;" ) > "$d/broken.sql"; chmod 644 "$d/broken.sql"
if sql --single-transaction -d live -f "$d/broken.sql" >/dev/null 2>&1; then echo "FAILED: the broken run was accepted"; exit 1; fi
same "a run that fails at the end leaves what existed identical" live
is "a run that fails at the end leaves no new table" "$(sql -d live -c "select count(*) from pg_class where relname in ('channel_posts','channel_post_events','growth_tests','lead_followups')")" 0
sql --single-transaction -d live -f "$mig" 2>/dev/null; same "v8_0 applied: what existed is identical" live

team="select set_config('test.jwt', '{\"team\":\"yes\"}', false)"
sql -d live -c "$team" -c "select lead_followup_set((select id from companies order by name limit 1), 'Test', 'Call back', current_date + 1)" >/dev/null
# A follow-up also writes one line of history to lead_activity, as every lead action does. That line stays after any way back.
is "using a follow-up adds one line to the lead's history" "$(sql -d live -c "select count(*) from lead_activity where action = 'followup'")" 1
cp "$d/before.txt" "$d/first.txt"; sql -d live -f "$d/fingerprint.sql" > "$d/before.txt"
sql -d live -f "$d/soft-off.sql"; same "soft way back: what existed is identical" live
is "soft way back: the saved row is still there" "$(sql -d live -c "select count(*) from lead_followups")" 1
if sql -d live -c "set role authenticated" -c "$team" -c "select count(*) from public.lead_followups" >/dev/null 2>&1; then echo "FAILED: still readable"; exit 1; fi; echo "ok: soft way back: the dashboard can no longer read the new tables"
if sql -d live -c "set role authenticated" -c "$team" -c "select lead_followup_set((select id from public.companies limit 1), 'T', 'x', current_date)" >/dev/null 2>&1; then echo "FAILED: still writable"; exit 1; fi; echo "ok: soft way back: nor change them"
sql -d live -f "$d/soft-on.sql"; is "switched on again: the saved row is readable" "$(sql -d live -c "set role authenticated" -c "$team" -c "select count(*) from public.lead_followups" | tail -1)" 1

cp "$d/first.txt" "$d/before.txt"; sql -d postgres -c "create database back"
# A new project has its own auth part and an empty public schema; only public comes from the dump.
"${run[@]}" "$bin/pg_dump" -h "$d" --schema=auth -d live | sql -d back; sql -d back -c "drop schema public cascade"
"${run[@]}" "$bin/pg_restore" -h "$d" -d back --no-owner --exit-on-error "$d/live.dump"; same "the dump restored into a new database is identical to before v8_0" back
is "the dump lists both tables the way RELEASE-V8.md counts them" "$("${run[@]}" "$bin/pg_restore" --list "$d/live.dump" | grep -c "TABLE public")" 2
is "the restored copy has no v8_0 table" "$(sql -d back -c "select to_regclass('public.channel_posts') is null")" t
