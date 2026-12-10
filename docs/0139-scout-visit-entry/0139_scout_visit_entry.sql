begin;

create table public.visit_request_preferences (
  id uuid primary key default gen_random_uuid(),
  scout_id uuid unique references public.scouts(id) on delete cascade,
  interest_id uuid unique references public.stylist_salon_interests(id) on delete cascade,
  preferred_slots timestamptz[] not null,
  check (num_nonnulls(scout_id, interest_id) = 1),
  check (cardinality(preferred_slots) between 1 and 5)
);
alter table public.visit_request_preferences enable row level security;
revoke all on public.visit_request_preferences from public, anon, authenticated;

create function public._validate_visit_preferences(p_slots timestamptz[]) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(cardinality(p_slots), 0) not between 1 and 5
     or exists (select 1 from unnest(p_slots) s where s is null or not isfinite(s) or s <= now())
     or (select count(distinct s) from unnest(p_slots) s) <> cardinality(p_slots)
  then
    raise exception 'invalid visit preferences';
  end if;
end $$;

create function public.respond_scout_with_visit_preferences(p_scout_id uuid, p_response text, p_slots timestamptz[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_response is null or p_response not in ('visit_requested', 'trial_requested') then
    raise exception 'invalid visit response';
  end if;
  perform public._validate_visit_preferences(p_slots);
  perform public.respond_scout(p_scout_id, p_response, null);
  insert into public.visit_request_preferences(scout_id, preferred_slots)
    values (p_scout_id, p_slots);
end $$;

create function public.send_store_interest_with_visit_preferences(p_store_id uuid, p_kind text, p_slots timestamptz[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_interest uuid;
begin
  if v_user is null or p_kind is null or p_kind not in ('visit', 'trial') then
    raise exception 'invalid visit interest';
  end if;
  perform public._validate_visit_preferences(p_slots);
  perform public.set_store_interest_v2(p_store_id, p_kind, true);
  select i.id into strict v_interest
    from public.stylist_salon_interests i
    where i.stylist_user_id = v_user and i.store_id = p_store_id and i.kind = p_kind
    for update;
  insert into public.visit_request_preferences(interest_id, preferred_slots)
    values (v_interest, p_slots) on conflict (interest_id) do nothing;
end $$;

create function public.admin_get_visit_preferences(p_visit_request_id uuid)
returns timestamptz[] language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_slots timestamptz[];
begin
  if not public.is_admin_operator() then raise exception 'admin access required'; end if;
  select p.preferred_slots into v_slots
    from public.admin_visit_requests r
    join public.visit_request_preferences p
      on p.scout_id = r.source_scout_id or p.interest_id = r.source_interest_id
    where r.id = p_visit_request_id;
  return coalesce(v_slots, array[]::timestamptz[]);
end $$;

create function public.inbox_get_visit_stylist_profile(p_thread_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'publicName', s.public_name,
    'prefecture', s.prefecture,
    'currentPosition', s.current_position,
    'experienceYears', s.experience_years,
    'desiredWorkLocation', s.desired_work_location,
    'jobChangeIntent', s.job_change_intent,
    'specialties', coalesce(s.specialties, '{}'::text[]),
    'bio', s.bio
  )
  from public.admin_threads t
  join public.admin_visit_requests r on r.id = t.visit_request_id and r.store_id = t.store_id
  join public.stylist_profiles s on s.user_id = r.stylist_user_id
  where t.id = p_thread_id
    and t.audience = 'salon'
    and auth.uid() is not null
    and public._admin_inbox_can_see(t.id, auth.uid())
    and s.visibility = 'PUBLIC'
    and public.stylist_salon_publishable(s.user_id);
$$;

revoke all on function public._validate_visit_preferences(timestamptz[]) from public, anon, authenticated;
revoke all on function public.respond_scout_with_visit_preferences(uuid,text,timestamptz[]),
  public.send_store_interest_with_visit_preferences(uuid,text,timestamptz[]),
  public.admin_get_visit_preferences(uuid), public.inbox_get_visit_stylist_profile(uuid) from public, anon;
grant execute on function public.respond_scout_with_visit_preferences(uuid,text,timestamptz[]),
  public.send_store_interest_with_visit_preferences(uuid,text,timestamptz[]),
  public.admin_get_visit_preferences(uuid), public.inbox_get_visit_stylist_profile(uuid) to authenticated;
commit;
