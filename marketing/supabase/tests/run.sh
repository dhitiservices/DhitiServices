#!/usr/bin/env bash
# Runs the v8_0 migration twice and its synthetic workflow on a throwaway local Postgres. Touches nothing else.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; bin="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"; d="$(mktemp -d)"; run=()
if [ "$(id -u)" = 0 ]; then chown postgres "$d"; run=(runuser -u postgres --); fi
trap '"${run[@]}" "$bin/pg_ctl" -D "$d/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$d"' EXIT
cp "$here/v8_0.sql" "$here/fingerprint.sql" "$here/../migrations/v8_0_channels_growth_followups.sql" "$d/"; sed -n "/^-- Rollback, if/,\$p" "$d/v8_0_channels_growth_followups.sql" | tail -n +2 | sed "s/^-- *//" > "$d/rollback.sql"; chmod 755 "$d"; chmod 644 "$d"/*.sql
"${run[@]}" "$bin/initdb" -D "$d/db" -A trust >/dev/null
"${run[@]}" "$bin/pg_ctl" -D "$d/db" -o "-k $d -c listen_addresses='' -c fsync=off" -w start >/dev/null
out="$("${run[@]}" psql -h "$d" -q -t -v outdir="$d" -v migration="$d/v8_0_channels_growth_followups.sql" -f "$d/v8_0.sql" postgres 2>&1)" || { echo "$out" | grep -v '^\s*$' | tail -15; exit 1; }
echo "$out" | grep -c 'ok: ' | sed 's/$/ checks passed/'
for f in after1 after2 after3; do cmp "$d/before.txt" "$d/$f.txt" || { echo "FAILED: existing data or schema changed ($f)"; exit 1; }; done
echo "existing data and schema identical after one run, two runs and the rollback ($(grep -c "|" "$d/before.txt") parts compared)"
