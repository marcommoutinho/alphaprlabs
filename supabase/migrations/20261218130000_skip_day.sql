-- Use only the reviewed keys. The individual write checks the schedule and
-- request key under lock. A stale or already logged entry rolls back the batch.
create function public.skip_reviewed_day(p_day date, p_items jsonb)
returns uuid[]
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_item record;
  v_result jsonb;
  v_ids uuid[] := '{}';
  v_occ public.cycle_occurrence;
begin
  if not public.can_write_researcher(v_user) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_day is null or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 500 then
    raise exception 'invalid selection' using errcode = '22023';
  end if;

  -- Lock cycles in a stable order across concurrent reviews.
  perform c.id from public.cycles c
    where c.owner_id = v_user and c.id in (
      select cp.cycle_id from public.cycle_plans cp
      join jsonb_array_elements(p_items) i on cp.id = split_part(i->>'key', ':', 1)::uuid
      where cp.owner_id = v_user
    ) order by c.id for update;

  for v_item in select * from jsonb_to_recordset(p_items)
      as t(key text, request_key uuid, scheduled_at timestamptz, dose_mg text)
  loop
    v_result := public.skip_dose(v_item.request_key, v_item.key, v_item.scheduled_at, v_item.dose_mg);
    if v_result is null or (v_result->>'id')::uuid = any(v_ids) then
      raise exception 'invalid selection' using errcode = '22023';
    end if;
    select * into v_occ from public.cycle_plan_occurrences((v_result->>'plan_id')::uuid)
      where occurrence_key = v_item.key;
    if not found or v_occ.local_date is distinct from p_day
       or p_day >= (clock_timestamp() at time zone v_occ.time_zone)::date then
      raise exception 'date changed' using errcode = 'AP020';
    end if;
    v_ids := array_append(v_ids, (v_result->>'id')::uuid);
  end loop;
  return v_ids;
end;
$$;

-- Same Undo window and dependency checks as a single skip, all or nothing.
create function public.undo_reviewed_day(p_ids uuid[], p_keys uuid[])
returns void language plpgsql volatile security invoker set search_path = '' as $$
declare
  i integer;
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 500 or cardinality(p_keys) is distinct from cardinality(p_ids) then
    raise exception 'invalid selection' using errcode = '22023';
  end if;
  for i in reverse cardinality(p_ids)..1 loop
    if public.undo_dose(p_keys[i], p_ids[i]) is null then
      raise exception 'invalid undo' using errcode = '22023';
    end if;
  end loop;
end;
$$;

revoke all on function public.skip_reviewed_day(date,jsonb), public.undo_reviewed_day(uuid[],uuid[]) from public, anon;
grant execute on function public.skip_reviewed_day(date,jsonb), public.undo_reviewed_day(uuid[],uuid[]) to authenticated;
