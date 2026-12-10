begin;
set local lock_timeout = '5s';

-- 既存の保存・公開判定・通知を再利用するため、依存するRPCを適用前に確認する。
do $$
declare signature text;
begin
  foreach signature in array array[
    'public.save_stylist_profile_v4(text,text,public.age_band,public.gender_type,text,text,integer,text,text[],public.employment_type,public.job_change_intent,public.salary_band,jsonb,text,public.profile_visibility,boolean,text,text[],date,text,text,date,integer,text)',
    'public.save_salon_profile(text,text,text,text,text,text,text[],text,text,public.profile_visibility,text,text)',
    'public.save_salon_store_profile_v2(uuid,text,public.profile_visibility,text,text,text,text,text[],text,text,integer,text)',
    'public.add_salon_stores(uuid,uuid,jsonb)',
    'public.get_public_salon_store_detail(uuid)',
    'public.inbox_get_visit_stylist_profile(uuid)',
    'public._notify_operators(text,text,text,text,uuid,text)'
  ] loop
    if to_regprocedure(signature) is null then raise exception '0141 prerequisite missing: %', signature; end if;
  end loop;
end $$;

alter table public.stylist_profiles add column shampoo_style text check (shampoo_style in ('side','back','both'));
alter table public.salon_store_profiles add column shampoo_style text check (shampoo_style in ('side','back','both'));

-- 既存の許容値を保持し、運営のアプリ内通知専用の種別を追加する。
do $$
declare existing_check text;
begin
  select pg_get_expr(conbin, conrelid) into strict existing_check from pg_constraint
    where conrelid = 'public.notifications'::regclass and conname = 'notifications_type_check' and contype = 'c';
  alter table public.notifications drop constraint notifications_type_check;
  execute format('alter table public.notifications add constraint notifications_type_check check ((%s) or type = %L)',
    existing_check, 'visit_day_reminder');
end $$;

create function public.save_stylist_profile_with_shampoo(p_shampoo_style text, p_profile jsonb)
returns public.profiles language plpgsql security definer set search_path = public, pg_temp as $$
declare saved public.profiles;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_shampoo_style is null or p_shampoo_style not in ('side','back','both') then raise exception 'shampoo style required'; end if;
  if not coalesce((p_profile->>'p_experience_years')::integer between 0 and 60, false) then
    raise exception 'experience years required';
  end if;
  saved := public.save_stylist_profile_v4(
    (p_profile->>'p_public_name')::text,
    (p_profile->>'p_full_name')::text,
    (p_profile->>'p_age_band')::public.age_band,
    (p_profile->>'p_gender')::public.gender_type,
    (p_profile->>'p_prefecture')::text,
    (p_profile->>'p_desired_work_location')::text,
    (p_profile->>'p_experience_years')::integer,
    (p_profile->>'p_current_position')::text,
    array(select jsonb_array_elements_text(coalesce(nullif(p_profile->'p_specialties', 'null'::jsonb), '[]'::jsonb))),
    (p_profile->>'p_employment_type')::public.employment_type,
    (p_profile->>'p_job_change_intent')::public.job_change_intent,
    (p_profile->>'p_desired_salary_range')::public.salary_band,
    nullif(p_profile->'p_sns_links', 'null'::jsonb),
    (p_profile->>'p_bio')::text,
    (p_profile->>'p_visibility')::public.profile_visibility,
    (p_profile->>'p_scout_enabled')::boolean,
    (p_profile->>'p_avatar_path')::text,
    array(select jsonb_array_elements_text(coalesce(nullif(p_profile->'p_value_priorities', 'null'::jsonb), '[]'::jsonb))),
    (p_profile->>'p_birth_date')::date,
    (p_profile->>'p_age_display_mode')::text,
    (p_profile->>'p_career_phase')::text,
    (p_profile->>'p_graduation_ym')::date,
    (p_profile->>'p_blank_period_value')::integer,
    (p_profile->>'p_blank_period_unit')::text
  );
  update public.stylist_profiles set shampoo_style = p_shampoo_style where user_id = auth.uid();
  if not found then raise exception 'stylist profile not saved'; end if;
  return saved;
