-- One explicit tap transfers the existing mixture link to a matching
-- unopened spare. Never split a logged entry or change a balance here.
create function public.open_next_vial(
  p_current uuid, p_spare uuid, p_mixture uuid, p_seen_mg text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_current public.personal_vials%rowtype;
  v_spare public.personal_vials%rowtype;
  v_used numeric;
begin
  if v_owner is null or not public.can_write_researcher(v_owner) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_current = p_spare or p_mixture is null or p_seen_mg is null
    or length(p_seen_mg) > 80 or p_seen_mg !~ '^[0-9]+([.][0-9]+)?$' then return false; end if;
  perform 1 from public.personal_vials where owner_id = v_owner and id in (p_current, p_spare)
    order by id for update;
  select * into v_current from public.personal_vials where owner_id = v_owner and id = p_current;
  select * into v_spare from public.personal_vials where owner_id = v_owner and id = p_spare;
  if v_spare.id is null or v_current.id is null or v_current.finished_at is not null
    or v_current.mixture_id is distinct from p_mixture
    or v_spare.mixture_id is not null or v_spare.mixed_at is not null or v_spare.finished_at is not null
    or v_current.peptide_id <> v_spare.peptide_id or v_current.strength_mg <> v_spare.strength_mg
    or exists (select 1 from public.personal_vial_deductions where vial_id = p_spare)
  then return false; end if;
  select coalesce(sum(amount_mg), 0) into v_used from public.personal_vial_deductions where vial_id = p_current;
  if v_current.strength_mg - v_used <> p_seen_mg::numeric then return false; end if;
  if public.finish_personal_vial(p_current) is not true then return false; end if;
  if public.save_personal_vial(v_spare.label, v_spare.peptide_id, v_spare.strength_mg::text,
      p_mixture, p_spare) is distinct from p_spare then
    raise exception 'could not link spare' using errcode = '22023';
  end if;
  return true;
end;
$$;
revoke all on function public.open_next_vial(uuid,uuid,uuid,text) from public, anon;
grant execute on function public.open_next_vial(uuid,uuid,uuid,text) to authenticated;
