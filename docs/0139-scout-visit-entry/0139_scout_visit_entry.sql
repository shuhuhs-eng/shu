begin;

-- 再実行・途中適用の判定（何も削除・上書きしない）。
--   未適用（0139の表・関数が1つも無い）→ このまま適用する。
--   適用済み（表・関数5つ・RLS・実行権限がすべて想定どおり）→ 何も変更せず中止する。保存済みの希望日時はそのまま。
--   一部だけある・権限などが想定と違う → 途中まで適用された状態として中止する。成功扱いにせず、自動で補完・削除もしない。
do $$
declare
  v_fns constant text[] := array[
    'public._validate_visit_preferences(timestamptz[])',
    'public.respond_scout_with_visit_preferences(uuid,text,timestamptz[])',
    'public.send_store_interest_with_visit_preferences(uuid,text,timestamptz[])',
    'public.admin_get_visit_preferences(uuid)',
    'public.inbox_get_visit_stylist_profile(uuid)'];
  v_names constant text[] := array['_validate_visit_preferences', 'respond_scout_with_visit_preferences',
    'send_store_interest_with_visit_preferences', 'admin_get_visit_preferences', 'inbox_get_visit_stylist_profile'];
  v_present text[] := '{}';
  v_missing text[] := '{}';
  v_problems text[] := '{}';
  v_other int;
  v_rows bigint;
  f text;
begin
  if to_regclass('public.visit_request_preferences') is not null then
    v_present := v_present || 'public.visit_request_preferences'::text;
  else
    v_missing := v_missing || 'public.visit_request_preferences'::text;
  end if;
  foreach f in array v_fns loop
    if to_regprocedure(f) is not null then v_present := v_present || f; else v_missing := v_missing || f; end if;
  end loop;
  -- 同名で引数の違う関数（手作業で作られたもの等）も、途中の状態として扱う。
  select count(*) into v_other from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = any(v_names)
      and p.oid <> all(array(select to_regprocedure(x)::oid from unnest(v_fns) x where to_regprocedure(x) is not null));
  if v_other > 0 then v_problems := v_problems || format('同名で引数の違う関数が%s件あります', v_other); end if;

  if cardinality(v_present) = 0 and cardinality(v_problems) = 0 then
    return;   -- 未適用: このまま適用する
  end if;

  if cardinality(v_missing) = 0 then
    if not (select relrowsecurity from pg_class where oid = 'public.visit_request_preferences'::regclass) then
      v_problems := v_problems || 'visit_request_preferences のRLSが無効です'::text;
    end if;
    if has_table_privilege('authenticated', 'public.visit_request_preferences', 'select,insert,update,delete')
       or has_table_privilege('anon', 'public.visit_request_preferences', 'select,insert,update,delete') then
      v_problems := v_problems || 'visit_request_preferences に直接の読み書き権限が付いています'::text;
    end if;
    if has_function_privilege('authenticated', v_fns[1], 'execute') then
      v_problems := v_problems || '_validate_visit_preferences に実行権限が付いています'::text;
    end if;
    foreach f in array v_fns[2:5] loop
      if not has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute') then
        v_problems := v_problems || format('%s の実行権限が想定と違います', f);
      end if;
    end loop;
    if cardinality(v_problems) = 0 then
      execute 'select count(*) from public.visit_request_preferences' into v_rows;
      raise exception '0139 適用済み: 変更は行っていません（再実行は不要です）。保存済みの希望日時 % 件はそのまま残っています。', v_rows;
    end if;
  end if;

  raise exception '0139 中止（途中まで適用された状態）: 成功扱いにせず、何も変更していません。既存の希望日時も削除していません。'
    using detail = format('あるもの: %s / ないもの: %s / 想定と違う点: %s',
      coalesce(nullif(array_to_string(v_present, ', '), ''), 'なし'),
      coalesce(nullif(array_to_string(v_missing, ', '), ''), 'なし'),
      coalesce(nullif(array_to_string(v_problems, ', '), ''), 'なし')),
    hint = '自動では補完しません。どの段階で止まったかを確認し、足りないものだけを個別に作るか、運営責任者の判断で戻してください。';
end $$;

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

-- 拒否するときは理由を区別する。どの理由でも先頭は 'invalid visit preferences'（アプリはこの先頭で判定し、': '以降で文言を選ぶ）。
create function public._validate_visit_preferences(p_slots timestamptz[]) returns void
language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(cardinality(p_slots), 0) = 0 then
    raise exception 'invalid visit preferences: no slots' using errcode = '22023';
  end if;
  if cardinality(p_slots) > 5 then
    raise exception 'invalid visit preferences: too many slots' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_slots) s where s is null or not isfinite(s)) then
    raise exception 'invalid visit preferences: invalid slot' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_slots) s where s <= now()) then
    raise exception 'invalid visit preferences: slot not in future' using errcode = '22023';
  end if;
  if (select count(distinct s) from unnest(p_slots) s) <> cardinality(p_slots) then
    raise exception 'invalid visit preferences: duplicate slots' using errcode = '22023',
      detail = (select string_agg(to_char(s at time zone 'Asia/Tokyo', 'YYYY-MM-DD HH24:MI'), ', ')
                  from (select s from unnest(p_slots) s group by s having count(*) > 1) d) || '（日本時間）が重複しています';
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
