begin;

create or replace function public.respond_scout_with_visit_preferences(p_scout_id uuid, p_response text, p_slots timestamptz[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_response is null or p_response not in ('visit_requested', 'trial_requested', 'interview_requested') then
    raise exception 'invalid visit response';
  end if;
  perform public._validate_visit_preferences(p_slots);
  perform public.respond_scout(p_scout_id, p_response, null);
  insert into public.visit_request_preferences(scout_id, preferred_slots)
    values (p_scout_id, p_slots);
end $$;

create or replace function public.send_store_interest_with_visit_preferences(p_store_id uuid, p_kind text, p_slots timestamptz[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_interest uuid;
begin
  if v_user is null or p_kind is null or p_kind not in ('visit', 'trial', 'interview') then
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

create or replace function public.inbox_get_visit_stylist_profile(p_thread_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'publicName', s.public_name,
    'prefecture', s.prefecture,
    'currentPosition', s.current_position,
    'experienceYears', s.experience_years,
    'desiredWorkLocation', s.desired_work_location,
    'jobChangeIntent', s.job_change_intent,
    'specialties', coalesce(s.specialties, '{}'::text[]),
    'bio', s.bio,
    'employmentType', s.employment_type,
    'valuePriorities', s.value_priorities,
    'storeId', r.store_id,
    'stylistId', r.stylist_user_id,
    'avatarPath', p.avatar_path,
    'scoutCount', history.count,
    'lastScoutAt', latest.sent_at,
    'lastResponse', latest.response_status,
    'lastRespondedAt', latest.responded_at,
    'ageLabel', case when age.info ? 'age' then (age.info->>'age') || '歳'
                     when age.info ? 'age_decade' then (age.info->>'age_decade') || '代' end
  )
  from public.admin_threads t
  join public.admin_visit_requests r on r.id = t.visit_request_id and r.store_id = t.store_id
  join public.stylist_profiles s on s.user_id = r.stylist_user_id
  join public.profiles p on p.id = s.user_id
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
$$;

-- 日付・時刻・双方の連絡を同じトランザクションで確定する。
create function public.admin_confirm_visit_schedule(
  p_id uuid, p_expected_updated_at timestamptz, p_date date, p_time time,
  p_rid_stylist uuid, p_rid_salon uuid
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.admin_visit_requests;
  v_title text;
  v_body text;
  v_store text;
begin
  if not coalesce(public.is_admin_operator(), false) then raise exception 'admin access required'; end if;
  select * into r from public.admin_visit_requests where id = p_id for update;
  if not found then raise exception 'request not found'; end if;
  if r.schedule_notified_at is not null then raise exception 'schedule already notified'; end if;
  if r.updated_at is distinct from p_expected_updated_at then raise exception 'stale visit request'; end if;
  if p_date is null or not isfinite(p_date) or p_time is null or (p_date + p_time) at time zone 'Asia/Tokyo' <= now() then
    raise exception 'schedule must be in the future';
  end if;

  if r.status = 'reviewing' and r.salon_notified_at is not null then
    perform public.admin_update_visit_request(r.id, 'scheduling', r.updated_at, null, r.internal_note, null, null);
    select * into r from public.admin_visit_requests where id = p_id;
  end if;
  if r.status <> 'scheduled' or r.scheduled_on is distinct from p_date then
    perform public.admin_update_visit_request(r.id, 'scheduled', r.updated_at, p_date, r.internal_note, null, null);
  end if;
  perform public.admin_visit_set_time(r.id, p_time);
  select store_name into v_store from public.salon_stores where id = r.store_id;
  v_title := (case r.kind when 'interview' then '面接' when 'trial' then '体験勤務' else 'サロン見学' end) || 'の日程が確定しました';
  v_body := v_title || E'。\n日時（日本時間）: ' || to_char(p_date + p_time, 'YYYY年MM月DD日 HH24:MI') ||
    E'\n店舗: ' || coalesce(v_store, '受付画面でご確認ください') ||
    E'\n変更が必要な場合は、ビューティーリーチエージェントにご連絡ください。';
  perform public.admin_visit_notify_schedule(r.id, p_rid_stylist, p_rid_salon, v_title, v_body, v_body);
end $$;
revoke all on function public.admin_confirm_visit_schedule(uuid,timestamptz,date,time,uuid,uuid) from public, anon;
grant execute on function public.admin_confirm_visit_schedule(uuid,timestamptz,date,time,uuid,uuid) to authenticated;
-- 一覧のページ番号に依存せず、受付ごとの相手を表示する。氏名は運営だけに返す。
create function public.admin_get_visit_participants(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('store_name', st.store_name, 'organization_name', org.name,
    'stylist_public_name', sp.public_name, 'stylist_full_name', pr.full_name)
  from public.admin_visit_requests r
  join public.salon_stores st on st.id = r.store_id
  join public.salon_organizations org on org.id = st.organization_id
  left join public.stylist_profiles sp on sp.user_id = r.stylist_user_id
  left join public.profiles pr on pr.id = r.stylist_user_id
  where r.id = p_id and public.is_admin_operator();
$$;
revoke all on function public.admin_get_visit_participants(uuid) from public, anon;
grant execute on function public.admin_get_visit_participants(uuid) to authenticated;
-- 両当事者からの受付案件への返信を、担当者を含めた運営チームの通知欄へ届ける。
-- 0138の既存通知が同じ受信者にある場合は、同じメッセージIDで重複登録されない。
create function public._notify_visit_reply_to_operators()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_request_id uuid;
  v_audience text;
  v_store text;
  v_stylist text;
begin
  if new.kind <> 'from_recipient' then return new; end if;
  select r.id, t.audience, st.store_name, sp.public_name
    into v_request_id, v_audience, v_store, v_stylist
  from public.admin_threads t
  join public.admin_visit_requests r on r.id = t.visit_request_id
  join public.salon_stores st on st.id = r.store_id
  left join public.stylist_profiles sp on sp.user_id = r.stylist_user_id
  where t.id = new.thread_id;
  if not found then return new; end if;
  perform public._notify_operators('message_received',
    case when v_audience = 'salon' then 'サロンから返信が届いています' else '美容師から返信が届いています' end,
    v_store || ' ／ ' || coalesce(v_stylist, '美容師'),
    'admin_message', new.id, '/admin/visit-requests/' || v_request_id::text);
  return new;
end $$;
revoke all on function public._notify_visit_reply_to_operators() from public, anon, authenticated;
create trigger zz_visit_reply_to_operators after insert on public.admin_messages
for each row when (new.kind = 'from_recipient') execute function public._notify_visit_reply_to_operators();
commit;
