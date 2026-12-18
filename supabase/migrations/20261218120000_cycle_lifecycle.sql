-- A hold starts with the outstanding slots of this local day. Recorded
-- entries stay put. Ending while paused keeps the original cutoff so that
-- days spent on hold can never become missed doses.
alter table public.cycles
  add column paused_on date,
  add column ended_on date,
  add column held_days integer not null default 0 check (held_days >= 0),
  add constraint cycle_hold_dates check (paused_on is null or ended_on is null or ended_on >= paused_on);

-- save_cycle always writes the cycle row first (including metadata-only
-- edits). Enforce the same lock for older app versions and direct RPCs.
create function public.guard_cycle_state() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.ended_on is not null
     or (old.paused_on is not null and new.paused_on is not null and new.ended_on is null) then
    raise exception 'cycle is stopped' using errcode = 'AP010';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cycle_state() from public, anon, authenticated, service_role;
create trigger guard_cycle_state before update on public.cycles
  for each row execute function public.guard_cycle_state();

-- Keep the existing engine, terms gate and grants. Apply a single cutoff
-- after all revision seams. The same function feeds writes and job planning.
alter function public.cycle_plan_occurrences(uuid,jsonb) rename to cycle_plan_before_hold;
revoke all on function public.cycle_plan_before_hold(uuid,jsonb) from public, anon, authenticated, service_role;
create function public.cycle_plan_occurrences(p_plan_id uuid, p_confirmations jsonb default null)
returns setof public.cycle_occurrence
language plpgsql stable security definer set search_path = '' as $$
declare
  v_stop timestamptz;
begin
  select public.cycle_local_instant(coalesce(c.paused_on,c.ended_on), '00:00', r.time_zone)
    into v_stop
    from public.cycle_plans p
    join public.cycles c on c.id = p.cycle_id
    join public.cycle_revisions r on r.cycle_id = c.id and r.number = c.current_revision
    where p.id = p_plan_id and (c.paused_on is not null or c.ended_on is not null);
  return query
    select o.* from public.cycle_plan_before_hold(p_plan_id, p_confirmations) o
    where v_stop is null or o.scheduled_at < v_stop or o.actual_at is not null
        or exists (select 1 from public.dose_skips s where s.plan_id = p_plan_id and s.occurrence_key = o.occurrence_key)
    order by o.scheduled_at, o.occurrence_key;
