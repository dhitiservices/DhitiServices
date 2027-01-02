#!/usr/bin/env bash
# Tests owner-backup.sh on throwaway local databases with made-up rows, built with the same kinds of parts as the live one:
# row rules on auth.jwt(), functions that read storage and vault, views, triggers, a partial index, default rights given by
# two roles, and a password sign-in over the network. Touches nothing else.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; bin="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"; d="$(mktemp -d)"; run=()
if [ "$(id -u)" = 0 ]; then chown postgres "$d"; run=(runuser -u postgres --); fi
trap '"${run[@]}" "$bin/pg_ctl" -D "$d/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
mkdir "$d/supabase" "$d/supabase/tests"; cp "$here/../owner-backup.sh" "$d/supabase/"; cp "$here/fingerprint.sql" "$d/supabase/tests/"; echo "db-secret" > "$d/pw"; chmod -R a+rX "$d"
port=$((45000 + RANDOM % 9000))
loc="$(locale -a 2>/dev/null | grep -iE '^(en_US.utf-?8|C.utf-?8)$' | sort -r | head -1)"
"${run[@]}" "$bin/initdb" -D "$d/db" -U postgres -A scram-sha-256 --pwfile="$d/pw" -E UTF8 --locale="${loc:-C}" >/dev/null
"${run[@]}" "$bin/pg_ctl" -D "$d/db" -l "$d/dblog" -o "-k '' -p $port -c listen_addresses=127.0.0.1 -c fsync=off" -w start >/dev/null
sql() { PGPASSWORD=db-secret psql -h 127.0.0.1 -p "$port" -U postgres -d postgres -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
sql <<'SQL'
create role anon; create role authenticated; create role service_role; create role supabase_admin;
create schema auth; create schema extensions; create schema storage; create schema vault; create schema cron;
create table storage.objects (id uuid, metadata jsonb); create table vault.decrypted_secrets (name text, decrypted_secret text); create table auth.users (id uuid primary key, email text);
create table cron.job (jobid int, schedule text, command text, active boolean, jobname text); insert into cron.job values (1, '* * * * *', 'select 1', false, 'x');
create function auth.jwt() returns jsonb language sql stable as $$ select '{"email":"x"}'::jsonb $$;
alter default privileges for role postgres in schema public grant all on tables to authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on tables to anon, service_role;
alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated;
create function public.is_team() returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from auth.users u where u.email = auth.jwt() ->> 'email') $$;
create function public.storage_size() returns bigint language sql security definer as $$ select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o $$;
create function public.secret() returns text language sql security definer as $$ select s.decrypted_secret from vault.decrypted_secrets s limit 1 $$;
create function public.touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create table public.companies (id uuid primary key default gen_random_uuid(), name text not null, tags text[] default '{}', weeks integer[] default '{1,2}', note jsonb, amount numeric default 0.3, d date default ((now() at time zone 'Asia/Kolkata'::text))::date, updated_at timestamptz default now(), status text default 'new' check (status in ('new', 'Old', 'cancelled')));
create table public."Zeta_items" (id bigint primary key, company_id uuid references public.companies(id) on delete cascade);
create table public.alpha_empty (id uuid primary key);
create unique index one_open on public.companies (name, d) where (status <> 'cancelled');
create trigger touch before update on public.companies for each row execute function public.touch();
create view public.company_names with (security_invoker = true) as select id, name from public.companies; create view public.counts as select count(*) n from public.companies;
alter table public.companies enable row level security; revoke all on public.companies from authenticated; grant select, update (status) on public.companies to authenticated; grant insert on public.companies to service_role;
create policy "team read" on public.companies for select to authenticated using (public.is_team());
create policy visit on public.companies for insert to anon with check (d = ((now() at time zone 'Asia/Kolkata'::text))::date);
insert into public.companies (name, tags, note, updated_at) select 'Made Up Tours É ' || g, array['a', 'B,"q"'], jsonb_build_object('t', 'line' || chr(10) || g), '2026-12-01 10:00+05:30'::timestamptz + g * interval '1 hour' from generate_series(1, 300) g;
insert into public."Zeta_items" select row_number() over (order by name), id from public.companies;
SQL
go() { printf '%s\n' "$1" "${2:-short}" "${2:-short}" "long-enough-key-1" "long-enough-key-1" | "${run[@]}" env PG_BIN="$bin" HOME="$d" TMPDIR="$d" DB_HOST=127.0.0.1 DB_USER=postgres DB_PORT="$port" DB_SSLMODE=disable BACKUP_DIR="$d/keep$3" TZ=Asia/Kolkata bash "$d/supabase/owner-backup.sh" > "$d/out.txt" 2>&1; }
ok() { echo "ok: $1"; }; bad() { echo "FAILED: $1"; cat "$d/out.txt"; exit 1; }
before="$(sql -f "$here/fingerprint.sql")"
go db-secret short 1 || bad "a normal backup"; grep -q "^ok: 3 tables" "$d/out.txt" || bad "says what it compared"; ok "backup made, restored, compared and locked"
[ "$before" = "$(sql -f "$here/fingerprint.sql")" ] && ok "the source database is unchanged" || bad "source changed"
! grep -qE "db-secret|long-enough|Made Up" "$d/out.txt" && ok "no password and no record is printed" || bad "something private was printed"
f="$(ls "$d"/keep1/*.enc)"; [ "$(ls -A "$d/keep1" | wc -l)" = 1 ] && [ "$(stat -c %a "$f")" = 600 ] && [ "$(stat -c %a "$d/keep1")" = 700 ] && ok "one file, readable only by its owner" || bad "file rights"
grep -q "Made Up" "$f" && bad "the file is not locked" || ok "the file is locked"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass pass:long-enough-key-1 -in "$f" | "$bin/pg_restore" --list | grep -c "TABLE DATA public" | grep -qx 3 && ok "opened with the file password it lists every table" || bad "cannot be opened"
[ -z "$(find "$d" -name '*.dump' -not -path "$d/keep*")" ] && [ -z "$(find "$d" -mindepth 1 -maxdepth 1 -name 'tmp.*')" ] && ok "nothing unlocked is left behind" || bad "left-overs"
! go wrong-password short 2 && grep -q "Could not sign in" "$d/out.txt" && [ -z "$(ls -A "$d/keep2" 2>/dev/null)" ] && ok "a wrong password makes nothing" || bad "wrong password"
# A copy that differs must be refused: pg_restore is replaced by one that loses a row and a rule.
mkdir "$d/bin"; for x in "$bin"/*; do ln -s "$x" "$d/bin/$(basename "$x")"; done; rm "$d/bin/pg_restore"
cat > "$d/bin/pg_restore" <<X
#!/usr/bin/env bash
"$bin/pg_restore" "\$@" && "$bin/psql" "\${@:1:8}" -q -c 'delete from public."Zeta_items" where id = 7' -c 'drop policy visit on public.companies'
X
chmod -R a+rX "$d/bin"; chmod +x "$d/bin/pg_restore"; real="$bin"; bin="$d/bin"
! go db-secret short 3 && grep -q "not the same as the original" "$d/out.txt" && grep -q "rows: Zeta_items" "$d/out.txt" && grep -q "^policies" "$d/out.txt" && [ -z "$(ls -A "$d/keep3")" ] && ok "a copy that lost a row or a rule is refused, and the part is named" || bad "a bad copy"
bin="$real"
