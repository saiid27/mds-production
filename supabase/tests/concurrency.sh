#!/usr/bin/env bash
# Parallel sessions save+post entries concurrently. Every posted entry must
# get a unique, gapless number and the ledger must stay balanced.
set -euo pipefail
PSQL=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -At)
OWNER=0fff0000-0000-4000-8000-000000000001
"${PSQL[@]}" >/dev/null <<SQL
select tests.create_user('$OWNER', 'concurrency@example.test');
select tests.login('$OWNER');
select public.create_organization('{"name":"Concurrency Test","base_currency":"MRU"}'::jsonb);
SQL
ORG=$("${PSQL[@]}" -c "select id from public.organizations where name = 'Concurrency Test'")
"${PSQL[@]}" -c "select tests.grant_access('$ORG')" >/dev/null
CASH=$("${PSQL[@]}" -c "select id from public.accounts where organization_id = '$ORG' and code = '1110'")
REV=$("${PSQL[@]}" -c "select id from public.accounts where organization_id = '$ORG' and code = '4200'")
D=$("${PSQL[@]}" -c "select current_date")

WORKERS=8; PER_WORKER=10
for w in $(seq 1 $WORKERS); do
  (
    for i in $(seq 1 $PER_WORKER); do
      "${PSQL[@]}" >/dev/null <<SQL
select tests.login('$OWNER');
select public.post_journal_entry((public.save_journal_entry(jsonb_build_object('organization_id', '$ORG', 'entry_date', '$D', 'description', 'w$w-$i',
  'lines', jsonb_build_array(jsonb_build_object('account_id', '$CASH', 'debit', 10), jsonb_build_object('account_id', '$REV', 'credit', 10)))) ->> 'id')::uuid);
SQL
    done
  ) &
done
wait

TOTAL=$((WORKERS * PER_WORKER))
RESULT=$("${PSQL[@]}" -c "select count(*) || '|' || count(distinct entry_number) || '|' || max(right(entry_number, 6)::int) || '|' || sum(base_total_debit) from public.journal_entries where organization_id = '$ORG' and status = 'posted'")
EXPECTED="$TOTAL|$TOTAL|$TOTAL|$((TOTAL * 10)).0000"
if [[ "$RESULT" != "$EXPECTED" ]]; then
  echo "concurrency: expected $EXPECTED got $RESULT" >&2
  exit 1
fi
echo "  concurrency: $TOTAL parallel postings, numbers unique and gapless"
