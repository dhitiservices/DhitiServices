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
sql -f "$here/backup-fixture.sql"
sql -c "alter database postgres set extra_float_digits = 0" # as the live one has it
go() { printf '%s\n' "$1" "${2:-short}" "${2:-short}" "long-enough-key-1" "long-enough-key-1" | "${run[@]}" env PG_BIN="$bin" HOME="$d" TMPDIR="$d" DB_HOST=127.0.0.1 DB_USER=postgres DB_PORT="$port" DB_SSLMODE=disable BACKUP_DIR="$d/keep$3" TZ=Asia/Kolkata bash "$d/supabase/owner-backup.sh" > "$d/out.txt" 2>&1; }
ok() { echo "ok: $1"; }; bad() { echo "FAILED: $1"; cat "$d/out.txt"; exit 1; }
before="$(sql -f "$here/fingerprint.sql")"
go db-secret short 1 || bad "a normal backup"; grep -q "^ok: 5 tables" "$d/out.txt" || bad "says what it compared"; ok "backup made, restored, compared and locked"
[ "$before" = "$(sql -f "$here/fingerprint.sql")" ] && ok "the source database is unchanged" || bad "source changed"
! grep -qE "db-secret|long-enough|Made Up" "$d/out.txt" && ok "no password and no record is printed" || bad "something private was printed"
f="$(ls "$d"/keep1/*.enc)"; [ "$(ls -A "$d/keep1" | wc -l)" = 1 ] && [ "$(stat -c %a "$f")" = 600 ] && [ "$(stat -c %a "$d/keep1")" = 700 ] && ok "one file, readable only by its owner" || bad "file rights"
grep -q "Made Up" "$f" && bad "the file is not locked" || ok "the file is locked"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass pass:long-enough-key-1 -in "$f" | "$bin/pg_restore" --list | grep -c "TABLE DATA public" | grep -qx 5 && ok "opened with the file password it lists every table" || bad "cannot be opened"
[ -z "$(find "$d" -name '*.dump' -not -path "$d/keep*")" ] && [ -z "$(find "$d" -mindepth 1 -maxdepth 1 -name 'tmp.*')" ] && ok "nothing unlocked is left behind" || bad "left-overs"
! go wrong-password short 2 && grep -q "Could not sign in" "$d/out.txt" && [ -z "$(ls -A "$d/keep2" 2>/dev/null)" ] && ok "a wrong password makes nothing" || bad "wrong password"
# A copy that differs must be refused: pg_restore is replaced by one that loses a row and a rule.
mkdir "$d/bin"; for x in "$bin"/*; do ln -s "$x" "$d/bin/$(basename "$x")"; done; rm "$d/bin/pg_restore"
cat > "$d/bin/pg_restore" <<X
#!/usr/bin/env bash
"$bin/pg_restore" "\$@" && "$bin/psql" "\${@:1:8}" -q -c 'delete from public."Zeta_items" where id = 7' -c 'drop policy visit on public.companies' -c 'delete from public.channel_posts' -c 'alter table public.companies disable row level security'
X
chmod -R a+rX "$d/bin"; chmod +x "$d/bin/pg_restore"; real="$bin"; bin="$d/bin"
! go db-secret short 3 && grep -q "not the same as the original" "$d/out.txt" && grep -q "rows: Zeta_items" "$d/out.txt" && grep -q "^policies" "$d/out.txt" && grep -q "rows: channel_posts" "$d/out.txt" && grep -q "^row security" "$d/out.txt" && [ -z "$(ls -A "$d/keep3")" ] && ok "a copy that lost a row or a rule is refused, and the part is named" || bad "a bad copy"
bin="$real"
