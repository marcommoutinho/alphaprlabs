-- One shared CAD pool. This is a cutover, not a ledger reconstruction:
-- existing transactions remain in sales/profit reports and are never replayed.
-- All changes serialize on one row, inside the original inventory transaction.
create table public.business_cash (
  singleton boolean primary key default true check (singleton),
  revision uuid not null default gen_random_uuid(),
  collected numeric(20,2) not null default 0 check (collected >= 0),
  reserve numeric(20,2) not null default 0 check (reserve >= 0),
  opened_at timestamptz not null default clock_timestamp()
);

create table public.business_redistributions (
  request_key uuid primary key,
  previous_revision uuid not null unique,
  collected numeric(20,2) not null check (collected > 0),
  previous_reserve numeric(20,2) not null check (previous_reserve >= 0),
  final_reserve numeric(20,2) not null,
  distributed numeric(20,2) generated always as
    (previous_reserve + collected - final_reserve) stored,
  recorded_by uuid not null references public.profiles (id),
  recorded_at timestamptz not null default clock_timestamp(),
  check (final_reserve between previous_reserve and previous_reserve + collected)
);
create index business_redistributions_by_time on public.business_redistributions (recorded_at desc);
alter table public.business_cash enable row level security;
alter table public.business_redistributions enable row level security;
revoke all on public.business_cash, public.business_redistributions from public, anon, authenticated, service_role;
create trigger business_redistributions_guard before update or delete on public.business_redistributions
  for each row execute function public.business_records_guard();
create trigger business_redistributions_no_truncate before truncate on public.business_redistributions
  for each statement execute function public.business_records_guard();

-- AFTER INSERT reads generated total_cost (already converted to CAD). An
-- idempotent replay or a buyer link never inserts a second row. Backdated
-- entries affect cash when recorded, without reopening a settled period.
create function public.apply_business_cash_entry()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'business_sales' then
    update public.business_cash
      set collected = collected + new.revenue, revision = gen_random_uuid()
      where singleton;
  else
    -- Purchases beyond the reserve are funded separately. The full cost
    -- stays in inventory / reporting without reducing unsettled receipts.
    update public.business_cash
      set reserve = greatest(reserve - new.total_cost, 0),
          revision = gen_random_uuid()
      where singleton;
  end if;
  if not found then raise exception 'missing cash balance'; end if;
  return new;
end;
$$;
revoke all on function public.apply_business_cash_entry() from public, anon, authenticated, service_role;
-- CREATE TRIGGER locks both source tables against writes until commit.
create trigger business_sales_cash after insert on public.business_sales
  for each row execute function public.apply_business_cash_entry();
create trigger business_purchases_cash after insert on public.business_purchases
  for each row execute function public.apply_business_cash_entry();
insert into public.business_cash default values;

create function public.admin_business_cash()
returns table (revision uuid, collected text, reserve text, all_time_sales text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admin required' using errcode = '42501'; end if;
  return query
    select b.revision, b.collected::text, b.reserve::text,
           (select coalesce(sum(s.revenue), 0)::text from public.business_sales s)
    from public.business_cash b where b.singleton;
end;
$$;

create function public.admin_business_redistributions(p_from date, p_to date)
returns table (request_key uuid, recorded_at timestamptz, recorded_by_name text,
               collected text, previous_reserve text, final_reserve text, distributed text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admin required' using errcode = '42501'; end if;
  return query
    select r.request_key, r.recorded_at, p.name, r.collected::text, r.previous_reserve::text,
           r.final_reserve::text, r.distributed::text
    from public.business_redistributions r join public.profiles p on p.id = r.recorded_by
    where r.recorded_at >= p_from::timestamp at time zone 'America/Toronto'
      and r.recorded_at < (p_to + 1)::timestamp at time zone 'America/Toronto';
end;
$$;

-- The client chooses only the final reserve. All cash amounts and the
-- recording admin come from the locked balance and authenticated session.
create function public.record_business_redistribution(p_request_key uuid, p_revision uuid, p_final_reserve text)
returns table (distributed text, final_reserve text, replayed boolean)
language plpgsql security definer set search_path = '' as $$
declare
  b public.business_cash;
  r public.business_redistributions;
  target numeric;
begin
  if not public.is_admin() then raise exception 'admin required' using errcode = '42501'; end if;
  if p_request_key is null or p_revision is null or p_final_reserve is null
     or p_final_reserve !~ '^[0-9]{1,18}([.][0-9]{1,2})?$' then
    raise exception 'invalid cash request' using errcode = '22023';
  end if;
  target := p_final_reserve::numeric;
  select * into strict b from public.business_cash where singleton for update;
  select * into r from public.business_redistributions where request_key = p_request_key;
  if found then
    if (r.recorded_by,r.previous_revision,r.final_reserve) is distinct from (auth.uid(),p_revision,target) then
      raise exception 'request key already used' using errcode = 'AP005';
    end if;
    return query select r.distributed::text, r.final_reserve::text, true;
    return;
  end if;
  if p_revision <> b.revision then
    raise exception 'cash changed' using errcode = 'AP050';
  end if;
  if b.collected <= 0 or target < b.reserve or target > b.reserve + b.collected then
    raise exception 'reserve outside available balance' using errcode = '22023';
  end if;
  insert into public.business_redistributions
    (request_key, previous_revision, collected, previous_reserve, final_reserve, recorded_by)
    values (p_request_key, b.revision, b.collected, b.reserve, target, auth.uid())
    returning * into r;
  update public.business_cash set collected = 0, reserve = target, revision = gen_random_uuid() where singleton;
  return query select r.distributed::text, r.final_reserve::text, false;
end;
$$;

revoke all on function public.admin_business_cash(), public.admin_business_redistributions(date,date),
  public.record_business_redistribution(uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.admin_business_cash(), public.admin_business_redistributions(date,date),
  public.record_business_redistribution(uuid,uuid,text) to authenticated;
