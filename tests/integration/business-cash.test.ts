import { randomUUID } from "node:crypto";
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
});

it("splits once, checks the reviewed balance, preserves sales and spends only the reserve", () => {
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
    select 'keep_all', distributed from ${split("1400.02", randomUUID(), current)};
    ${balance("kept")}
    select 'usd', replayed from public.record_business_purchase_fx(gen_random_uuid(), '2026-08-26', 3, 'USD',
      :'cad', '9.20', :'rate', '2026-08-26', :'item');
    select 'converted', reserve::numeric = 1400.02 - (3 * :'cad'::numeric) from public.admin_business_cash();
    reset role;
    select 'profit', gross_profit from public.business_sales where stock_item_id=:'item';
    rollback;
  `);
  expect(result).toMatchObject({
    low: "22023", high: "22023", precision: "22023", split: "7000.01/4000.00", settled: "0.00/4000.00",
    same: "t", conflict: "AP005", stale: "AP050", empty: "22023", history: "Cash Admin/7000.01/1000.00/4000.00",
    purchase_replay: "t", bought: "0.00/2499.97", sale: "f", sold: "1400.02/2499.97", sales_delta: "1400.02",
    replay: "t", after_replay: "1400.02/2499.97", stale_sale: "t", short: "1400.02/0.00",
    keep_all: "0.00", kept: "0.00/1400.02", usd: "f", converted: "t", profit: "400.00",
  });
});
