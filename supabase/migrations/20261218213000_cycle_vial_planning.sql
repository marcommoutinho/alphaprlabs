-- A plan can have a vial size without a saved mixture. Stable plan ids
-- survive schedule edits and pause/resume. The existing plan RLS applies.
alter table public.cycle_plans add column planned_vial_mg numeric
  check (planned_vial_mg > 0 and planned_vial_mg <= 100000);

-- Save the independent strengths in the same transaction as the schedule.
-- The original writer remains available to older clients. Its replay lock
-- must be held before checking the request, so a late retry cannot restore
-- a superseded size or change a different owner's plans.
create function public.save_cycle_with_supplies(
  p_request_key uuid, p_request_hash text, p_name text, p_goal text,
  p_baseline text, p_time_zone text, p_plans jsonb, p_strengths jsonb,
  p_mixtures jsonb default '[]', p_template_id uuid default null,
  p_cycle_id uuid default null, p_version integer default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_id uuid;
  v_replay boolean;
  v_record record;
  v_seen integer := 0;
  v_value text;
begin
  if v_owner is null or not public.can_write_researcher(v_owner) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if jsonb_typeof(p_strengths) is distinct from 'object' or pg_column_size(p_strengths) > 4096 then
    raise exception 'invalid strengths' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cycle_save:' || p_request_key::text, 0));
  select exists (select 1 from public.cycle_save_requests where request_key = p_request_key) into v_replay;
  v_id := public.save_cycle_with_mixtures(p_request_key, p_request_hash, p_name, p_goal,
    p_baseline, p_time_zone, p_plans, p_mixtures, p_template_id, p_cycle_id, p_version);
  if v_id is null or v_replay then return v_id; end if;

  for v_record in
    select rp.plan_id, rp.peptide_id
    from public.cycles c
    join public.cycle_revisions r on r.cycle_id = c.id and r.number = c.current_revision
    join public.cycle_revision_plans rp on rp.revision_id = r.id
    where c.id = v_id and c.owner_id = v_owner
  loop
    v_value := p_strengths ->> v_record.peptide_id::text;
    if v_value is not null then
      if length(v_value) > 31 or v_value !~ '^[0-9]+([.][0-9]+)?$'
         or exists (select 1 from public.cycle_plan_mixtures m where m.plan_id = v_record.plan_id and m.unlinked_at is null) then
        raise exception 'invalid standalone size' using errcode = '22023';
      end if;
      v_seen := v_seen + 1;
    end if;
    update public.cycle_plans set planned_vial_mg = v_value::numeric
      where id = v_record.plan_id and owner_id = v_owner
        and planned_vial_mg is distinct from v_value::numeric;
  end loop;
  if v_seen <> (select count(*) from jsonb_object_keys(p_strengths)) then
    raise exception 'invalid peptide' using errcode = '22023';
  end if;
  return v_id;
end;
$$;
revoke all on function public.save_cycle_with_supplies(uuid,text,text,text,text,text,jsonb,jsonb,jsonb,uuid,uuid,integer) from public, anon;
grant execute on function public.save_cycle_with_supplies(uuid,text,text,text,text,text,jsonb,jsonb,jsonb,uuid,uuid,integer) to authenticated;

-- Undo only the exact, newly added, untouched spare. Holding the row
-- lock serializes this with mixture, correction and consumption writes.
create function public.undo_spare_vial(p_vial_id uuid, p_request_key uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null or not public.can_write_researcher(v_owner) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('personal_vial_add:' || p_request_key::text, 0));
  perform 1 from public.personal_vials pv
    where pv.id = p_vial_id and pv.owner_id = v_owner and pv.request_key = p_request_key
      and pv.created_at >= now() - interval '1 minute' and pv.updated_at = pv.created_at
      and pv.mixed_at is null and pv.mixture_id is null and pv.finished_at is null
    for update;
  if not found or exists (select 1 from public.personal_vial_deductions where vial_id = p_vial_id) then
    return false;
  end if;
  delete from public.personal_vials where id = p_vial_id and owner_id = v_owner;
  return found;
end;
$$;
revoke all on function public.undo_spare_vial(uuid,uuid) from public, anon;
grant execute on function public.undo_spare_vial(uuid,uuid) to authenticated;
