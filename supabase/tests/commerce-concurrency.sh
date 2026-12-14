#!/usr/bin/env bash
# Two cashiers race for the last unit: exactly one sale may commit.
set -euo pipefail
PSQL=("$PG_BIN/psql" -X -q -v ON_ERROR_STOP=1 -At)
COMMERCE_OWNER=0ded0000-0000-4000-8000-000000000001
"${PSQL[@]}" >/dev/null <<SQL
select tests.create_user('$COMMERCE_OWNER','commerce-race@example.test');
select tests.login('$COMMERCE_OWNER');
select public.create_organization('{"name":"Commerce Race","coa_template":"commerce","base_currency":"MRU","modules":["inventory","sales","pos"]}');
SQL
COMMERCE_ORG=$("${PSQL[@]}" -c "select id from public.organizations where name='Commerce Race'")
"${PSQL[@]}" -c "select tests.grant_access('$COMMERCE_ORG')" >/dev/null
COMMERCE_WAREHOUSE=$("${PSQL[@]}" -c "select id from public.commerce_warehouses where organization_id='$COMMERCE_ORG' limit 1")
"${PSQL[@]}" >/dev/null <<SQL
select tests.login('$COMMERCE_OWNER');
select public.commerce_save_item('$COMMERCE_ORG','{"sku":"LAST","name":"Last unit","sale_price":"10"}');
SQL
COMMERCE_ITEM=$("${PSQL[@]}" -c "select id from public.commerce_items where organization_id='$COMMERCE_ORG' and sku='LAST'")
"${PSQL[@]}" >/dev/null <<SQL
select tests.login('$COMMERCE_OWNER');
select public.commerce_post('$COMMERCE_ORG',jsonb_build_object('kind','opening','warehouse_id','$COMMERCE_WAREHOUSE','lines',jsonb_build_array(jsonb_build_object('item_id','$COMMERCE_ITEM','quantity','1','unit_price','5'))),'race-opening-stock');
SQL
COMMERCE_WORK=$(mktemp -d "${TMPDIR:-/tmp}/mds-commerce-race.XXXXXX")
trap 'rm -rf "$COMMERCE_WORK"' EXIT
for worker in 1 2; do
 (
  "${PSQL[@]}" >"$COMMERCE_WORK/$worker.log" 2>&1 <<SQL
select tests.login('$COMMERCE_OWNER');
select public.commerce_post('$COMMERCE_ORG',jsonb_build_object('kind','pos','warehouse_id','$COMMERCE_WAREHOUSE','lines',jsonb_build_array(jsonb_build_object('item_id','$COMMERCE_ITEM','quantity','1'))),'race-checkout-$worker');
SQL
 ) &
done
wait || true
COMMERCE_SALES=$("${PSQL[@]}" -c "select count(*) from public.commerce_documents where organization_id='$COMMERCE_ORG' and kind='pos'")
COMMERCE_BALANCE=$("${PSQL[@]}" -c "select quantity from public.commerce_stock where organization_id='$COMMERCE_ORG' and item_id='$COMMERCE_ITEM'")
COMMERCE_FAILURES=$(grep -l commerce_insufficient_stock "$COMMERCE_WORK"/*.log | wc -l | tr -d ' ')
[[ "$COMMERCE_SALES" = 1 && "$COMMERCE_BALANCE" = 0.0000 && "$COMMERCE_FAILURES" = 1 ]]
echo '  commerce concurrency: one sale committed, competing checkout rejected, no oversell'
