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
COMMERCE_CUSTOMER=$("${PSQL[@]}" <<SQL | tail -1
select tests.login('$COMMERCE_OWNER');
select public.commerce_save_party('$COMMERCE_ORG','{"kind":"customer","name":"Concurrent debtor"}');
SQL
)
COMMERCE_INVOICE=$("${PSQL[@]}" <<SQL | tail -1
select tests.login('$COMMERCE_OWNER');
select public.commerce_post('$COMMERCE_ORG',jsonb_build_object('kind','receipt','warehouse_id','$COMMERCE_WAREHOUSE','lines',jsonb_build_array(jsonb_build_object('item_id','$COMMERCE_ITEM','quantity','1','unit_price','5'))),'race-receipt');
select public.commerce_post('$COMMERCE_ORG',jsonb_build_object('kind','sale','warehouse_id','$COMMERCE_WAREHOUSE','party_id','$COMMERCE_CUSTOMER','paid_amount','0','lines',jsonb_build_array(jsonb_build_object('item_id','$COMMERCE_ITEM','quantity','1'))),'race-credit-sale')->>'id';
SQL
)
for worker in 1 2; do
 (
  "${PSQL[@]}" >"$COMMERCE_WORK/payment-$worker.log" 2>&1 <<SQL
select tests.login('$COMMERCE_OWNER');
select public.commerce_pay_invoice('$COMMERCE_ORG','$COMMERCE_INVOICE',6,'Race collection','race-payment-$worker');
SQL
 ) &
done
wait || true
COMMERCE_PAYMENTS=$("${PSQL[@]}" -c "select count(*) from public.commerce_payments where document_id='$COMMERCE_INVOICE'")
COMMERCE_DUE=$("${PSQL[@]}" <<SQL | tail -1
select tests.login('$COMMERCE_OWNER');
select public.commerce_get_invoice('$COMMERCE_ORG','$COMMERCE_INVOICE')->'document'->>'outstanding';
SQL
)
[[ "$COMMERCE_PAYMENTS" = 1 && "$COMMERCE_DUE" = 4.0000 ]]
for worker in 1 2; do
 (
  "${PSQL[@]}" >"$COMMERCE_WORK/return-$worker.log" 2>&1 <<SQL
select tests.login('$COMMERCE_OWNER');
select public.commerce_return_sale('$COMMERCE_ORG','$COMMERCE_INVOICE',jsonb_build_array(jsonb_build_object('item_id','$COMMERCE_ITEM','quantity','1')),'Race return','race-return-$worker');
SQL
 ) &
done
wait || true
COMMERCE_RETURNS=$("${PSQL[@]}" -c "select count(*) from public.commerce_documents where original_id='$COMMERCE_INVOICE'")
COMMERCE_BALANCE=$("${PSQL[@]}" -c "select quantity from public.commerce_stock where organization_id='$COMMERCE_ORG' and item_id='$COMMERCE_ITEM'")
COMMERCE_REFUND=$("${PSQL[@]}" -c "select paid_at_post from public.commerce_documents where original_id='$COMMERCE_INVOICE'")
[[ "$COMMERCE_RETURNS" = 1 && "$COMMERCE_BALANCE" = 1.0000 && "$COMMERCE_REFUND" = 6.0000 ]]
echo '  credit concurrency: competing collections cannot overpay; competing returns restore stock and refund once'