end;
$$;
revoke all on function public.cycle_plan_occurrences(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.cycle_plan_occurrences(uuid,jsonb) to service_role;

-- Resume creates a normal, immutable revision. Prior days use the same
-- keys and phases. A phase crossing the cutoff has a new suffix, so no
-- prior confirmation can anchor a dose across the hold. Work in local
-- dates and wall-clock times (a DST transition is still one day).
create function public.resume_cycle_plan(
  p_source uuid, p_target uuid, p_plan uuid, p_zone text, p_pause date, p_days integer
) returns void language plpgsql set search_path = '' as $$
declare
  ph public.cycle_revision_phases%rowtype;
  part public.cycle_revision_phases%rowtype;
  seam date := p_pause;
  next_date date;
  first_slot timestamptz;
  anchor timestamp;
  dose_idx integer;
  time_idx integer;
begin
  -- If this plan already logged or skipped today's slot, advance only
  -- this plan's cutoff. Other plans still have today on their schedules.
  if exists (select 1 from public.dose_records d where d.plan_id = p_plan and (d.scheduled_at at time zone p_zone)::date = seam)
     or exists (select 1 from public.dose_skips s where s.plan_id = p_plan and (s.scheduled_at at time zone p_zone)::date = seam) then
    seam := seam + 1;
  end if;
  insert into public.cycle_revision_plans (revision_id,plan_id,cycle_id,owner_id,peptide_id,position,effective_from)
    select p_target,plan_id,cycle_id,owner_id,peptide_id,position,seam
    from public.cycle_revision_plans where revision_id = p_source and plan_id = p_plan;

  for ph in select * from public.cycle_revision_phases where revision_id = p_source and plan_id = p_plan order by start_date loop
    if ph.start_date < seam then
      part := ph;
      part.revision_id := p_target;
      if ph.end_date >= seam then
        part.end_date := seam - 1;
        select count(*) into dose_idx from unnest(ph.dose_change_from) d where d < seam;
        select count(*) into time_idx from unnest(ph.time_change_from) d where d < seam;
        part.dose_change_from := ph.dose_change_from[1:dose_idx];
        part.dose_change_mg := ph.dose_change_mg[1:dose_idx];
        part.time_change_from := ph.time_change_from[1:time_idx];
        part.time_change_time := ph.time_change_time[1:time_idx];
      end if;
      insert into public.cycle_revision_phases select part.*;
    end if;
    if ph.end_date < seam then continue; end if;

    part := ph;
    part.revision_id := p_target;
    next_date := greatest(ph.start_date, seam);
    if ph.start_date < seam then
      part.phase_id := gen_random_uuid();
      if ph.schedule_type = 'interval' then
        -- Locate the next real slot, including any prior late confirmations.
        select o.local_date, o.scheduled_at into next_date, first_slot
          from public.cycle_plan_before_hold(p_plan) o
          where o.phase_id = ph.phase_id and o.local_date >= seam
          order by o.scheduled_at limit 1;
        if next_date is null then
          -- There are no remaining slots in this phase. Preserve its
          -- remaining span without creating an extra interval occurrence.
          insert into public.cycle_revision_phases (revision_id,phase_id,plan_id,owner_id,kind,start_date,end_date)
            values(p_target,part.phase_id,p_plan,ph.owner_id,'break',seam+p_days,ph.end_date+p_days);
          continue;
        end if;
      end if;
    end if;
    part.start_date := next_date + p_days;
    part.end_date := ph.end_date + p_days;
    if ph.kind = 'active' then
      select count(*) into dose_idx from unnest(ph.dose_change_from) d where d <= next_date;
      select count(*) into time_idx from unnest(ph.time_change_from) d where d <= next_date;
      part.dose_mg := coalesce(ph.dose_change_mg[dose_idx], ph.dose_mg);
      part.local_time := coalesce(ph.time_change_time[time_idx], ph.local_time);
      if ph.schedule_type = 'weekdays' then
        part.weekdays := array(select ((wd+p_days)%7)::smallint from unnest(ph.weekdays) wd order by 1);
      elsif ph.start_date < seam then
        -- Keep a confirmed interval's anchor unless superseded by a time
        -- change. A gap on the original day must not become a permanent
        -- clock change when the slot moves to an ordinary day.
        select max(d.actual_at) at time zone p_zone into anchor from public.dose_records d
          where d.plan_id = p_plan and d.phase_id = ph.phase_id;
        if anchor is not null and (time_idx = 0 or ph.time_change_from[time_idx] <= anchor::date) then
          part.local_time := to_char(first_slot at time zone p_zone, 'HH24:MI');
          if public.cycle_local_instant(next_date,to_char(anchor,'HH24:MI'),p_zone) = date_trunc('minute', first_slot) then
            part.local_time := to_char(anchor, 'HH24:MI');
          end if;
        end if;
      end if;
      part.dose_change_from := array(select d + p_days from unnest(ph.dose_change_from) d where d > next_date order by d);
      part.dose_change_mg := ph.dose_change_mg[dose_idx+1:];
      part.time_change_from := array(select d + p_days from unnest(ph.time_change_from) d where d > next_date order by d);
      part.time_change_time := ph.time_change_time[time_idx+1:];
    end if;
    insert into public.cycle_revision_phases select part.*;
  end loop;
end;
$$;
revoke all on function public.resume_cycle_plan(uuid,uuid,uuid,text,date,integer) from public, anon, authenticated, service_role;

-- Only an acknowledged owner can change a cycle. Lock in the same order
-- as save_cycle, confirm_dose and skip_dose. The optimistic version stops a
-- stale tab or a retry from shifting the schedule a second time.
create or replace function public.set_cycle_state(p_cycle_id uuid, p_version integer, p_action text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c public.cycles%rowtype;
  rev public.cycle_revisions%rowtype;
  target uuid;
  plan uuid;
  today date;
  first_date date;
  last_date date;
  days integer;
begin
  if not public.can_write_researcher(auth.uid()) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into c from public.cycles where id = p_cycle_id and owner_id = auth.uid() for update;
  if not found then return null; end if;
  if c.version is distinct from p_version or c.ended_on is not null then
    raise exception 'cycle changed' using errcode = 'AP010';
  end if;
  perform 1 from public.cycle_plans where cycle_id = c.id order by id for no key update;
  select * into strict rev from public.cycle_revisions where cycle_id = c.id and number = c.current_revision;
  today := (clock_timestamp() at time zone rev.time_zone)::date;
  select min(start_date), max(end_date) into first_date, last_date from public.cycle_revision_phases where revision_id = rev.id;
  if c.paused_on is null and today > last_date then
    raise exception 'cycle already ended' using errcode = 'AP010';
  end if;

  if p_action = 'end' then
    c.ended_on := today;
  elsif p_action = 'pause' and c.paused_on is null and today >= first_date then
    c.paused_on := today;
  elsif p_action = 'resume' and c.paused_on is not null and today >= c.paused_on then
    days := today - c.paused_on;
    if days > 0 then
      c.current_revision := c.current_revision + 1;
      insert into public.cycle_revisions (cycle_id,owner_id,number,time_zone)
        values (c.id,c.owner_id,c.current_revision,rev.time_zone) returning id into target;
      for plan in select plan_id from public.cycle_revision_plans where revision_id = rev.id order by plan_id loop
        perform public.resume_cycle_plan(rev.id, target, plan, rev.time_zone, c.paused_on, days);
      end loop;
      -- If paused on day one before any entries, the entire cycle moved.
      -- If the last day was already settled, there was no suffix to move.
      -- Exclude hold days only when the span actually grew.
      if exists (select 1 from public.cycle_revision_phases where revision_id = target and start_date = first_date)
         and exists (select 1 from public.cycle_revision_phases where revision_id = target and end_date > last_date) then
        c.held_days := c.held_days + days;
      end if;
    end if;
    c.paused_on := null;
  else
    raise exception 'invalid cycle transition' using errcode = '22023';
  end if;

  update public.cycles set paused_on = c.paused_on, ended_on = c.ended_on, held_days = c.held_days,
    current_revision = c.current_revision, version = c.version + 1, updated_at = now() where id = c.id;
  -- Invalidates planner caches and the dispatcher's pre-send stamp. Jobs
  -- already in flight still recheck the state and exact occurrence time.
  update public.cycle_plans set schedule_version = schedule_version + 1 where cycle_id = c.id;
  return c.version + 1;
end;
$$;
revoke all on function public.set_cycle_state(uuid,integer,text) from public, anon, service_role;
grant execute on function public.set_cycle_state(uuid,integer,text) to authenticated;