end $$;

create function public.save_store_profile_with_shampoo(p_profile jsonb, p_shampoo_style text)
returns public.salon_store_profiles language plpgsql security definer set search_path = public, pg_temp as $$
declare saved public.salon_store_profiles;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_shampoo_style is null or p_shampoo_style not in ('side','back','both') then raise exception 'shampoo style required'; end if;
  saved := public.save_salon_store_profile_v2(
    (p_profile->>'p_store_id')::uuid,
    (p_profile->>'p_salon_name')::text,
    (p_profile->>'p_visibility')::profile_visibility,
    (p_profile->>'p_prefecture')::text,
    (p_profile->>'p_city')::text,
    (p_profile->>'p_street_address')::text,
    (p_profile->>'p_employee_size_code')::text,
    array(select jsonb_array_elements_text(coalesce(nullif(p_profile->'p_target_specialties', 'null'::jsonb), '[]'::jsonb))),
    (p_profile->>'p_bio')::text,
    (p_profile->>'p_hotpepper_url')::text,
    (p_profile->>'p_expected_revision')::integer,
    (p_profile->>'p_intro_display')::text
  );
  update public.salon_store_profiles set shampoo_style = p_shampoo_style
    where store_id = saved.store_id returning * into saved;
  if not found then raise exception 'store profile not saved'; end if;
  return saved;
end $$;

create function public.add_stores_with_shampoo(p_org uuid, p_request_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  result jsonb;
  changed integer;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) r
    where r->>'shampoo_style' is null or r->>'shampoo_style' not in ('side','back','both')) then
    raise exception 'shampoo style required';
  end if;
  result := public.add_salon_stores(p_org, p_request_id, p_rows);
  if not coalesce((result->>'repeated')::boolean, false) then
    update public.salon_store_profiles p set shampoo_style = r.value->>'shampoo_style'
      from jsonb_array_elements(p_rows) with ordinality r(value, idx)
      join jsonb_array_elements_text(result->'store_ids') with ordinality s(id, idx) using (idx)
      where p.store_id = s.id::uuid;
    get diagnostics changed = row_count;
    if changed <> jsonb_array_length(p_rows) then raise exception 'store profiles not saved'; end if;
  end if;
  return result;
end $$;

create function public.save_new_salon_with_shampoo(p_profile jsonb, p_shampoo_style text)
returns public.profiles language plpgsql security definer set search_path = public, pg_temp as $$
declare saved public.profiles;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_shampoo_style is null or p_shampoo_style not in ('side','back','both') then raise exception 'shampoo style required'; end if;
  saved := public.save_salon_profile(
    p_profile->>'p_salon_name', p_profile->>'p_prefecture', p_profile->>'p_city',
    p_profile->>'p_street_address', p_profile->>'p_culture_description', p_profile->>'p_employee_size_code',
    array(select jsonb_array_elements_text(coalesce(nullif(p_profile->'p_target_specialties', 'null'::jsonb), '[]'::jsonb))),
    p_profile->>'p_instagram_handle', p_profile->>'p_bio', (p_profile->>'p_visibility')::public.profile_visibility,
    p_profile->>'p_avatar_path', p_profile->>'p_hotpepper_url'
  );
  update public.salon_store_profiles p set shampoo_style = p_shampoo_style
    from public.salon_onboarding_assignments a where a.user_id = auth.uid() and a.store_id = p.store_id
      and public.is_store_accessible(p.store_id) and public.can_manage_store_hiring(p.store_id);
  if not found then raise exception 'first store profile not saved'; end if;
  return saved;
end $$;

revoke all on function public.save_new_salon_with_shampoo(jsonb,text) from public, anon;
grant execute on function public.save_new_salon_with_shampoo(jsonb,text) to authenticated;

