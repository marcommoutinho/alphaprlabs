-- Owner-only correction for an opening split recorded before the outside
-- reserve was known. Keep the original receipt and the correction immutable.
-- No live balances or production identifiers belong in this migration.
create table public.business_cash_opening (
  singleton boolean primary key default true check (singleton),
  first_request_key uuid not null unique references public.business_redistributions(request_key),
  opening_reserve numeric(20,2) not null check (opening_reserve > 0),
  retained_from_sales numeric(20,2) not null check (retained_from_sales >= 0),
  recorded_at timestamptz not null default clock_timestamp()
);
alter table public.business_cash_opening enable row level security;
revoke all on public.business_cash_opening from public, anon, authenticated, service_role;

-- Apply only before any purchases or further splits. Later sales may have
-- arrived and must stay in collected cash. Invalidate any pending reviews.
create function public.apply_business_cash_opening()
returns trigger language plpgsql set search_path = '' as $$
declare
  b public.business_cash;
  r public.business_redistributions;
begin
  select * into strict b from public.business_cash where singleton for update;
  select * into strict r from public.business_redistributions where request_key = new.first_request_key;
  if r.previous_reserve <> 0 or b.reserve <> r.final_reserve
     or new.retained_from_sales > r.collected
     or exists (select 1 from public.business_redistributions where request_key <> r.request_key)
     or exists (select 1 from public.business_purchases where recorded_at >= b.opened_at)
     or b.collected + r.collected <> (select coalesce(sum(revenue), 0) from public.business_sales) then
    raise exception 'Opening split no longer matches the cash ledger' using errcode = 'AP050';
  end if;
  update public.business_cash
    set reserve = new.opening_reserve + new.retained_from_sales, revision = gen_random_uuid()
    where singleton;
  return new;
end;
$$;
revoke all on function public.apply_business_cash_opening() from public, anon, authenticated, service_role;
create trigger apply_business_cash_opening after insert on public.business_cash_opening
  for each row execute function public.apply_business_cash_opening();
create trigger business_cash_opening_guard before update or delete on public.business_cash_opening
  for each row execute function public.business_records_guard();
create trigger business_cash_opening_no_truncate before truncate on public.business_cash_opening
  for each statement execute function public.business_records_guard();

-- The corrected opening split replaces the displayed amounts for that
-- receipt only. Keep its original date, admin and key. Later splits already
-- include any remaining opening funds in their previous reserve.
create or replace function public.admin_business_redistributions(p_from date, p_to date)
returns table (request_key uuid, recorded_at timestamptz, recorded_by_name text,
               collected text, previous_reserve text, final_reserve text, distributed text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admin required' using errcode = '42501'; end if;
  return query
    select r.request_key, r.recorded_at, p.name, r.collected::text,
           coalesce(o.opening_reserve, r.previous_reserve)::text,
           coalesce(o.opening_reserve + o.retained_from_sales, r.final_reserve)::text,
           coalesce(r.collected - o.retained_from_sales, r.distributed)::text
    from public.business_redistributions r
    join public.profiles p on p.id = r.recorded_by
    left join public.business_cash_opening o on o.first_request_key = r.request_key
    where r.recorded_at >= p_from::timestamp at time zone 'America/Toronto'
      and r.recorded_at < (p_to + 1)::timestamp at time zone 'America/Toronto';
end;
$$;
