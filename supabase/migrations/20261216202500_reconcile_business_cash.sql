-- Count all recorded sales at launch. Starting with the original cash
-- cutover, purchases use the reserve first, then collected cash. A deficit
-- carries forward until later sales cover it. Only a positive balance can
-- be redistributed (record_business_redistribution already enforces this).
do $migration$
begin
  -- Finish in-flight purchases under the old trigger before reconciling.
  -- The balance lock also serializes the correction with redistributions.
  perform set_config('lock_timeout', '5s', true);
  lock table public.business_purchases in share row exclusive mode;
  alter table public.business_cash drop constraint if exists business_cash_collected_check;

  create or replace function public.apply_business_cash_entry()
  returns trigger language plpgsql security definer set search_path = '' as $entry$
  begin
    if tg_table_name = 'business_sales' then
      update public.business_cash
        set collected = collected + new.revenue, revision = gen_random_uuid()
        where singleton;
    else
      -- Both expressions read the reserve before this purchase. total_cost
      -- is the generated CAD total, including conversion for USD purchases.
      update public.business_cash
        set collected = collected - greatest(new.total_cost - reserve, 0),
            reserve = greatest(reserve - new.total_cost, 0),
            revision = gen_random_uuid()
        where singleton;
    end if;
    if not found then raise exception 'missing cash balance'; end if;
    return new;
  end;
  $entry$;

  -- Assign the reconciled total instead of adding historical revenue. This
  -- includes sales already credited exactly once. Distributed receipts have
  -- left the pool, and the remaining reserve is already set aside. Purchase
  -- dates can be backdated, so use the original recording timestamp.
  update public.business_cash b
    set collected = (select coalesce(sum(revenue), 0) from public.business_sales)
                  - (select coalesce(sum(distributed), 0) from public.business_redistributions)
                  - (select coalesce(sum(total_cost), 0) from public.business_purchases
                       where recorded_at >= b.opened_at)
                  - b.reserve,
        revision = gen_random_uuid()
    where singleton;
  if not found then raise exception 'missing cash balance'; end if;
end;
$migration$;
