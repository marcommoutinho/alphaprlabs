import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { loadCash, redistributions } from "@/lib/business/cash-service";
import { anonClient, ensureAccount, signedInClient, uniqueEmail } from "../support/local-supabase";
import { psql } from "../support/psql";
import { previewedLotsSql } from "../support/sales";

const email = uniqueEmail("cash");
const member = uniqueEmail("cash-researcher");
let admin: string;
beforeAll(async () => {
  admin = await ensureAccount({ email, name: "Cash Admin", role: "admin" });
  await ensureAccount({ email: member, name: "Researcher", role: "researcher" });
});

it("restricts reads and recording to admins and prevents direct edits even for admins", async () => {
  const db = await signedInClient(email);
  const balance = await loadCash(db);
  expect(balance.revision).toBeTruthy();
  expect(await redistributions(db, { from: "1900-01-01", to: "1900-01-01" })).toEqual([]);
  for (const client of [anonClient(), await signedInClient(member)]) {
    expect((await client.rpc("admin_business_cash")).error?.code).toBe("42501");
    expect((await client.rpc("admin_business_redistributions", { p_from: "2000-01-01", p_to: "2100-01-01" })).error?.code).toBe("42501");
    expect((await client.rpc("record_business_redistribution", {
      p_request_key: randomUUID(), p_revision: balance.revision, p_final_reserve: "0",
    })).error?.code).toBe("42501");
  }
  expect((await db.from("business_cash").select("*")).error?.code).toBe("42501");
  expect((await db.from("business_redistributions").select("*")).error?.code).toBe("42501");
  expect((await db.from("business_cash_opening").select("*")).error?.code).toBe("42501");
  expect((await db.from("business_cash_opening").insert({
    first_request_key: randomUUID(), opening_reserve: 1, retained_from_sales: 0,
  })).error?.code).toBe("42501");
});

it("corrects the first split once and applies the next purchase against the outside reserve", () => {
  // An isolated ledger so the test can start with one split even after
  // other suites have added thousands of purchases to the local database.
  const migrations = [
    "20261216180000_business_cash", "20261216202500_reconcile_business_cash", "20261216213500_business_opening_reserve",
  ].map((name) => readFileSync(`supabase/migrations/${name}.sql`, "utf8")
    .replace(/public\.(?!profiles|business_records_guard|is_admin)/g, "opening_test.")).join("\n");
  const key = randomUUID();
  const insert = `insert into opening_test.business_cash_opening
    (first_request_key, opening_reserve, retained_from_sales) values ('${key}', 5000, 0)`;
  const result = psql(`
    begin;
    create schema opening_test;
    create table opening_test.business_purchases (recorded_at timestamptz default clock_timestamp(), total_cost numeric(14,2));
    create table opening_test.business_sales (revenue numeric(14,2));
    insert into opening_test.business_sales values (12000);
    ${migrations}
    set local "request.jwt.claims" to '{"sub":"${admin}","role":"authenticated"}';
    select 'original', distributed from opening_test.record_business_redistribution(
      '${key}', (select revision from opening_test.admin_business_cash()), '12000');
    select revision as old from opening_test.admin_business_cash() \\gset
    ${insert};
    select 'corrected', collected || '/' || reserve || '/' || all_time_sales from opening_test.admin_business_cash();
    select 'revision', revision <> :'old'::uuid from opening_test.admin_business_cash();
    select 'ledger', string_agg(distributed || '/' || previous_reserve || '/' || final_reserve, ',')
      from opening_test.admin_business_redistributions(current_date-1, current_date+1);
    select 'original_kept', final_reserve from opening_test.business_redistributions where request_key = '${key}';
    do $$ begin ${insert}; raise exception 'accepted twice'; exception when unique_violation then null; end $$;
    insert into opening_test.business_purchases (total_cost) values (1234.56);
    select 'after_purchase', collected || '/' || reserve from opening_test.admin_business_cash();
    insert into opening_test.business_sales values (50);
    select 'next_split', distributed from opening_test.record_business_redistribution(
      gen_random_uuid(), (select revision from opening_test.admin_business_cash()), '3765.44');
    rollback;
  `);
  expect(result).toMatchObject({
    original: "0.00", corrected: "0.00/5000.00/12000.00", revision: "t",
    ledger: "12000.00/5000.00/5000.00", original_kept: "12000.00", after_purchase: "0.00/3765.44", next_split: "50.00",
  });
});

