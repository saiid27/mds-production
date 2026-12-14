#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# Runs every migration and the SQL test-suite against a THROWAWAY PostgreSQL
# cluster created in a temporary directory. Never touches any real database.
#   PG_BIN=/path/to/postgres/bin npm run db:test
# -----------------------------------------------------------------------------
set -euo pipefail
shopt -s nullglob

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ -z "${PG_BIN:-}" ]]; then
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")";
  elif [[ -d /Applications/Postgres.app/Contents/Versions/latest/bin ]]; then PG_BIN=/Applications/Postgres.app/Contents/Versions/latest/bin;
  elif compgen -G "/usr/lib/postgresql/*/bin" >/dev/null; then PG_BIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)";
  else echo "PostgreSQL binaries not found. Set PG_BIN." >&2; exit 1; fi
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/mds-erp-dbtest.XXXXXX")"
PORT="${PG_TEST_PORT:-$((54000 + RANDOM % 900))}"
export PGHOST="$WORK" PGPORT="$PORT" PGDATABASE=mds_test PGUSER=postgres

cleanup() {
  "$PG_BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

"$PG_BIN/initdb" -D "$WORK/data" -U postgres --auth=trust -E UTF8 --locale=C >/dev/null
"$PG_BIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -p $PORT -c listen_addresses='' -c fsync=off" -l "$WORK/pg.log" -w start >/dev/null
"$PG_BIN/createdb" mds_test

PSQL=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 --set=SHOW_CONTEXT=never)

echo "▶ Installing Supabase shim"
"${PSQL[@]}" -f "$ROOT/supabase/tests/00_supabase_shim.sql" >/dev/null

echo "▶ Applying migrations"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "  • $(basename "$f")"
  "${PSQL[@]}" -f "$f" >/dev/null 2>"$WORK/migration.err" || { cat "$WORK/migration.err" >&2; exit 1; }
done

"${PSQL[@]}" -f "$ROOT/supabase/tests/01_test_helpers.sql" >/dev/null
"$PG_BIN/pg_dump" -Fc mds_test -f "$WORK/baseline.dump"

FAILED=0
PASSED=0
for t in "$ROOT"/supabase/tests/*.test.sql; do
  name="$(basename "$t")"
  # Each suite starts from the freshly migrated baseline.
  "$PG_BIN/dropdb" mds_test && "$PG_BIN/createdb" mds_test
  "$PG_BIN/pg_restore" -d mds_test "$WORK/baseline.dump"
  if out="$("${PSQL[@]}" -f "$t" 2>&1)"; then
    n="$(grep -c 'ok - ' <<<"$out" || true)"
    PASSED=$((PASSED + n))
    echo "✔ $name ($n assertions)"
  else
    FAILED=$((FAILED + 1))
    echo "✘ $name"
    grep -E 'ASSERTION FAILED|ERROR' <<<"$out" | head -20 >&2
  fi
done

# Concurrency: parallel sessions posting entries must get unique, gapless numbers.
if [[ -f "$ROOT/supabase/tests/concurrency.sh" ]]; then
  "$PG_BIN/dropdb" mds_test && "$PG_BIN/createdb" mds_test
  "$PG_BIN/pg_restore" -d mds_test "$WORK/baseline.dump"
  if PG_BIN="$PG_BIN" bash "$ROOT/supabase/tests/concurrency.sh"; then
    PASSED=$((PASSED + 1)); echo "✔ concurrency.sh"
  else
    FAILED=$((FAILED + 1)); echo "✘ concurrency.sh"
  fi
fi

if [[ -f "$ROOT/supabase/tests/commerce-concurrency.sh" ]]; then
  "$PG_BIN/dropdb" mds_test && "$PG_BIN/createdb" mds_test
  "$PG_BIN/pg_restore" -d mds_test "$WORK/baseline.dump"
  if PG_BIN="$PG_BIN" bash "$ROOT/supabase/tests/commerce-concurrency.sh"; then
    PASSED=$((PASSED + 1)); echo "✔ commerce-concurrency.sh"
  else
    FAILED=$((FAILED + 1)); echo "✘ commerce-concurrency.sh"
  fi
fi

echo "────────────────────────────────────────"
echo "Database assertions passed: $PASSED, failed suites: $FAILED"
[[ $FAILED -eq 0 ]]
