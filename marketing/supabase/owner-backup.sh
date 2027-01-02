#!/usr/bin/env bash
# For the owner, on the owner's own Mac or Linux computer (Windows: WINDOWS-BACKUP.md). One private backup of the Studio
# database that has been proved: it is restored into a throwaway database on this computer and compared with the original.
#
#   bash marketing/supabase/owner-backup.sh
#
# It only reads the live database. It prints counts and "ok", never a record or a password. The password is typed, not
# shown, not saved, and not part of any command. Nothing is uploaded. Needs PostgreSQL 17 on this computer
# (the full one, with its server; Mac: postgresapp.com) and the Supabase certificate (Database settings, SSL configuration).
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd)"; fp="$here/tests/fingerprint.sql"
say() { printf '%s\n' "$*"; }
stop() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }

# --- PostgreSQL on this computer
bin="${PG_BIN:-}"
if [ -z "$bin" ]; then
  for p in /Applications/Postgres.app/Contents/Versions/*/bin /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin /usr/lib/postgresql/*/bin; do
    if [ -x "$p/initdb" ]; then
      v="$("$p/pg_dump" --version | grep -oE '[0-9]+' | head -1)"; if [ "$v" = 17 ]; then bin="$p"; fi
    fi
  done
fi
[ -n "$bin" ] || stop "PostgreSQL 17 is not installed here. See the top of this file."
command -v openssl >/dev/null || stop "openssl is missing."
[ "$(id -u)" != 0 ] || stop "Run this as your normal user, not as root."

# --- where the live database is (Supabase, Connect, Session pooler). Only the password is secret.
host="${DB_HOST:-}"; user="${DB_USER:-}"; port="${DB_PORT:-5432}"; name="${DB_NAME:-postgres}"
[ -n "$host" ] || read -r -p "Host (ends in pooler.supabase.com): " host
[ -n "$user" ] || read -r -p "User (starts with postgres.): " user
export PGSSLMODE="${DB_SSLMODE:-verify-full}" # proves that the password goes to Supabase and to nobody else
if [ "$PGSSLMODE" = verify-full ]; then
  PGSSLROOTCERT="${DB_CERT:-}"; for p in "$HOME/Downloads"/prod-ca-*.c*r*; do if [ -z "$PGSSLROOTCERT" ] && [ -f "$p" ]; then PGSSLROOTCERT="$p"; fi; done
  [ -n "$PGSSLROOTCERT" ] || read -r -p "Supabase certificate file: " PGSSLROOTCERT
  grep -qs "BEGIN CERTIFICATE" "$PGSSLROOTCERT" || stop "The Supabase certificate is not there."; export PGSSLROOTCERT
fi
read -r -s -p "Database password (not shown): " PGPASSWORD; echo; export PGPASSWORD
export PGCONNECT_TIMEOUT=20
live=(-h "$host" -p "$port" -U "$user" -d "$name")

work="$(mktemp -d)"; out="${BACKUP_DIR:-$HOME/dhiti-backup}"; mkdir -p "$out"; chmod 700 "$out"
file="$out/dhiti-$(date +%Y-%m-%d-%H%M).dump.enc"; [ ! -e "$file" ] || stop "$file is already there."
cleanup() { unset PGPASSWORD; "$bin/pg_ctl" -D "$work/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT

server="$("$bin/psql" "${live[@]}" -X -A -t -c "show server_version_num")" || stop "Could not sign in to the database. Nothing was made."
mine="$("$bin/pg_dump" --version | grep -oE '[0-9]+' | head -1)"
[ "$mine" = "$((server / 10000))" ] || stop "The database is version $((server / 10000)) and this computer has $mine. Use the same one, or the comparison is not fair."

# --- copy, with a fingerprint (counts and hashes only) before and after, so a change in between is noticed
mark() { "$bin/psql" "$@" -X -q -A -t -v ON_ERROR_STOP=1 -c "set timezone = 'UTC'" -c "set extra_float_digits = 1" -c "set dhiti.whole = 'on'" -c "set search_path = public" -f "$fp" | grep -v '^scheduled jobs|'; }
say "1 of 4  Reading the database"
mark "${live[@]}" > "$work/before.txt"
"$bin/pg_dump" "${live[@]}" --format=custom --schema=public --no-owner --file="$work/live.dump"
mark "${live[@]}" > "$work/after.txt"
cmp -s "$work/before.txt" "$work/after.txt" || stop "Something changed in the database while it was copied. Run this again."
unset PGPASSWORD

# --- the proof: restore it here and compare
say "2 of 4  Restoring it into a throwaway database on this computer"
PGPASSWORD="$(openssl rand -hex 24)"; export PGPASSWORD; printf '%s\n' "$PGPASSWORD" > "$work/local" # of the throwaway database only
"$bin/initdb" -D "$work/db" -U postgres -A scram-sha-256 --pwfile="$work/local" -E UTF8 --no-locale >/dev/null; rm "$work/local"
lport=$((20000 + RANDOM % 20000)); export PGSSLMODE=disable; unset PGSSLROOTCERT PGHOST PGUSER PGDATABASE PGPORT || true
"$bin/pg_ctl" -D "$work/db" -l "$work/log" -o "-p $lport -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -w start >/dev/null
copy=(-h 127.0.0.1 -p "$lport" -U postgres -d postgres)
# What Supabase has around the public part, empty: just enough for the rules and functions to be created.
"$bin/psql" "${copy[@]}" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
create role anon; create role authenticated; create role service_role; create role authenticator; create role supabase_admin;
create schema auth; create schema extensions; create schema storage; create schema vault;
create function auth.jwt() returns jsonb language sql stable as 'select null::jsonb';
create function auth.uid() returns uuid language sql stable as 'select null::uuid';
create function auth.role() returns text language sql stable as 'select null::text';
create function auth.email() returns text language sql stable as 'select null::text';
create table auth.users (id uuid primary key, email text);
create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions;
drop schema public cascade;
SQL
"$bin/pg_restore" "${copy[@]}" --no-owner --exit-on-error "$work/live.dump" || stop "The copy could not be restored, so it is not a backup. Nothing was kept."
say "3 of 4  Comparing it with the original"
mark "${copy[@]}" > "$work/copy.txt"
if ! cmp -s "$work/before.txt" "$work/copy.txt"; then
  say "Different parts:"; { diff "$work/before.txt" "$work/copy.txt" || true; } | grep '^[<>]' | sed -E 's/^[<>] //; s/\|.*//' | sort -u
  stop "The restored copy is not the same as the original. Nothing was kept."
fi

# --- keep one locked file
say "4 of 4  Locking the file. Choose a new password for it, at least 12 characters, and keep it in your password manager."
while :; do
  read -r -s -p "Password for the file: " a; echo; read -r -s -p "Once more: " b; echo
  [ "${#a}" -ge 12 ] || { say "Too short."; continue; }; [ "$a" = "$b" ] && break; say "Not the same."
done
export DHITI_FILE_KEY="$a"; unset a b
openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:DHITI_FILE_KEY -in "$work/live.dump" -out "$file"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:DHITI_FILE_KEY -in "$file" | cmp -s - "$work/live.dump" || { rm -f "$file"; stop "The locked file could not be opened again. Nothing was kept."; }
unset DHITI_FILE_KEY
say "ok: $(grep -c '^rows: ' "$work/before.txt") tables and $(grep -vc '^rows: ' "$work/before.txt") kinds of rules are identical in the restored copy"
say "ok: backup saved in $file"
say "It holds contact records. Keep it on this computer only, and delete it when the release is settled."