it("reconciles all recorded revenue once while preserving reserves, payouts and post-launch costs", () => {
  const migration = readFileSync("supabase/migrations/20261216202500_reconcile_business_cash.sql", "utf8");
  const result = psql(`
    begin;
    select coalesce(sum(revenue), 0) as sales from public.business_sales \\gset
    select coalesce(sum(distributed), 0) as paid from public.business_redistributions \\gset
    update public.business_cash set collected=0, reserve=0, opened_at=clock_timestamp();
    ${migration}
    select 'opened', collected = :sales - :paid from public.business_cash;
    insert into public.business_redistributions
      (request_key, previous_revision, collected, previous_reserve, final_reserve, recorded_by)
      values (gen_random_uuid(), gen_random_uuid(), 123.45, 0, 23.45, '${admin}');
    update public.business_cash set collected=15, reserve=23.45, opened_at='2000-01-01';
    select coalesce(sum(total_cost), 0) as spent from public.business_purchases where recorded_at >= '2000-01-01' \\gset
    select revision as old_revision from public.business_cash \\gset
    ${migration}
    select 'reconciled', collected = :sales - :paid - 123.45 - :spent and reserve = 23.45
      and revision <> :'old_revision'::uuid from public.business_cash;
    select collected as reconciled from public.business_cash \\gset
    ${migration}
    select 'once', collected = :reconciled and reserve = 23.45 from public.business_cash;
    rollback;
  `);
  expect(result).toMatchObject({ opened: "t", reconciled: "t", once: "t" });
});

it("splits once, preserves sales and debits purchases against reserve then cash", () => {
  // All changes to the shared balance and stock roll back together.
  const key = randomUUID();
  const revision = randomUUID();
  const purchase = randomUUID();
  const initial = `'${revision}'`;
  const attempt = (label: string, call: string) => `
    do $$ begin
      perform ${call};
      raise exception 'expected refusal';
    exception when sqlstate 'AP005' or sqlstate 'AP050' or sqlstate '22023' then
      perform set_config('cash.${label}', sqlstate, true);
    end $$;
    select '${label}', current_setting('cash.${label}');`;
  const split = (target: string, id = key, rev = initial) =>
    `public.record_business_redistribution('${id}', ${rev}, '${target}')`;
  const current = "(select revision from public.admin_business_cash())";
  const balance = (label: string) => `select '${label}', collected || '/' || reserve from public.admin_business_cash();`;
  const result = psql(`
    begin;
    update public.business_cash set collected=10000.01, reserve=1000, revision=${initial};
    insert into public.fx_rates (rate_date, usd_cad) values ('2026-08-26', 1.3876) on conflict do nothing;
    select usd_cad as rate, round(usd_cad * 9.20, 2) as cad from public.fx_rates where rate_date='2026-08-26' \\gset
    insert into public.peptides (name,information,available) values ('Cash ${key}', 'Fixture', true) returning id as peptide \\gset
    set local role authenticated;
    set local "request.jwt.claims" to '{"sub":"${admin}","role":"authenticated"}';
    select all_time_sales as sales from public.admin_business_cash() \\gset
    ${attempt("low", split("999.99"))}
    ${attempt("high", split("11000.02"))}
    ${attempt("precision", split("4000.001"))}
    select 'split', distributed || '/' || final_reserve from ${split("4000")};
    ${balance("settled")}
    select 'same', all_time_sales = :'sales' from public.admin_business_cash();
    ${attempt("conflict", split("5000"))}
    ${attempt("stale", split("4000", randomUUID()))}
    ${attempt("empty", split("4000", randomUUID(), current))}
    select 'history', recorded_by_name || '/' || distributed || '/' || previous_reserve || '/' || final_reserve
      from public.admin_business_redistributions(current_date-1, current_date+1) where request_key='${key}';
    select stock_item_id as item from public.record_business_purchase('${purchase}','2026-08-01',3,'500.01',null,:'peptide','10') \\gset
    select 'purchase_replay', replayed from public.record_business_purchase('${purchase}','2026-08-01',3,'500.01',null,:'peptide','10');
    ${balance("bought")}
    select revision as pre_sale from public.admin_business_cash() \\gset
    select 'sale', replayed from public.record_business_sale(gen_random_uuid(), :'item', '2026-08-02', 2, '700.01',
      ${previewedLotsSql(":'item'", "2")}, null, 'Test buyer', '${admin}');
    ${balance("sold")}
    select 'sales_delta', all_time_sales::numeric - :'sales'::numeric from public.admin_business_cash();
    select 'replay', replayed from ${split("4000.00")};
    ${balance("after_replay")}
    select 'stale_sale', revision <> :'pre_sale'::uuid from public.admin_business_cash();
    select 'purchase', replayed from public.record_business_purchase(gen_random_uuid(),'2026-08-03',1,'3000',:'item');
    ${balance("short")}
    select 'keep_all', distributed from ${split("899.99", randomUUID(), current)};
    ${balance("kept")}
    select 'usd', replayed from public.record_business_purchase_fx(gen_random_uuid(), '2026-08-26', 3, 'USD',
      :'cad', '9.20', :'rate', '2026-08-26', :'item');
    select 'converted', reserve::numeric = 899.99 - (3 * :'cad'::numeric) from public.admin_business_cash();
    select 'over', replayed from public.record_business_purchase(gen_random_uuid(),'2026-08-28',1,'900',:'item');
    select 'deficit', collected::numeric = -0.01 - (3 * :'cad'::numeric) and reserve::numeric = 0 from public.admin_business_cash();
    ${attempt("negative", split("0", randomUUID(), current))}
    reset role;
    select 'profit', gross_profit from public.business_sales where stock_item_id=:'item';
    rollback;
  `);
  expect(result).toMatchObject({
    low: "22023", high: "22023", precision: "22023", split: "7000.01/4000.00", settled: "0.00/4000.00",
    same: "t", conflict: "AP005", stale: "AP050", empty: "22023", history: "Cash Admin/7000.01/1000.00/4000.00",
    purchase_replay: "t", bought: "0.00/2499.97", sale: "f", sold: "1400.02/2499.97", sales_delta: "1400.02",
    replay: "t", after_replay: "1400.02/2499.97", stale_sale: "t", short: "899.99/0.00",
    keep_all: "0.00", kept: "0.00/899.99", usd: "f", converted: "t", deficit: "t", negative: "22023", profit: "400.00",
  });
});

