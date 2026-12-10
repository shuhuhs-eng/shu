begin;

-- 前提・再実行・途中適用の判定（何も削除・上書きしない）。
--   前提（0139など）が無い → 中止する。
--   未適用（0140で作る関数・トリガーが無く、0139の関数も0139のまま）→ このまま適用する。
--   適用済み（すべて0140の内容・実行権限も想定どおり）→ 何も変更せず中止する。
--   一部だけ0140になっている・権限が想定と違う → 途中まで適用された状態として中止する。成功扱いにせず、自動で補完・削除もしない。
do $$
declare
  v_prereq_names constant text[] := array['admin_update_visit_request', 'admin_visit_set_time', 'admin_visit_notify_schedule',
    '_notify_operators', '_admin_inbox_can_see', 'calculate_store_stylist_match', '_stylist_age_info', 'is_store_accessible'];
  v_new_fns constant text[] := array[
    'public.admin_confirm_visit_schedule(uuid,timestamptz,date,time,uuid,uuid)',
    'public.admin_get_visit_participants(uuid)',
    'public._notify_visit_reply_to_operators()'];
  v_new_names constant text[] := array['admin_confirm_visit_schedule', 'admin_get_visit_participants', '_notify_visit_reply_to_operators'];
  v_missing_prereq text[] := '{}';
  v_present text[] := '{}';
  v_missing text[] := '{}';
  v_problems text[] := '{}';
  v_other int;
  f text;
begin
  if to_regclass('public.visit_request_preferences') is null or to_regprocedure('public._validate_visit_preferences(timestamptz[])') is null then
    v_missing_prereq := v_missing_prereq || '0139（visit_request_preferences・_validate_visit_preferences）'::text;
  end if;
  foreach f in array v_prereq_names loop
    if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = f) then
      v_missing_prereq := v_missing_prereq || f;
    end if;
  end loop;
  if cardinality(v_missing_prereq) > 0 then
    raise exception '0140 中止（前提が未適用）: 何も変更していません。'
      using detail = '見つからないもの: ' || array_to_string(v_missing_prereq, ', '), hint = '0139までを適用してから、もう一度実行してください。';
  end if;

  -- 0139の関数を置き換える部分（定義の中身で判定する）。
  if (select prosrc from pg_proc where oid = to_regprocedure('public.respond_scout_with_visit_preferences(uuid,text,timestamptz[])')) like '%interview_requested%' then
    v_present := v_present || 'respond_scout_with_visit_preferences（面接対応）'::text;
  else
    v_missing := v_missing || 'respond_scout_with_visit_preferences（面接対応）'::text;
  end if;
  if (select prosrc from pg_proc where oid = to_regprocedure('public.send_store_interest_with_visit_preferences(uuid,text,timestamptz[])')) like '%''interview''%' then
    v_present := v_present || 'send_store_interest_with_visit_preferences（面接対応）'::text;
  else
    v_missing := v_missing || 'send_store_interest_with_visit_preferences（面接対応）'::text;
  end if;
  if (select prosrc from pg_proc where oid = to_regprocedure('public.inbox_get_visit_stylist_profile(uuid)')) like '%calculate_store_stylist_match%' then
    v_present := v_present || 'inbox_get_visit_stylist_profile（相性・スカウト履歴）'::text;
  else
    v_missing := v_missing || 'inbox_get_visit_stylist_profile（相性・スカウト履歴）'::text;
  end if;
  -- 0140で新しく作るもの。
  foreach f in array v_new_fns loop
    if to_regprocedure(f) is not null then v_present := v_present || f; else v_missing := v_missing || f; end if;
  end loop;
  if exists (select 1 from pg_trigger where tgname = 'zz_visit_reply_to_operators' and tgrelid = 'public.admin_messages'::regclass and not tgisinternal) then
    v_present := v_present || 'trigger zz_visit_reply_to_operators'::text;
  else
    v_missing := v_missing || 'trigger zz_visit_reply_to_operators'::text;
  end if;
  -- 同名で引数の違う関数（手作業で作られたもの等）も、途中の状態として扱う。
  select count(*) into v_other from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = any(v_new_names)
      and p.oid <> all(array(select to_regprocedure(x)::oid from unnest(v_new_fns) x where to_regprocedure(x) is not null));
  if v_other > 0 then v_problems := v_problems || format('同名で引数の違う関数が%s件あります', v_other); end if;

  if cardinality(v_present) = 0 and cardinality(v_problems) = 0 then
    return;   -- 未適用: このまま適用する
  end if;

  if cardinality(v_missing) = 0 then
    foreach f in array v_new_fns[1:2] loop
      if not has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute') then
        v_problems := v_problems || format('%s の実行権限が想定と違います', f);
      end if;
    end loop;
    if has_function_privilege('authenticated', v_new_fns[3], 'execute') then
      v_problems := v_problems || '_notify_visit_reply_to_operators に実行権限が付いています'::text;
    end if;
    if cardinality(v_problems) = 0 then
      raise exception '0140 適用済み: 変更は行っていません（再実行は不要です）。';
    end if;
  end if;

  raise exception '0140 中止（途中まで適用された状態）: 成功扱いにせず、何も変更していません。'
    using detail = format('0140になっているもの: %s / まだのもの: %s / 想定と違う点: %s',
      coalesce(nullif(array_to_string(v_present, ', '), ''), 'なし'),
      coalesce(nullif(array_to_string(v_missing, ', '), ''), 'なし'),
      coalesce(nullif(array_to_string(v_problems, ', '), ''), 'なし')),
    hint = '自動では補完しません。どの段階で止まったかを確認し、足りないものだけを個別に作るか、運営責任者の判断で戻してください。';
end $$;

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

-- サロン（受信者）に返すのは公開プロフィール・相性の結果・この店舗のスカウト履歴だけ。
-- 美容師のユーザーID・店舗ID・画像の保存パス（ユーザーIDを含む）は返さない。相性はここで受信者本人の権限のまま計算する。
-- 相性が計算できない場合（サロン以外の受信者など）も、プロフィールは表示できるよう match を null にする。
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
  left join public.stylist_private pr on pr.user_id = r.stylist_user_id
  where r.id = p_id and public.is_admin_operator();
$$;
revoke all on function public.admin_get_visit_participants(uuid) from public, anon;
grant execute on function public.admin_get_visit_participants(uuid) to authenticated;
-- 両当事者からの受付案件への返信を、担当者を含めた運営チームの通知欄へ届ける。
-- 0138の既存通知が同じ受信者にある場合は、同じメッセージIDで重複登録されない。
-- 通知の作成に失敗しても、返信そのものの保存は止めない（既存の通知トリガーと同じく警告だけ残す）。
create function public._notify_visit_reply_to_operators()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_request_id uuid;
  v_audience text;
  v_store text;
  v_stylist text;
begin
  if new.kind <> 'from_recipient' then return new; end if;
  begin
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
      coalesce(v_store, '店舗') || ' ／ ' || coalesce(v_stylist, '美容師'),
      'admin_message', new.id, '/admin/visit-requests/' || v_request_id::text);
  exception when others then
    raise warning '_notify_visit_reply_to_operators failed (message %, thread %): % [%]', new.id, new.thread_id, sqlerrm, sqlstate;
  end;
  return new;
end $$;
revoke all on function public._notify_visit_reply_to_operators() from public, anon, authenticated;
create trigger zz_visit_reply_to_operators after insert on public.admin_messages
for each row when (new.kind = 'from_recipient') execute function public._notify_visit_reply_to_operators();
commit;
