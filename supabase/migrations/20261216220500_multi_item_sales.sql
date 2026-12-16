-- A receipt's first sale row is its stable ID. Existing single sales are
-- already complete receipts. Only additional lines need a mapping.
create table public.business_sale_items (
  sale_id uuid primary key references public.business_sales(id) on delete restrict,
  receipt_id uuid not null references public.business_sales(id) on delete restrict,
  position integer not null check (position >= 2),
  unique (receipt_id, position),
  check (sale_id <> receipt_id)
);
alter table public.business_sale_items enable row level security;
revoke all on public.business_sale_items from public, anon, authenticated, service_role;
grant select on public.business_sale_items to authenticated, service_role;
create policy business_sale_items_admin_select on public.business_sale_items
  for select to authenticated using ((select public.is_admin()));
create trigger business_sale_items_guard before update or delete on public.business_sale_items
  for each row execute function public.business_records_guard();
create trigger business_sale_items_no_truncate before truncate on public.business_sale_items
  for each statement execute function public.business_records_guard();

-- Keep a single implementation of FIFO, buyer and seller validation,
-- frozen prices and replay comparisons. The existing cash trigger adds
-- each line's revenue within this transaction. No separate receipt credit.
create function public.record_business_sale_items(
  p_idempotency_key uuid, p_sold_on date, p_seller_id uuid, p_items jsonb,
  p_buyer_profile_id uuid default null, p_buyer_name text default null
)
returns table (sale_id uuid, replayed boolean, vials bigint, revenue text, gross_profit text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_receipt uuid;
  v_repeat boolean;
  v_line record;
  v_key uuid;
  v_result record;
  v_items uuid[];
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_idempotency_key is null or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) < 2 then
    raise exception 'a request key and multiple items are required' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) i
    where jsonb_typeof(i->'stock_item_id') is distinct from 'string'
       or jsonb_typeof(i->'quantity') is distinct from 'number'
       or i->>'quantity' !~ '^[0-9]{1,6}$'
       or jsonb_typeof(i->'unit_price') is distinct from 'string'
  ) then
    raise exception 'invalid sale item' using errcode = '22023';
  end if;
  select array_agg(distinct (i->>'stock_item_id')::uuid) into v_items
    from jsonb_array_elements(p_items) i;
  if cardinality(v_items) <> jsonb_array_length(p_items) then
    raise exception 'duplicate stock item' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('business_sale:' || p_idempotency_key::text, 0));
  select s.id into v_receipt from public.business_sales s where s.idempotency_key = p_idempotency_key;
  v_repeat := found;
  if v_repeat then
    if (select count(*) from public.business_sale_items m where m.receipt_id = v_receipt)
        <> cardinality(v_items) - 1 then
      raise exception 'different sale details' using errcode = 'AP005';
    end if;
  else
    -- Acquire every item's lock in the same order even for opposite carts,
    -- before any insert takes the shared cash balance lock.
    perform 1 from public.business_stock_items i where i.id = any(v_items) order by i.id for update;
    -- Freeze the same seller and account names across all lines.
    perform 1 from public.profiles p where p.id in (p_seller_id, p_buyer_profile_id) order by p.id for share;
  end if;

  for v_line in select value as item, ordinality::integer as pos from jsonb_array_elements(p_items) with ordinality
  loop
    if v_line.pos = 1 then
      v_key := p_idempotency_key;
    elsif v_repeat then
      select s.idempotency_key into strict v_key from public.business_sale_items m
      join public.business_sales s on s.id = m.sale_id
      where m.receipt_id = v_receipt and m.position = v_line.pos;
    else
      v_key := gen_random_uuid();
    end if;
    select * into strict v_result from public.record_business_sale(
      v_key, (v_line.item->>'stock_item_id')::uuid, p_sold_on,
      (v_line.item->>'quantity')::integer, v_line.item->>'unit_price',
      v_line.item->'expected_allocation', p_buyer_profile_id, p_buyer_name, p_seller_id
    );
    if v_result.replayed <> v_repeat then
      raise exception 'different sale details' using errcode = 'AP005';
    end if;
    if v_line.pos = 1 then
      v_receipt := v_result.sale_id;
    elsif not v_repeat then
      insert into public.business_sale_items(sale_id, receipt_id, position)
        values (v_result.sale_id, v_receipt, v_line.pos);
    end if;
  end loop;

  return query
    select v_receipt, v_repeat, sum(s.quantity), sum(s.revenue)::text, sum(s.gross_profit)::text
    from public.business_sales s
    where s.id = v_receipt or s.id in (select m.sale_id from public.business_sale_items m where m.receipt_id = v_receipt);