create or replace function public.inbox_get_visit_stylist_profile(p_thread_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_store uuid;
  v_stylist uuid;
  v_profile jsonb;
  v_match jsonb;
begin
  select r.store_id, r.stylist_user_id, jsonb_build_object(
    'publicName', s.public_name,
    'prefecture', s.prefecture,
    'currentPosition', s.current_position,
    'experienceYears', s.experience_years,
    'desiredWorkLocation', s.desired_work_location,
    'jobChangeIntent', s.job_change_intent,
    'specialties', coalesce(s.specialties, '{}'::text[]),
    'bio', s.bio,
    'shampooStyle', s.shampoo_style,
    'employmentType', s.employment_type,
    'valuePriorities', s.value_priorities,
    'scoutCount', history.count,
    'lastScoutAt', latest.sent_at,
    'lastResponse', latest.response_status,
    'lastRespondedAt', latest.responded_at,
    'ageLabel', case when age.info ? 'age' then (age.info->>'age') || '歳'
                     when age.info ? 'age_decade' then (age.info->>'age_decade') || '代' end
  )
  into v_store, v_stylist, v_profile
  from public.admin_threads t
  join public.admin_visit_requests r on r.id = t.visit_request_id and r.store_id = t.store_id
  join public.stylist_profiles s on s.user_id = r.stylist_user_id
  cross join lateral (select public._stylist_age_info(r.store_id, s.user_id) as info) age
  cross join lateral (
    select count(*) from public.scouts sc where sc.store_id = r.store_id and sc.stylist_user_id = s.user_id
  ) history
  left join lateral (
    select sc.sent_at, sc.response_status, sc.responded_at from public.scouts sc
    where sc.store_id = r.store_id and sc.stylist_user_id = s.user_id
    order by sc.sent_at desc, sc.id desc limit 1
  ) latest on true
  where t.id = p_thread_id
    and t.audience = 'salon'
    and public.is_store_accessible(r.store_id)
    and auth.uid() is not null
    and public._admin_inbox_can_see(t.id, auth.uid())
    and s.visibility = 'PUBLIC'
    and public.stylist_salon_publishable(s.user_id);
  if v_profile is null then return null; end if;
  begin
    v_match := public.calculate_store_stylist_match(v_store, v_stylist);
  exception when others then
    v_match := null;
  end;
  return v_profile || jsonb_build_object('match', v_match);
end $$;

create function public.get_public_store_shampoo(p_id uuid)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not coalesce((public.get_public_salon_store_detail(p_id)->>'available')::boolean, false) then return null; end if;
  return (select shampoo_style from public.salon_store_profiles where store_id = p_id);
end $$;

create function public.get_public_stylist_shampoo(p_ids uuid[])
returns table(stylist_id uuid, shampoo_style text)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.user_id, p.shampoo_style from public.stylist_profiles p
  where p.user_id = any(p_ids) and p.visibility = 'PUBLIC'
    and exists (select 1 from public.user_roles u where u.user_id=auth.uid() and u.role='salon')
    and public.stylist_salon_publishable(p.user_id)
    and coalesce((select u.scout_enabled from public.user_settings u where u.user_id=p.user_id), true)
    and cardinality(p_ids) <= 200;
$$;

-- 受付経由の日程と、採用進捗から直接登録された面接の両方を扱う。
-- 同じ美容師・店舗・日時の面接が両方にあるときは、受付案件へ案内する。
create function public._visit_day_appointments(p_day date)
returns table(
  request_id uuid, kind text, status text, scheduled_time time, salon_name text,
  stylist_user_id uuid, link_path text
)
language sql stable set search_path = public, pg_temp as $$
  select r.id, r.kind::text, r.status::text, r.scheduled_time, st.store_name, r.stylist_user_id,
    '/admin/visit-requests/' || r.id::text || '#visit-result'
  from public.admin_visit_requests r
  join public.salon_stores st on st.id = r.store_id
  where r.kind in ('visit','interview') and r.status in ('scheduled','post_visit_check','attended')
    and r.scheduled_on = p_day
  union all
  select h.id, 'interview', 'scheduled', (h.interview_at at time zone 'Asia/Tokyo')::time,
    st.store_name, h.stylist_user_id,
    '/admin/interviews?view=interview_scheduled&from=' || p_day::text || '&to=' || p_day::text || '#interview-' || h.id::text
  from public.store_hiring_processes h
  join public.salon_stores st on st.id = h.store_id
  where h.status = 'interview_scheduled'
    and h.interview_at >= (p_day::timestamp at time zone 'Asia/Tokyo')
    and h.interview_at < ((p_day + 1)::timestamp at time zone 'Asia/Tokyo')
    and not exists (
      select 1 from public.admin_visit_requests r
      where r.kind = 'interview' and r.status in ('scheduled','post_visit_check','attended')
        and r.store_id = h.store_id and r.stylist_user_id = h.stylist_user_id and r.scheduled_on = p_day
        and (r.scheduled_time is null or date_trunc('minute', p_day + r.scheduled_time)
          = date_trunc('minute', h.interview_at at time zone 'Asia/Tokyo'))
    );
$$;
revoke all on function public._visit_day_appointments(date) from public, anon, authenticated;

create function public.admin_today_visit_agenda()
returns table(request_id uuid, kind text, scheduled_time time, salon_name text, stylist_name text, link_path text)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.request_id, a.kind, a.scheduled_time, a.salon_name,
    coalesce(nullif(pr.full_name,''), nullif(sp.public_name,''), '美容師'), a.link_path
  from public._visit_day_appointments((now() at time zone 'Asia/Tokyo')::date) a
  left join public.stylist_profiles sp on sp.user_id = a.stylist_user_id
  left join public.stylist_private pr on pr.user_id = a.stylist_user_id
  where public.is_admin_operator()
  order by a.scheduled_time nulls last, a.request_id;
$$;

create function public.service_visit_day_reminders()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  visit record;
  day date := (now() at time zone 'Asia/Tokyo')::date;
  kind_label text;
begin
  for visit in
    select a.*, coalesce(nullif(sp.public_name,''), '美容師') as stylist
    from public._visit_day_appointments(day) a
    left join public.stylist_profiles sp on sp.user_id = a.stylist_user_id
    where a.status = 'scheduled'
  loop
    kind_label := case visit.kind when 'visit' then 'サロン見学' else '面接' end;
    perform public._notify_operators('visit_day_reminder', '本日の' || kind_label,
      '今日は' || visit.stylist || 'さんと' || visit.salon_name || 'の' || kind_label || 'の日です。'
      || case when visit.scheduled_time is not null then to_char(visit.scheduled_time, 'HH24:MI') || '（日本時間）。' else '' end
      || case visit.kind when 'visit' then '結果を報告し、実施確認後に見学料を請求できます。'
         else '結果を報告してください。採用の場合、入社確認後に採用料を請求できます。' end,
      'visit_day_reminder', md5(visit.request_id::text || ':' || day::text)::uuid,
      visit.link_path);
  end loop;
end $$;

revoke all on function public.save_stylist_profile_with_shampoo(text,jsonb),
  public.save_store_profile_with_shampoo(jsonb,text), public.add_stores_with_shampoo(uuid,uuid,jsonb),
  public.get_public_store_shampoo(uuid), public.get_public_stylist_shampoo(uuid[]), public.admin_today_visit_agenda()
  from public, anon;
grant execute on function public.save_stylist_profile_with_shampoo(text,jsonb),
  public.save_store_profile_with_shampoo(jsonb,text), public.add_stores_with_shampoo(uuid,uuid,jsonb),
  public.get_public_store_shampoo(uuid), public.get_public_stylist_shampoo(uuid[]), public.admin_today_visit_agenda()
  to authenticated;
revoke all on function public.service_visit_day_reminders() from public, anon, authenticated;
grant execute on function public.service_visit_day_reminders() to service_role;
commit;
