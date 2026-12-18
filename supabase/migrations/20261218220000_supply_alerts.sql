-- The in-app lead is private to the researcher. A missing row means seven days.
create table public.supply_alert_preferences (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  lead_days integer not null default 7 check (lead_days between 1 and 60)
);
alter table public.supply_alert_preferences enable row level security;
revoke all on public.supply_alert_preferences from public, anon, authenticated;
grant select, insert, update on public.supply_alert_preferences to authenticated;
grant select on public.supply_alert_preferences to service_role;
create policy supply_alert_preferences_own on public.supply_alert_preferences for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_acknowledged_researcher()))
  with check (owner_id = (select auth.uid()) and (select public.is_acknowledged_researcher()));

-- A row is a device's explicit opt-in. Shared browser transport, separate
-- subscriptions: a supply-only phone is never a candidate for dose pushes.
-- sent_keys holds only opaque hashes for unresolved shortages on this device.
create table public.supply_alert_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  device_id uuid not null,
  endpoint text not null unique check (public.is_canonical_push_endpoint(endpoint)),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]+={0,2}$' and char_length(p256dh) <= 256),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]+={0,2}$' and char_length(auth) <= 256),
  sent_keys text[] not null default '{}',
  lease_token uuid,
  next_check_at timestamptz not null default now(),
  unique (owner_id, device_id)
);
create index supply_alert_next_check on public.supply_alert_devices(next_check_at, id);
alter table public.supply_alert_devices enable row level security;
revoke all on public.supply_alert_devices from public, anon, authenticated;
grant select (owner_id, device_id) on public.supply_alert_devices to authenticated;
grant select, update, delete on public.supply_alert_devices to service_role;
create policy supply_alert_devices_own on public.supply_alert_devices for select to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_acknowledged_researcher()));

-- Only an explicit turn_on creates a row. A background sync after opt-out or
-- sign-out never restores it. Use the same per-device lock as sign-out.
create function public.set_supply_alert_device(
  p_mode text, p_device_id uuid, p_endpoint text default null, p_p256dh text default null, p_auth text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if p_device_id is null or not public.has_research_access() then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('push_device:' || v_uid::text || ':' || p_device_id::text, 0));
  if p_mode = 'off' then
    delete from public.supply_alert_devices d
      where d.owner_id = v_uid and (d.device_id = p_device_id or d.endpoint = p_endpoint);
    return true;
  end if;
  if not public.is_acknowledged_researcher() or not public.is_canonical_push_endpoint(p_endpoint)
    or p_endpoint is null or p_auth is null or p_p256dh is null then return false; end if;

  -- Do not change another account's dose registration on a shared phone.
  if exists (select 1 from public.push_subscriptions p where p.endpoint = p_endpoint
    and p.disabled_at is null and p.profile_id <> v_uid) then return false; end if;
  if p_mode = 'sync' then
    update public.supply_alert_devices d
      set endpoint = p_endpoint, p256dh = p_p256dh, auth = p_auth
      where d.owner_id = v_uid and d.device_id = p_device_id;
    return found;
  elsif p_mode = 'turn_on' then
    -- A shared endpoint can move only with proof of the same browser keys.
    delete from public.supply_alert_devices d where d.endpoint = p_endpoint
      and d.p256dh = p_p256dh and d.auth = p_auth
      and (d.owner_id <> v_uid or d.device_id <> p_device_id);
    insert into public.supply_alert_devices(owner_id,device_id,endpoint,p256dh,auth)
      values(v_uid,p_device_id,p_endpoint,p_p256dh,p_auth)
      on conflict (owner_id,device_id) do update set endpoint = excluded.endpoint,
        p256dh = excluded.p256dh, auth = excluded.auth;
    return true;
  end if;
  return false;
exception when unique_violation then return false;
end;
$$;
revoke all on function public.set_supply_alert_device(text,uuid,text,text,text) from public, anon;
grant execute on function public.set_supply_alert_device(text,uuid,text,text,text) to authenticated;

-- Sign-out revokes both grants atomically. Turning off dose reminders alone
-- still only affects dose reminders (same contract as 20260926120000).
create or replace function public.disable_push_subscription(
  p_reason text, p_device_id uuid, p_endpoint text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if p_reason is null or p_reason not in ('turned_off', 'signed_out') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  if p_device_id is null then
    raise exception 'device id required' using errcode = '22023';
  end if;
  if not public.has_research_access() then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('push_device:' || v_uid::text || ':' || p_device_id::text, 0));
  if p_reason = 'signed_out' then
    delete from public.supply_alert_devices d
      where d.owner_id = v_uid and (d.device_id = p_device_id or d.endpoint = p_endpoint);
  end if;
  insert into public.push_device_off as o (profile_id, device_id, reason)
  values (v_uid, p_device_id, p_reason)
  on conflict (profile_id, device_id) do update set reason = excluded.reason, off_at = now();
  update public.push_subscriptions s
  set disabled_at = now(), disabled_reason = p_reason
  where s.profile_id = v_uid and s.disabled_at is null
    and (s.endpoint = p_endpoint or s.device_id = p_device_id);
  return found;
end;
$$;

-- The dispatcher reads the same eligibility rules when claiming and just
-- before sending. Endpoint and keys are visible to the service role only.
create view public.supply_alert_targets with (security_invoker = true) as
select d.*, coalesce(p.lead_days, 7) as lead_days
from public.supply_alert_devices d
join public.profiles r on r.id = d.owner_id and r.role in ('researcher','admin')
join public.personal_supply_settings s on s.owner_id = d.owner_id and s.tracking_enabled
left join public.supply_alert_preferences p on p.owner_id = d.owner_id
where public.agreed_to_current_terms(d.owner_id)
  and not exists (
    select 1 from public.push_subscriptions b where b.endpoint = d.endpoint
      and b.profile_id <> d.owner_id and b.disabled_at is null
  );
revoke all on public.supply_alert_targets from public, anon, authenticated;
grant select on public.supply_alert_targets to service_role;

-- A lease survives interrupted invocations for two minutes. Only its holder
-- can settle this device. All due shortages share a single private push.
create function public.claim_supply_alert_devices(p_limit integer)
returns setof public.supply_alert_devices language sql security invoker set search_path = '' as $$
  with due as (
    select d.id from public.supply_alert_devices d
    join public.supply_alert_targets t on t.id = d.id
    where d.next_check_at <= now()
    order by d.next_check_at, d.id limit greatest(1,least(p_limit,50))
    for update of d skip locked
  )
  update public.supply_alert_devices d set lease_token = gen_random_uuid(),
    next_check_at = now() + interval '2 minutes'
  from due where due.id = d.id returning d.*;
$$;
revoke all on function public.claim_supply_alert_devices(integer) from public, anon, authenticated;
grant execute on function public.claim_supply_alert_devices(integer) to service_role;