end;
$$;
revoke all on function public.record_business_sale_items(uuid,date,uuid,jsonb,uuid,text) from public, anon;
grant execute on function public.record_business_sale_items(uuid,date,uuid,jsonb,uuid,text) to authenticated;

-- Count distinct receipts but sum every matching line. Filtering to
-- one item still returns that item's vials, revenue and profit.

create or replace function public.admin_business_sales_by_day(p_from date, p_to date)
returns table (day date, sales bigint, vials bigint, revenue text, cost text, gross_profit text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 399 then
    raise exception 'give a range of 1 to 400 days' using errcode = '22023';
  end if;

  return query
    select d.day, coalesce(s.sales, 0)::bigint, coalesce(s.vials, 0)::bigint,
           round(coalesce(s.revenue, 0), 2)::text, round(coalesce(s.cost, 0), 2)::text,
           round(coalesce(s.gross_profit, 0), 2)::text
    from (select g::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
    left join (
      select bs.sold_on, count(distinct coalesce(m.receipt_id, bs.id)) as sales, sum(bs.quantity) as vials, sum(bs.revenue) as revenue,
             sum(bs.cost) as cost, sum(bs.gross_profit) as gross_profit
      from public.business_sales bs
      left join public.business_sale_items m on m.sale_id = bs.id
      where bs.sold_on between p_from and p_to
      group by bs.sold_on
    ) s on s.sold_on = d.day
    order by d.day;
end;
$$;

create or replace function public.admin_business_sales_summary(p_from date, p_to date)
returns table (sales bigint, vials bigint, revenue text, cost text, gross_profit text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'give a range of days' using errcode = '22023';
  end if;

  return query
    select count(distinct coalesce(m.receipt_id, bs.id))::bigint, coalesce(sum(bs.quantity), 0)::bigint,
           round(coalesce(sum(bs.revenue), 0), 2)::text, round(coalesce(sum(bs.cost), 0), 2)::text,
           round(coalesce(sum(bs.gross_profit), 0), 2)::text
    from public.business_sales bs
      left join public.business_sale_items m on m.sale_id = bs.id
    where bs.sold_on between p_from and p_to;
end;
$$;

create or replace function public.admin_business_months(p_from date, p_to date)
returns table (
  month date,
  sales bigint,
  vials bigint,
  revenue text,
  cost text,
  gross_profit text,
  purchases text,
  purchase_orders bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_first date;
  v_last date;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'give a range of months' using errcode = '22023';
  end if;
  v_first := date_trunc('month', p_from::timestamp)::date;
  v_last := date_trunc('month', p_to::timestamp)::date;
  if v_last > (v_first + interval '35 months')::date then
    raise exception 'give a range of 1 to 36 months' using errcode = '22023';
  end if;

  return query
    select m.month, coalesce(s.sales, 0)::bigint, coalesce(s.vials, 0)::bigint,
           round(coalesce(s.revenue, 0), 2)::text, round(coalesce(s.cost, 0), 2)::text,
           round(coalesce(s.gross_profit, 0), 2)::text,
           round(coalesce(b.total, 0), 2)::text, coalesce(b.orders, 0)::bigint
    from (select g::date as month from generate_series(v_first::timestamp, v_last::timestamp, interval '1 month') g) m
    left join (
      select date_trunc('month', bs.sold_on::timestamp)::date as month, count(distinct coalesce(m.receipt_id, bs.id)) as sales, sum(bs.quantity) as vials,
             sum(bs.revenue) as revenue, sum(bs.cost) as cost, sum(bs.gross_profit) as gross_profit
      from public.business_sales bs
      left join public.business_sale_items m on m.sale_id = bs.id
      where bs.sold_on between p_from and p_to
      group by 1
    ) s on s.month = m.month
    left join (
      select date_trunc('month', bp.received_on::timestamp)::date as month, count(*) as orders, sum(bp.total_cost) as total
      from public.business_purchases bp
      where bp.received_on between p_from and p_to
      group by 1
    ) b on b.month = m.month
    order by m.month;
end;
$$;

create or replace function public.admin_business_seller_totals(
  p_from date default null,
  p_to date default null,
  p_stock_item_id uuid default null
)
returns table (
  seller_key uuid,
  seller_id uuid,
  seller_name text,
  seller_email text,
  sales bigint,
  vials bigint,
  revenue text,
  cost text,
  gross_profit text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return query
    select coalesce(t.seller_id, '00000000-0000-0000-0000-000000000000'::uuid), t.seller_id,
           coalesce(left(public.trim_whitespace(pr.name), 120), t.last_name), pr.email,
           t.sales, t.vials, t.revenue::text, t.cost::text, t.gross_profit::text
    from (
      select s.seller_id, count(distinct coalesce(m.receipt_id, s.id))::bigint as sales, sum(s.quantity)::bigint as vials,
             sum(s.revenue) as revenue, sum(s.cost) as cost, sum(s.gross_profit) as gross_profit,
             (array_agg(s.seller_name order by s.recorded_at desc))[1] as last_name
      from public.business_sales s
      left join public.business_sale_items m on m.sale_id = s.id
      where (p_from is null or s.sold_on >= p_from)
        and (p_to is null or s.sold_on <= p_to)
        and (p_stock_item_id is null or s.stock_item_id = p_stock_item_id)
      group by s.seller_id
    ) t
    left join public.profiles pr on pr.id = t.seller_id;
end;
$$;

create or replace function public.admin_business_outside_buyers(p_search text default null)
returns table (buyer_name text, sales bigint, vials bigint, revenue text, last_sold date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := lower(coalesce(public.trim_whitespace(p_search), ''));
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return query
    select s.buyer_name, count(distinct coalesce(m.receipt_id, s.id))::bigint, sum(s.quantity)::bigint, sum(s.revenue)::text, max(s.sold_on)
    from public.business_sales s
      left join public.business_sale_items m on m.sale_id = s.id
    where s.buyer_type = 'outside'
      and (v_search = '' or strpos(lower(s.buyer_name), v_search) > 0)
    group by s.buyer_name;
end;
$$;

create or replace function public.link_business_sale(p_sale_id uuid, p_buyer_profile_id uuid, p_same_name boolean default false)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sale public.business_sales;
  v_name text;
  v_id uuid;
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_sale_id is null or p_buyer_profile_id is null then
    raise exception 'sale and account required' using errcode = '22023';
  end if;

  -- A link from any item's history targets its whole receipt.
  -- Serialize overlapping same-name and individual links in one order.
  perform pg_advisory_xact_lock(hashtextextended('business_sale_links', 0));
  select coalesce((select m.receipt_id from public.business_sale_items m where m.sale_id = p_sale_id), p_sale_id)
    into p_sale_id;

  -- Serializes links of this sale: a second request waits, then sees it linked.
  select * into v_sale from public.business_sales s where s.id = p_sale_id for update;
  if not found then
    raise exception 'unknown sale' using errcode = 'AP030';
  end if;
  if v_sale.buyer_type <> 'outside' then
    if v_sale.linked_at is not null and v_sale.buyer_profile_id = p_buyer_profile_id then
      return 0;
    end if;
    raise exception 'only an outside buyer''s sale can be linked' using errcode = 'AP030';
  end if;

  select left(public.trim_whitespace(pr.name), 120) into v_name
  from public.profiles pr where pr.id = p_buyer_profile_id and pr.role in ('researcher', 'admin');
  if not found then
    raise exception 'unknown account' using errcode = 'AP004';
  end if;

  for v_id in
    select s.id from public.business_sales s
    where s.id = p_sale_id
       or s.id in (select m.sale_id from public.business_sale_items m where m.receipt_id = p_sale_id)
       or (coalesce(p_same_name, false) and s.buyer_type = 'outside' and s.buyer_name = v_sale.buyer_name)
    order by s.id
    for update
  loop
    perform set_config('app.business_sale_link', v_id::text, true);
    update public.business_sales s
    set buyer_type = 'account',
        buyer_profile_id = p_buyer_profile_id,
        buyer_name = v_name,
        original_buyer_name = s.buyer_name,
        linked_at = now(),
        linked_by = (select auth.uid())
    where s.id = v_id and s.buyer_type = 'outside';
    if found and not exists (select 1 from public.business_sale_items m where m.sale_id = v_id) then
      v_count := v_count + 1;
    end if;
  end loop;
  perform set_config('app.business_sale_link', '', true);
  return v_count;
end;
$$;

drop function public.admin_business_ledger_sales(date, date, uuid, uuid);
create function public.admin_business_ledger_sales(
  p_from date,
  p_to date,
  p_seller uuid default null,
  p_stock_item_id uuid default null
)
returns table (
  sort_key text,
  sale_id uuid,
  sold_on date,
  recorded_at timestamptz,
  stock_item_id uuid,
  peptide_name text,
  strength_mg text,
  quantity integer,
  unit_price text,
  revenue text,
  cost text,
  gross_profit text,
  seller_id uuid,
  seller_name text,
  buyer_type text,
  buyer_profile_id uuid,
  buyer_name text,
  original_buyer_name text,
  receipt_id uuid,
  line_position integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'give a range of days' using errcode = '22023';
  end if;

  return query
    select s.sold_on::text || ' ' || to_char(s.recorded_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') || ' ' || s.id::text,
           s.id, s.sold_on, s.recorded_at, s.stock_item_id, p.name, i.strength_mg::text,
           s.quantity, s.unit_price::text, s.revenue::text, s.cost::text, s.gross_profit::text,
           s.seller_id, s.seller_name, s.buyer_type::text, s.buyer_profile_id, s.buyer_name, s.original_buyer_name,
           coalesce(m.receipt_id, s.id), coalesce(m.position, 1)
    from public.business_sales s
    left join public.business_sale_items m on m.sale_id = s.id
    join public.business_stock_items i on i.id = s.stock_item_id
    join public.peptides p on p.id = i.peptide_id
    where s.sold_on between p_from and p_to
      and (p_seller is null
           or (p_seller = '00000000-0000-0000-0000-000000000000'::uuid and s.seller_id is null)
           or s.seller_id = p_seller)
      and (p_stock_item_id is null or s.stock_item_id = p_stock_item_id);
end;
$$;
revoke all on function public.admin_business_ledger_sales(date, date, uuid, uuid) from public, anon;
grant execute on function public.admin_business_ledger_sales(date, date, uuid, uuid) to authenticated;

drop function public.admin_business_ledger_month_items(text, date, date, uuid, uuid);
create function public.admin_business_ledger_month_items(
  p_kind text,
  p_from date,
  p_to date,
  p_seller uuid default null,
  p_stock_item_id uuid default null
)
returns table (
  row_key text,
  month date,
  stock_item_id uuid,
  peptide_name text,
  strength_mg text,
  entries bigint,
  vials bigint,
  revenue text,
  cost text,
  gross_profit text,
  total text,
  supplier_count bigint,
  supplier text,
  no_supplier bigint,
  receipt_entries bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('sales', 'purchases') then
    raise exception 'kind must be sales or purchases' using errcode = '22023';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'give a range of days' using errcode = '22023';
  end if;

  if p_kind = 'sales' then
    return query
      select to_char(t.month, 'YYYY-MM') || ' ' || t.item::text, t.month, t.item, p.name, i.strength_mg::text,
             t.entries, t.vials, t.revenue::text, t.cost::text, t.gross_profit::text,
             null::text, null::bigint, null::text, null::bigint, t.receipt_entries
      from (
        select date_trunc('month', s.sold_on::timestamp)::date as month, s.stock_item_id as item,
               -- In the monthly total count only receipt heads unless
               -- the view is restricted to a single stock item.
               count(*) filter (where p_stock_item_id is not null or m.sale_id is null) as receipt_entries,
               count(*)::bigint as entries, sum(s.quantity)::bigint as vials,
               sum(s.revenue) as revenue, sum(s.cost) as cost, sum(s.gross_profit) as gross_profit
        from public.business_sales s
        left join public.business_sale_items m on m.sale_id = s.id
        where s.sold_on between p_from and p_to
          and (p_seller is null
               or (p_seller = '00000000-0000-0000-0000-000000000000'::uuid and s.seller_id is null)
               or s.seller_id = p_seller)
          and (p_stock_item_id is null or s.stock_item_id = p_stock_item_id)
        group by 1, 2
      ) t
      join public.business_stock_items i on i.id = t.item
      join public.peptides p on p.id = i.peptide_id;
  else
    return query
      select to_char(t.month, 'YYYY-MM') || ' ' || t.item::text, t.month, t.item, p.name, i.strength_mg::text,
             t.entries, t.vials, null::text, null::text, null::text, t.total::text,
             t.supplier_count, case when t.supplier_count = 1 then t.supplier end, t.no_supplier, t.entries
      from (
        select date_trunc('month', bp.received_on::timestamp)::date as month, bp.stock_item_id as item,
               count(*)::bigint as entries, sum(bp.quantity)::bigint as vials, sum(bp.total_cost) as total,
               count(distinct public.library_name_key(bp.supplier))::bigint as supplier_count,
               (array_agg(bp.supplier order by bp.recorded_order desc) filter (where bp.supplier is not null))[1] as supplier,
               count(*) filter (where bp.supplier is null)::bigint as no_supplier
        from public.business_purchases bp
        where bp.received_on between p_from and p_to
          and (p_stock_item_id is null or bp.stock_item_id = p_stock_item_id)
        group by 1, 2
      ) t
      join public.business_stock_items i on i.id = t.item
      join public.peptides p on p.id = i.peptide_id;
  end if;
end;
$$;
revoke all on function public.admin_business_ledger_month_items(text, date, date, uuid, uuid) from public, anon;
grant execute on function public.admin_business_ledger_month_items(text, date, date, uuid, uuid) to authenticated;