it("credits a multi-item sale exactly once and leaves reserve and cash untouched on a failed line", () => {
  const key = randomUUID();
  const result = psql(`
    begin;
    insert into public.peptides(name, information, available) values ('Receipt ${key}', 'Fixture', true) returning id as peptide \\gset
    update public.business_cash set collected = 0, reserve = 100;
    set local role authenticated;
    set local "request.jwt.claims" to '{"sub":"${admin}","role":"authenticated"}';
    select stock_item_id as a from public.record_business_purchase(gen_random_uuid(), '2026-08-01', 3, '5', null, :'peptide', '10') \\gset
    select stock_item_id as b from public.record_business_purchase(gen_random_uuid(), '2026-08-01', 2, '10', null, :'peptide', '20') \\gset
    select jsonb_build_array(
      jsonb_build_object('stock_item_id', :'a'::uuid, 'quantity', 2, 'unit_price', '12.15', 'expected_allocation', ${previewedLotsSql(":'a'", "2")}),
      jsonb_build_object('stock_item_id', :'b'::uuid, 'quantity', 1, 'unit_price', '40', 'expected_allocation', ${previewedLotsSql(":'b'", "1")})
    ) as items \\gset
    select set_config('test.items', :'items', true) as ignored \\gset
    do $$ begin
      perform public.record_business_sale_items('${key}', '2026-08-02', '${admin}',
        jsonb_set(current_setting('test.items')::jsonb, '{1,quantity}', '3'), null, 'Test');
      raise exception 'accepted a short line';
    exception when sqlstate 'AP001' then null; end $$;
    select 'failed', collected || '/' || reserve from public.admin_business_cash();
    select 'record', replayed from public.record_business_sale_items('${key}', '2026-08-02', '${admin}', :'items', null, 'Test');
    select 'retry', replayed from public.record_business_sale_items('${key}', '2026-08-02', '${admin}', :'items', null, 'Test');
    select 'after', collected || '/' || reserve from public.admin_business_cash();
    rollback;
  `);
  expect(result).toMatchObject({ failed: "0.00/65.00", record: "f", retry: "t", after: "64.30/65.00" });
});
