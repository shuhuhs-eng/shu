-- 0142 適用前の関数の定義（本番の事前確認の結果をそのまま保存したもの）。
-- 0142 を戻す必要があるときの資料。削除したテーブルは0件だったため、戻すときはバックアップから復元する。
-- ※このファイルは単体で実行するためのものではない（削除したテーブル・列を参照する）。

-- _email_link_path(p_type text, p_link text)
CREATE OR REPLACE FUNCTION public._email_link_path(p_type text, p_link text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    when p_link is not null and p_link ~ '^/[^/\\\s]' and p_link !~ '[\\\s]' and char_length(p_link) <= 500 then p_link
    when p_type in ('hiring_interview_scheduled', 'hiring_interview_rescheduled', 'hiring_status_updated', 'hiring_offered', 'hiring_hired') then '/stylist/applications'
    when p_type = 'hiring_declined_by_stylist' then '/salon/company'
    when p_type in ('salary_offer_received', 'salary_offer_revised') then '/stylist/offers'
    when p_type in ('salary_offer_accepted', 'salary_offer_revision_requested', 'salary_offer_declined', 'stylist_interest_received') then '/salon/mypage#interests'
    when p_type = 'age_disclosure_requested' then '/stylist/age-requests'
    when p_type = 'age_disclosure_approved' then '/salon/mypage'
    when p_type in ('evidence_verified', 'evidence_rejected') then '/stylist/match-profile#evidence'
    when p_type = 'scout_received' then '/stylist/scouts'
    when p_type = 'scout_responded' then '/salon/mypage'
    when p_type = 'message_received' then null
    else null end
$function$;

-- _email_notification_store(p_notification_id uuid)
CREATE OR REPLACE FUNCTION public._email_notification_store(p_notification_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n public.notifications; v uuid; m text[];
begin
  select * into n from public.notifications where id = p_notification_id;
  if not found then return null; end if;
  if n.type = 'stylist_interest_received' then
    select i.store_id into v from public.stylist_salon_interests i where i.id = n.related_entity_id;
    if v is null then
      m := regexp_match(coalesce(n.link_path, ''), '^/salon/stores/([0-9a-fA-F-]{36})/');
      if m is not null then v := m[1]::uuid; end if;
    end if;
    return v;
  elsif n.type = 'scout_responded' or n.type = 'scout_received' then
    select s.store_id into v from public.scouts s where s.id = n.related_entity_id;
    return v;
  elsif n.type like 'salary_offer%' then
    select o.store_id into v from public.salary_offers o where o.id = n.related_entity_id;
    return v;
  elsif n.type like 'hiring\_%' escape '\' then
    select p.store_id into v from public.store_hiring_process_events e join public.store_hiring_processes p on p.id = e.hiring_process_id where e.id = n.related_entity_id;
    return v;
  elsif n.type like 'age\_disclosure%' escape '\' then
    select r.store_id into v from public.age_disclosure_requests r where r.id = n.related_entity_id;
    return v;
  end if;
  return null;
end;
$function$;

-- _email_recipient_entitled(p_notification_id uuid)
CREATE OR REPLACE FUNCTION public._email_recipient_entitled(p_notification_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n public.notifications; v_store uuid; v_thread uuid; v_kind text; v_u uuid; v_ok boolean; v_vrid uuid;
begin
  select * into n from public.notifications where id = p_notification_id;
  if not found then return false; end if;
  v_u := n.user_id;
  if n.type = 'scout_received' then
    return exists (select 1 from public.scouts s where s.id = n.related_entity_id and s.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type in ('salary_offer_received', 'salary_offer_revised') then
    return exists (select 1 from public.salary_offers o where o.id = n.related_entity_id and o.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type in ('evidence_verified', 'evidence_rejected') then
    return exists (select 1 from public.stylist_evidence_documents d where d.id = n.related_entity_id and d.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type = 'age_disclosure_requested' then
    return exists (select 1 from public.age_disclosure_requests r where r.id = n.related_entity_id and r.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type in ('hiring_interview_scheduled', 'hiring_interview_rescheduled', 'hiring_status_updated', 'hiring_offered', 'hiring_hired') then
    return exists (select 1 from public.store_hiring_process_events e join public.store_hiring_processes p on p.id = e.hiring_process_id where e.id = n.related_entity_id and p.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type = 'hiring_declined_by_stylist' then
    v_store := public._email_notification_store(n.id);
    return v_store is not null and exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u);
  elsif n.type = 'age_disclosure_approved' then
    v_store := public._email_notification_store(n.id);
    return v_store is not null and exists (select 1 from public.age_disclosure_requests r where r.id = n.related_entity_id and r.requested_by = v_u)
       and exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u);
  elsif n.type in ('salary_offer_accepted', 'salary_offer_revision_requested', 'salary_offer_declined') then
    select (o.salon_user_id = v_u), o.store_id into v_ok, v_store from public.salary_offers o where o.id = n.related_entity_id;
    if v_ok is not true then return false; end if;
    if v_store is not null then return exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u); end if;
    return exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'salon');
  elsif n.type = 'scout_responded' then
    select s.store_id, (s.salon_user_id = v_u) into v_store, v_ok from public.scouts s where s.id = n.related_entity_id;
    if not found then return false; end if;
    if v_store is not null then return exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u); end if;
    return v_ok is true and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'salon');   -- 店舗に紐付かない旧スカウトは送信者本人へ
  elsif n.type = 'stylist_interest_received' then
    v_store := public._email_notification_store(n.id);
    if v_store is null then return false; end if;       -- 希望通知は店舗が特定できなければ送らない
    return exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u);
  elsif n.type = 'party_report_requested' then
    return exists (select 1 from public.party_report_requests rq join public.party_report_cases pc on pc.id = rq.case_id where rq.id = n.related_entity_id
      and ((rq.party = 'stylist' and pc.stylist_user_id = v_u and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist'))
        or (rq.party = 'salon' and exists (select 1 from public.store_hiring_staff_recipients(pc.store_id) x where x.user_id = v_u))));
  elsif n.type in ('visit_request_received', 'ops_offer_received', 'party_report_matched', 'party_report_mismatch') then
    -- 運営向け（0136で追加。0135では対象外のため運営メールが送信直前に取り消されていた）: 運営者または有効な運営スタッフ本人のみ
    return exists (select 1 from public.platform_admins a where a.user_id = v_u) or exists (select 1 from public.admin_staff st where st.user_id = v_u and st.status = 'active');
  elsif n.type = 'message_received' then
    select m.thread_id, m.kind into v_thread, v_kind from public.admin_messages m where m.id = n.related_entity_id;
    if v_thread is null then return false; end if;
    if v_kind = 'from_recipient' then
      -- ★0138の変更点: platform_admins本人は従来どおり常にentitled。
      if exists (select 1 from public.platform_admins a where a.user_id = v_u) then return true; end if;
      -- 加えて、受付案件(visit_request_id)に紐づくスレッドでは、この通知の
      -- 本来の宛先(n.user_id=v_u)が今もvalidなら、platform_admins以外の
      -- 運営スタッフでもentitled（対象はこの1名だけ。他のスタッフを新たに
      -- entitledにするものではない）。
      select visit_request_id into v_vrid from public.admin_threads where id = v_thread;
      return v_vrid is not null and public._email_admin_valid(v_u);
    end if;
    return public._admin_thread_visible_to(v_thread, v_u);
  end if;
  return false;   -- interview_action_required（現在作成元なし）・未知の種別は送らない
end;
$function$;

-- _email_template_key(p_type text, p_entity_type text, p_entity_id uuid)
CREATE OR REPLACE FUNCTION public._email_template_key(p_type text, p_entity_type text, p_entity_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_kind text; v_status text;
begin
  if p_type = 'stylist_interest_received' then
    select i.kind into v_kind from public.stylist_salon_interests i where i.id = p_entity_id;
    return case v_kind when 'visit' then 'interest_visit' when 'trial' then 'interest_trial' when 'interview' then 'interest_interview' else 'interest_generic' end;
  elsif p_type = 'visit_request_received' then return 'ops_visit_request';
  elsif p_type = 'ops_offer_received' then return 'ops_offer';
  elsif p_type = 'party_report_requested' then return 'report_request';
  elsif p_type in ('party_report_matched', 'party_report_mismatch') then return 'ops_report';
  elsif p_type = 'scout_received' then return 'scout_received';
  elsif p_type = 'scout_responded' then
    select s.response_status into v_status from public.scouts s where s.id = p_entity_id;
    return case v_status when 'visit_requested' then 'scout_reply_visit' when 'trial_requested' then 'scout_reply_trial' when 'interview_requested' then 'scout_reply_interview' else 'scout_reply_other' end;
  elsif p_type = 'hiring_interview_scheduled' then return 'hiring_interview';
  elsif p_type = 'hiring_interview_rescheduled' then return 'hiring_interview_changed';
  elsif p_type in ('hiring_status_updated', 'hiring_offered', 'hiring_hired', 'hiring_declined_by_stylist') then return 'hiring_update';
  elsif p_type = 'message_received' then
    select m.kind into v_kind from public.admin_messages m where m.id = p_entity_id;
    return case v_kind when 'from_recipient' then 'message_reply_received' else 'message_received' end;
  elsif p_type in ('salary_offer_received', 'salary_offer_revised', 'salary_offer_accepted', 'salary_offer_revision_requested', 'salary_offer_declined') then return 'offer_update';
  elsif p_type in ('evidence_verified', 'evidence_rejected') then return 'evidence_update';
  elsif p_type in ('age_disclosure_requested', 'age_disclosure_approved') then return 'age_disclosure_update';
  elsif p_type = 'interview_action_required' then return 'action_required';
  end if;
  return null;
end;
$function$;

-- _notify_on_salary_offer_created()
CREATE OR REPLACE FUNCTION public._notify_on_salary_offer_created()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_store text;
begin
  begin
    select s.store_name into v_store from public.salon_stores s where s.id = new.store_id;
    if v_store is null then select p.salon_name into v_store from public.salon_profiles p where p.user_id = new.salon_user_id; end if;
    v_store := coalesce(v_store, 'サロン');
    perform public._notify_operators('ops_offer_received', 'オファーが送信されました',
      v_store || 'から美容師へオファーが送信されました。自由記入文がある場合は確認待ちに入っています。', 'salary_offer', new.id, '/admin/offer-messages?status=pending');
    if exists (select 1 from auth.users where id = new.stylist_user_id) then
      insert into public.notifications (user_id, type, title, message, related_entity_type, related_entity_id, link_path)
      values (new.stylist_user_id, 'salary_offer_received', 'オファーが届きました', v_store || 'からオファーが届きました。運営からご連絡いたします。', 'salary_offer', new.id, '/stylist/offers')
      on conflict (user_id, type, related_entity_id) do nothing;
    end if;
  exception when others then
    raise warning '_notify_on_salary_offer_created failed (offer %): % [%]', new.id, sqlerrm, sqlstate;
  end;
  return new;
end $function$;

-- _org_suspension_guard()
CREATE OR REPLACE FUNCTION public._org_suspension_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_org uuid;
begin
  if tg_table_name = 'salon_stores' then v_org := new.organization_id;
  elsif tg_table_name = 'scout_send_requests' then v_org := new.organization_id;
  elsif tg_table_name = 'stripe_checkout_records' then
    if new.purpose not in ('monthly_subscription', 'scout_credits') then return new; end if;   -- 採用料の支払い・カード登録は止めない
    v_org := new.organization_id;
  elsif tg_table_name = 'salon_store_profiles' then
    if new.visibility is distinct from 'PUBLIC' then return new; end if;
    if tg_op = 'UPDATE' and old.visibility is not distinct from 'PUBLIC' then return new; end if;   -- すでに公開の行の他の更新は対象外
    select organization_id into v_org from public.salon_stores where id = new.store_id;
  elsif tg_table_name = 'scouts' then
    if new.store_id is not null then select organization_id into v_org from public.salon_stores where id = new.store_id;
    elsif exists (select 1 from public.organization_members m join public.organization_suspensions s on s.organization_id = m.organization_id where m.user_id = new.salon_user_id) then v_org := (select m.organization_id from public.organization_members m join public.organization_suspensions s on s.organization_id = m.organization_id where m.user_id = new.salon_user_id limit 1);
    end if;
  else   -- salary_offers / store_hiring_processes / age_disclosure_requests（いずれも store_id）
    if new.store_id is not null then select organization_id into v_org from public.salon_stores where id = new.store_id; end if;
  end if;
  if v_org is not null and exists (select 1 from public.organization_suspensions where organization_id = v_org) then
    raise exception 'organization is suspended' using errcode = 'P0001', hint = 'org_suspended';
  end if;
  return new;
end $function$;

-- _salary_offer_hold_message()
CREATE OR REPLACE FUNCTION public._salary_offer_hold_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.salon_message is not null then
    new.salon_message_pending := new.salon_message; new.salon_message := null; new.message_review_status := 'pending';
  end if;
  if new.performance_condition is not null then
    new.performance_condition_pending := new.performance_condition; new.performance_condition := '（成果条件の文は、運営が確認中です）'; new.message_review_status := 'pending';
  end if;
  return new;
end $function$;

-- add_hiring_candidate(p_store_id uuid, p_stylist_user_id uuid, p_internal_note text)
CREATE OR REPLACE FUNCTION public.add_hiring_candidate(p_store_id uuid, p_stylist_user_id uuid, p_internal_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_note text := nullif(trim(coalesce(p_internal_note, '')), '');
  v_offer_id uuid;
  v_scout_id uuid;
  v_source text;
  v_row public.store_hiring_processes;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'salon') then
    raise exception 'caller is not a salon';
  end if;
  if not public.can_manage_store_hiring(p_store_id) then
    raise exception 'store not found or not accessible';
  end if;
  -- ★0044: 新規候補者の追加は、停止/解約中は受け付けない。
  perform public.assert_store_recruiting_allowed(p_store_id);
  if not exists (select 1 from public.user_roles where user_id = p_stylist_user_id and role = 'stylist') then
    raise exception 'target is not a stylist';
  end if;

  -- 接点の確認と起点の決定（給与オファー > スカウト > Interest の順で採用）。
  select id into v_offer_id from public.salary_offers
  where store_id = p_store_id and stylist_user_id = p_stylist_user_id
    and status in ('accepted', 'revision_requested')
  order by created_at desc limit 1;

  select id into v_scout_id from public.scouts
  where store_id = p_store_id and stylist_user_id = p_stylist_user_id
    and response_status in ('visit_requested', 'trial_requested', 'interview_requested', 'interested', 'question')
  order by sent_at desc limit 1;

  -- sourceに対応するIDだけを保存する（他方は必ずnull）。
  if v_offer_id is not null then
    v_source := 'salary_offer';
    v_scout_id := null;
  elsif v_scout_id is not null then
    v_source := 'scout';
    v_offer_id := null;
  elsif exists (
    select 1 from public.stylist_salon_interests
    where store_id = p_store_id and stylist_user_id = p_stylist_user_id
  ) then
    v_source := 'interest';
  else
    raise exception 'no engagement with this stylist';
  end if;

  -- 重複はunique(store_id, stylist_user_id)に委ねる前に、分かりやすく拒否する。
  if exists (
    select 1 from public.store_hiring_processes
    where store_id = p_store_id and stylist_user_id = p_stylist_user_id
  ) then
    raise exception 'candidate already exists for this store';
  end if;

  insert into public.store_hiring_processes (
    store_id, stylist_user_id, status, source, source_scout_id, source_salary_offer_id,
    internal_note, created_by_user_id, updated_by_user_id
  ) values (
    p_store_id, p_stylist_user_id, 'contacting', v_source, v_scout_id, v_offer_id,
    v_note, v_uid, v_uid
  ) returning * into v_row;

  insert into public.store_hiring_process_events (
    hiring_process_id, event_type, from_status, to_status, actor_user_id, actor_kind, internal_note
  ) values (v_row.id, 'candidate_added', null, 'contacting', v_uid, 'store', v_note);

  return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'source', v_row.source);
end;
$function$;

-- admin_get_stylist(p_user_id uuid)
CREATE OR REPLACE FUNCTION public.admin_get_stylist(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
  if not public.is_platform_admin() then raise exception 'admin access required'; end if;
  -- 美容師アカウントのみ（サロン・運営者のIDは「見つからない」）
  if not public._admin_is_stylist_account(p_user_id) then raise exception 'stylist not found'; end if;
  select jsonb_build_object(
    'user_id', p.id, 'email', u.email::text, 'onboarding_step', p.onboarding_step, 'created_at', p.created_at,
    'registration_state', case when exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.role = 'stylist') then 'completed'
                               when sp.user_id is not null then 'in_progress' else 'no_profile' end,
    'full_name', pr.full_name, 'public_name', sp.public_name, 'visibility', sp.visibility::text,
    'residence_prefecture', nullif(trim(sp.prefecture), ''),
    'desired_work_location', nullif(trim(sp.desired_work_location), ''),
    'experience_years', sp.experience_years, 'current_position', sp.current_position, 'specialties', coalesce(sp.specialties, '{}'),
    'employment_type', sp.employment_type::text, 'job_change_intent', sp.job_change_intent::text, 'bio', sp.bio,
    'updated_at', sp.updated_at,
    'diagnosis', (select jsonb_build_object('type_id', d.type_id, 'type_name', d.type_name, 'diagnosed_at', d.created_at)
                  from public.diagnosis_results d where d.user_id = p.id and d.mode = 'stylist' order by d.created_at desc, d.id desc limit 1),
    'preference_status', (select pp.status::text from public.stylist_preference_profiles pp where pp.stylist_user_id = p.id),
    'evidence', (select coalesce(jsonb_object_agg(review_status, n), '{}'::jsonb)
                 from (select review_status, count(*) n from public.stylist_evidence_documents where stylist_user_id = p.id group by review_status) e),
    'hiring_processes', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'store_id', h.store_id, 'store_name', s.store_name, 'organization_name', o.name, 'status', h.status, 'source', h.source, 'updated_at', h.updated_at) order by h.updated_at desc, h.id desc)
                                  from public.store_hiring_processes h join public.salon_stores s on s.id = h.store_id join public.salon_organizations o on o.id = s.organization_id
                                  where h.stylist_user_id = p.id), '[]'::jsonb)
  ) into v_result
  from public.profiles p join auth.users u on u.id = p.id
  left join public.stylist_profiles sp on sp.user_id = p.id left join public.stylist_private pr on pr.user_id = p.id
  where p.id = p_user_id;
  if v_result is null then raise exception 'stylist not found'; end if;
  return v_result;
end;
$function$;

-- admin_list_offer_messages(p_status text)
CREATE OR REPLACE FUNCTION public.admin_list_offer_messages(p_status text DEFAULT 'pending'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not public.is_admin_operator() then raise exception 'admin access required'; end if;
  if p_status is not null and p_status not in ('pending','approved','rejected') then raise exception 'invalid status'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('offer_id', o.id, 'store_name', st.store_name, 'stylist_public_name', sp.public_name, 'status', o.message_review_status,
      'pending_text', o.salon_message_pending, 'shown_text', o.salon_message, 'pending_condition', o.performance_condition_pending, 'shown_condition', case when o.message_review_status = 'approved' then o.performance_condition else null end, 'performance_addition', o.performance_addition, 'created_at', o.created_at, 'reviewed_at', o.message_reviewed_at) order by o.created_at desc)
    from public.salary_offers o left join public.salon_stores st on st.id = o.store_id left join public.stylist_profiles sp on sp.user_id = o.stylist_user_id
    where o.message_review_status <> 'none' and (p_status is null or o.message_review_status = p_status)), '[]'::jsonb);
end $function$;

-- admin_review_offer_message(p_offer_id uuid, p_decision text, p_text text, p_note text, p_condition_text text)
CREATE OR REPLACE FUNCTION public.admin_review_offer_message(p_offer_id uuid, p_decision text, p_text text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_condition_text text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid(); o public.salary_offers; v_text text := nullif(btrim(coalesce(p_text, '')), ''); v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_cond text := nullif(btrim(coalesce(p_condition_text, '')), '');
begin
  if not public.is_admin_operator() then raise exception 'admin access required'; end if;
  if v_cond is not null and char_length(v_cond) > 500 then raise exception 'text too long'; end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then raise exception 'invalid decision'; end if;
  if v_text is not null and char_length(v_text) > 500 then raise exception 'text too long'; end if;
  if v_note is not null and char_length(v_note) > 500 then raise exception 'note too long'; end if;
  select * into o from public.salary_offers where id = p_offer_id for update;
  if not found or o.message_review_status <> 'pending' then raise exception 'offer message is not pending'; end if;
  update public.salary_offers set message_review_status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
    salon_message = case when p_decision = 'approve' then coalesce(v_text, o.salon_message_pending) else null end,
    performance_condition = case when o.performance_condition_pending is null then o.performance_condition when p_decision = 'approve' then coalesce(v_cond, o.performance_condition_pending) else '（成果条件の文は、運営の確認により表示されていません）' end,
    message_reviewed_by = v_uid, message_reviewed_at = now(), message_review_note = v_note where id = o.id;
  insert into public.admin_audit_events (actor_user_id, action, target_type, target_id, store_id, after_value)
    values (v_uid, 'offer_message_' || p_decision, 'offer', o.id, o.store_id, jsonb_build_object('edited', v_text is not null or v_cond is not null, 'condition_reviewed', o.performance_condition_pending is not null));
end $function$;

-- backfill_legacy_salary_offer_store_context()
CREATE OR REPLACE FUNCTION public.backfill_legacy_salary_offer_store_context()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_store_id uuid;
begin
  if new.store_id is null then
    select store_id into v_store_id
    from public.salon_onboarding_assignments
    where user_id = new.salon_user_id;

    if v_store_id is not null then
      new.store_id := v_store_id;
    end if;
  end if;

  if new.created_by_user_id is null then
    new.created_by_user_id := new.salon_user_id;
  end if;

  return new;
end;
$function$;

-- block_salary_offer_insert_when_paused()
CREATE OR REPLACE FUNCTION public.block_salary_offer_insert_when_paused()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if coalesce((select paused from public.feature_pauses where feature = 'salary_offer_presentation'), true) then
    raise exception 'salary offer presentation is currently paused';
  end if;
  return new;
end;
$function$;

-- create_salary_offer(p_stylist_user_id uuid, p_monthly_guarantee integer, p_performance_addition integer, p_guarantee_months integer, p_performance_condition text, p_salon_message text)
CREATE OR REPLACE FUNCTION public.create_salary_offer(p_stylist_user_id uuid, p_monthly_guarantee integer, p_performance_addition integer, p_guarantee_months integer, p_performance_condition text, p_salon_message text)
 RETURNS salary_offers
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_row public.salary_offers;
  v_condition text := nullif(trim(coalesce(p_performance_condition, '')), '');
  v_salon_name text;
  v_is_revision boolean;
begin
  if not exists (select 1 from public.user_roles where user_id=v_uid and role='salon') then raise exception 'caller is not a salon'; end if;
  -- ★0044: 旧版経由でも契約制限を迂回できないようにする。
  perform public.assert_user_recruiting_allowed(v_uid);
  if not exists (select 1 from public.stylist_salon_interests where salon_user_id=v_uid and stylist_user_id=p_stylist_user_id) then raise exception 'interest required'; end if;
  if not exists (select 1 from public.stylist_match_profiles where stylist_user_id=p_stylist_user_id and wants_performance_offer and verification_status='verified') then raise exception 'verified opt-in profile required'; end if;
  if coalesce(p_performance_addition, 0) > 0 and v_condition is null then
    raise exception 'performance condition required when performance addition is greater than zero';
  end if;

  v_is_revision := exists (select 1 from public.salary_offers where salon_user_id=v_uid and stylist_user_id=p_stylist_user_id);

  insert into public.salary_offers(salon_user_id,stylist_user_id,monthly_guarantee,performance_addition,performance_condition,guarantee_months,salon_message)
  values(v_uid,p_stylist_user_id,p_monthly_guarantee,coalesce(p_performance_addition,0),v_condition,p_guarantee_months,nullif(trim(coalesce(p_salon_message,'')),''))
  returning * into v_row;

  select salon_name into v_salon_name from public.salon_profiles where user_id = v_uid;
  v_salon_name := coalesce(v_salon_name, 'サロン');
  perform public.create_notification(
    p_stylist_user_id,
    case when v_is_revision then 'salary_offer_revised' else 'salary_offer_received' end,
    case when v_is_revision then v_salon_name || 'から給与条件が再提示されました' else v_salon_name || 'から給与条件が届きました' end,
    case when v_is_revision then v_salon_name || 'から新しい給与条件が再提示されました。内容をご確認ください。'
         else v_salon_name || 'から月額保証' || v_row.monthly_guarantee::text || '円の給与条件が届きました。' end,
    'salary_offer', v_row.id
  );

  return v_row;
end;
$function$;

-- create_salary_offer_v2(p_store_id uuid, p_stylist_user_id uuid, p_monthly_guarantee integer, p_performance_addition integer, p_guarantee_months integer, p_performance_condition text, p_salon_message text)
CREATE OR REPLACE FUNCTION public.create_salary_offer_v2(p_store_id uuid, p_stylist_user_id uuid, p_monthly_guarantee integer, p_performance_addition integer, p_guarantee_months integer, p_performance_condition text, p_salon_message text)
 RETURNS salary_offers
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_row public.salary_offers;
  v_condition text := nullif(trim(coalesce(p_performance_condition, '')), '');
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'salon') then
    raise exception 'caller is not a salon';
  end if;

  -- ★店舗アクセス権はis_store_accessible()のみで判定する。
  -- auth.uid() = store_idという扱いは一切しない。
  if not public.is_store_accessible(p_store_id) then
    raise exception 'store not found or not accessible';
  end if;

  -- ★0079: 書き込み（スカウト送信・条件提示）は、閲覧専用（store_members.role = 'viewer'）を除く
  -- 書き込み権限者に限る。判定は既存の can_manage_store_hiring（0037。選考管理・年齢開示依頼・
  -- サロンらしさ追加回答の保存と同じ規則）を再利用し、権限ロジックを複製しない。
  -- is_store_accessible は閲覧用として維持する。
  if not public.can_manage_store_hiring(p_store_id) then
    raise exception 'store write permission required';
  end if;

  -- ★0044: 契約状態による新規採用活動の制御（store_id → organization で判定）。
  perform public.assert_store_recruiting_allowed(p_store_id);

  -- ★Interest確認はstore単位（salon_user_idは見ない）。0032で
  -- backfill済みの初期店舗Interestもstore_idが設定済みのため、
  -- そのままこの前提条件として認識できる。
  if not exists (
    select 1 from public.stylist_salon_interests
    where store_id = p_store_id and stylist_user_id = p_stylist_user_id
  ) then
    raise exception 'interest required';
  end if;

  -- ★既存create_salary_offer()と完全に同一のevidence/verification条件。
  if not exists (
    select 1 from public.stylist_match_profiles
    where stylist_user_id = p_stylist_user_id
      and wants_performance_offer
      and verification_status = 'verified'
  ) then
    raise exception 'verified opt-in profile required';
  end if;

  if coalesce(p_performance_addition, 0) > 0 and v_condition is null then
    raise exception 'performance condition required when performance addition is greater than zero';
  end if;

  -- ★actor/store/targetを明確に分離して保存する。
  --   salon_user_id      = v_uid（旧互換のため、NULLにしない）
  --   created_by_user_id = v_uid（実際にこのRPCを呼んだ担当者）
  --   store_id           = p_store_id（採用活動の主体）
  insert into public.salary_offers (
    salon_user_id, stylist_user_id, monthly_guarantee, performance_addition,
    performance_condition, guarantee_months, salon_message,
    store_id, created_by_user_id
  ) values (
    v_uid, p_stylist_user_id, p_monthly_guarantee, coalesce(p_performance_addition, 0),
    v_condition, p_guarantee_months, nullif(trim(coalesce(p_salon_message, '')), ''),
    p_store_id, v_uid
  )
  returning * into v_row;

  return v_row;
end;
$function$;

-- delete_stylist_evidence_document(p_document_id uuid)
CREATE OR REPLACE FUNCTION public.delete_stylist_evidence_document(p_document_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_path text;
begin
  if public._ops_staff_account(auth.uid()) then raise exception 'operations accounts cannot use stylist features' using errcode = '42501'; end if;
  delete from public.stylist_evidence_documents
  where id = p_document_id and stylist_user_id = v_uid
  returning storage_path into v_path;
  if v_path is null then raise exception 'document not found'; end if;
  update public.stylist_match_profiles
  set average_ticket = average_ticket
  where stylist_user_id = v_uid;
  return v_path;
end;
$function$;

-- email_template_keys()
CREATE OR REPLACE FUNCTION public.email_template_keys()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
AS $function$ select array['interest_visit','interest_trial','interest_generic','interest_interview','scout_received','scout_reply_visit','scout_reply_trial','scout_reply_other','scout_reply_interview','hiring_interview','hiring_interview_changed','hiring_update',
  'message_received','message_reply_received','offer_update','evidence_update','age_disclosure_update','action_required','cancel_interest_visit','cancel_interest_trial','cancel_interest_generic','cancel_interest_interview','ops_visit_request','ops_offer','report_request','ops_report'] $function$;

-- get_admin_evidence_queue()
CREATE OR REPLACE FUNCTION public.get_admin_evidence_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb;
begin
  if not public.is_platform_admin() then raise exception 'admin access required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'stylist_user_id', d.stylist_user_id,
    'public_name', sp.public_name,
    'document_type', d.document_type,
    'storage_path', d.storage_path,
    'original_file_name', d.original_file_name,
    'review_status', d.review_status,
    'review_reason', d.review_reason,
    'review_note', d.review_note,
    'created_at', d.created_at,
    'reviewed_at', d.reviewed_at,
    'declared_metrics', jsonb_build_object(
      'evidence_period_months', mp.evidence_period_months,
      'avg_monthly_technical_sales', mp.avg_monthly_technical_sales,
      'avg_monthly_clients', mp.avg_monthly_clients,
      'avg_monthly_named_clients', mp.avg_monthly_named_clients,
      'average_ticket', mp.average_ticket,
      'expected_transfer_clients', mp.expected_transfer_clients
    )
  ) order by case d.review_status when 'submitted' then 0 when 'rejected' then 1 else 2 end, d.created_at), '[]'::jsonb)
  into v_result
  from public.stylist_evidence_documents d
  join public.stylist_profiles sp on sp.user_id = d.stylist_user_id
  join public.stylist_match_profiles mp on mp.stylist_user_id = d.stylist_user_id;
  return v_result;
end;
$function$;

-- get_company_hiring_analytics(p_organization_id uuid)
CREATE OR REPLACE FUNCTION public.get_company_hiring_analytics(p_organization_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'salon') then
    raise exception 'caller is not a salon';
  end if;

  -- 会社分析に入れる役割（company_owner / company_admin / recruiting_admin / area_manager）。
  -- store_manager / recruiter / viewer（店舗レベルの役割のみ）は拒否。
  if not exists (
    select 1 from public.organization_members om
    where om.user_id = v_uid
      and om.role in ('company_owner', 'company_admin', 'recruiting_admin', 'area_manager')
      and (p_organization_id is null or om.organization_id = p_organization_id)
  ) then
    raise exception 'company analytics not accessible';
  end if;

  -- 読み取り専用（STABLE）のため、一時テーブルは使わず1つのクエリ（CTE）で集計する。
  with scope as (
    select s.id as store_id, s.store_name, s.organization_id, o.name as organization_name
    from public.salon_stores s
    join public.salon_organizations o on o.id = s.organization_id
    where (p_organization_id is null or s.organization_id = p_organization_id)
      and (
        exists (
          select 1 from public.organization_members om
          where om.organization_id = s.organization_id and om.user_id = v_uid
            and om.role in ('company_owner', 'company_admin', 'recruiting_admin')
        )
        or (
          exists (
            select 1 from public.organization_members om
            where om.organization_id = s.organization_id and om.user_id = v_uid and om.role = 'area_manager'
          )
          and exists (
            select 1 from public.store_members sm where sm.store_id = s.id and sm.user_id = v_uid
          )
        )
      )
  ),
  base as (
    select p.id, p.store_id, p.stylist_user_id, p.source, p.status, p.updated_at, p.interview_at
    from public.store_hiring_processes p
    join scope on scope.store_id = p.store_id
  ),
  ev as (
    select e.hiring_process_id,
           max(greatest(public.hiring_stage_rank(e.to_status), public.hiring_stage_rank(e.from_status))) as mr
    from public.store_hiring_process_events e
    join base on base.id = e.hiring_process_id
    group by e.hiring_process_id
  ),
  proc as (
    -- 1 process = 1 candidate。到達順位 = max(履歴の最大順位, 現在statusの順位)。
    select b.id as process_id, b.store_id, b.stylist_user_id, b.source, b.status,
           b.updated_at, b.interview_at,
           greatest(public.hiring_stage_rank(b.status), coalesce(ev.mr, 0)) as rk
    from base b
    left join ev on ev.hiring_process_id = b.id
  ),
  tot as (
    select jsonb_build_object(
      'candidate_count', count(*),
      'interview_reached_count', count(*) filter (where rk >= 2),
      'interview_completed_count', count(*) filter (where rk >= 3),
      'selection_count', count(*) filter (where rk >= 4),
      'offered_count', count(*) filter (where rk >= 5),
      'hired_count', count(*) filter (where rk >= 6),
      'declined_count', count(*) filter (where status = 'declined'),
      'rejected_count', count(*) filter (where status = 'rejected')
    ) as j
    from proc
  ),
  src_agg as (
    select source,
           count(*) as candidate_count,
           count(*) filter (where rk >= 2) as interview_reached_count,
           count(*) filter (where rk >= 3) as interview_completed_count,
           count(*) filter (where rk >= 5) as offered_count,
           count(*) filter (where rk >= 6) as hired_count
    from proc
    group by source
  ),
  by_source as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'source', src.source,
      'candidate_count', coalesce(a.candidate_count, 0),
      'interview_reached_count', coalesce(a.interview_reached_count, 0),
      'interview_completed_count', coalesce(a.interview_completed_count, 0),
      'offered_count', coalesce(a.offered_count, 0),
      'hired_count', coalesce(a.hired_count, 0)
    ) order by src.ord), '[]'::jsonb) as j
    from (values ('interest', 1), ('scout', 2), ('salary_offer', 3)) as src(source, ord)
    left join src_agg a on a.source = src.source
  ),
  store_agg as (
    select store_id,
           count(*) as candidate_count,
           count(*) filter (where rk >= 2) as interview_reached_count,
           count(*) filter (where rk >= 3) as interview_completed_count,
           count(*) filter (where rk >= 4) as selection_count,
           count(*) filter (where rk >= 5) as offered_count,
           count(*) filter (where rk >= 6) as hired_count,
           count(*) filter (where status = 'declined') as declined_count,
           count(*) filter (where status = 'rejected') as rejected_count
    from proc
    group by store_id
  ),
  by_store as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'store_id', sc.store_id,
      'store_name', sc.store_name,
      'organization_id', sc.organization_id,
      'organization_name', sc.organization_name,
      'candidate_count', coalesce(a.candidate_count, 0),
      'interview_reached_count', coalesce(a.interview_reached_count, 0),
      'interview_completed_count', coalesce(a.interview_completed_count, 0),
      'selection_count', coalesce(a.selection_count, 0),
      'offered_count', coalesce(a.offered_count, 0),
      'hired_count', coalesce(a.hired_count, 0),
      'declined_count', coalesce(a.declined_count, 0),
      'rejected_count', coalesce(a.rejected_count, 0)
    ) order by sc.organization_name, sc.store_name, sc.store_id), '[]'::jsonb) as j
    from scope sc
    left join store_agg a on a.store_id = sc.store_id
  ),
  att as (
    -- 要確認候補の生データ（進行中のみ）。しきい値の判定はUI側（DBに固定しない）。
    select coalesce(jsonb_agg(jsonb_build_object(
      'process_id', pr.process_id,
      'store_id', pr.store_id,
      'store_name', sc.store_name,
      'stylist_name', sp.public_name,
      'status', pr.status,
      'updated_at', pr.updated_at,
      'interview_at', pr.interview_at
    ) order by pr.updated_at, pr.process_id), '[]'::jsonb) as j
    from proc pr
    join scope sc on sc.store_id = pr.store_id
    left join public.stylist_profiles sp on sp.user_id = pr.stylist_user_id
    where pr.status in ('contacting', 'interview_scheduled', 'interview_completed', 'selection', 'offered')
  )
  select jsonb_build_object(
    'total', tot.j,
    'by_source', by_source.j,
    'by_store', by_store.j,
    'attention', att.j
  )
  into v_result
  from tot, by_source, by_store, att;

  return v_result;
end;
$function$;

-- get_company_hiring_cohort_analytics(p_from timestamp with time zone, p_to timestamp with time zone, p_organization_id uuid)
CREATE OR REPLACE FUNCTION public.get_company_hiring_cohort_analytics(p_from timestamp with time zone, p_to timestamp with time zone, p_organization_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'salon') then
    raise exception 'caller is not a salon';
  end if;
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'invalid period';
  end if;
  if not exists (
    select 1 from public.organization_members om
    where om.user_id = v_uid
      and om.role in ('company_owner', 'company_admin', 'recruiting_admin', 'area_manager')
      and (p_organization_id is null or om.organization_id = p_organization_id)
  ) then
    raise exception 'company analytics not accessible';
  end if;

  with scope as (
    select s.id as store_id, s.store_name, s.organization_id, o.name as organization_name
    from public.salon_stores s
    join public.salon_organizations o on o.id = s.organization_id
    where (p_organization_id is null or s.organization_id = p_organization_id)
      and (
        exists (
          select 1 from public.organization_members om
          where om.organization_id = s.organization_id and om.user_id = v_uid
            and om.role in ('company_owner', 'company_admin', 'recruiting_admin')
        )
        or (
          exists (
            select 1 from public.organization_members om
            where om.organization_id = s.organization_id and om.user_id = v_uid and om.role = 'area_manager'
          )
          and exists (select 1 from public.store_members sm where sm.store_id = s.id and sm.user_id = v_uid)
        )
      )
  ),
  base as (
    select p.id, p.store_id, p.source, p.status
    from public.store_hiring_processes p
    join scope on scope.store_id = p.store_id
  ),
  ev as (
    select e.hiring_process_id,
           min(e.created_at) filter (where e.event_type = 'candidate_added') as added_at,
           max(greatest(public.hiring_stage_rank(e.to_status), public.hiring_stage_rank(e.from_status))) as mr
    from public.store_hiring_process_events e
    join base on base.id = e.hiring_process_id
    group by e.hiring_process_id
  ),
  proc as (
    select b.id, b.store_id, b.source, b.status, ev.added_at,
           greatest(public.hiring_stage_rank(b.status), coalesce(ev.mr, 0)) as rk
    from base b
    left join ev on ev.hiring_process_id = b.id
  ),
  cohort as (
    select * from proc where added_at >= p_from and added_at < p_to
  ),
  tot as (
    select jsonb_build_object(
      'candidate_count', count(*),
      'interview_reached_count', count(*) filter (where rk >= 2),
      'interview_completed_count', count(*) filter (where rk >= 3),
      'selection_count', count(*) filter (where rk >= 4),
      'offered_count', count(*) filter (where rk >= 5),
      'hired_count', count(*) filter (where rk >= 6),
      'declined_count', count(*) filter (where status = 'declined'),
      'rejected_count', count(*) filter (where status = 'rejected')
    ) as j
    from cohort
  ),
  unk as (
    select jsonb_build_object('cohort_date_unknown_count', count(*) filter (where added_at is null)) as j
    from proc
  ),
  src_agg as (
    select source,
           count(*) as candidate_count,
           count(*) filter (where rk >= 2) as interview_reached_count,
           count(*) filter (where rk >= 3) as interview_completed_count,
           count(*) filter (where rk >= 5) as offered_count,
           count(*) filter (where rk >= 6) as hired_count
    from cohort
    group by source
  ),
  by_source as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'source', src.source,
      'candidate_count', coalesce(a.candidate_count, 0),
      'interview_reached_count', coalesce(a.interview_reached_count, 0),
      'interview_completed_count', coalesce(a.interview_completed_count, 0),
      'offered_count', coalesce(a.offered_count, 0),
      'hired_count', coalesce(a.hired_count, 0)
    ) order by src.ord), '[]'::jsonb) as j
    from (values ('interest', 1), ('scout', 2), ('salary_offer', 3)) as src(source, ord)
    left join src_agg a on a.source = src.source
  ),
  store_agg as (
    select store_id,
           count(*) as candidate_count,
           count(*) filter (where rk >= 2) as interview_reached_count,
           count(*) filter (where rk >= 3) as interview_completed_count,
           count(*) filter (where rk >= 4) as selection_count,
           count(*) filter (where rk >= 5) as offered_count,
           count(*) filter (where rk >= 6) as hired_count,
           count(*) filter (where status = 'declined') as declined_count,
           count(*) filter (where status = 'rejected') as rejected_count
    from cohort
    group by store_id
  ),
  by_store as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'store_id', sc.store_id,
      'store_name', sc.store_name,
      'organization_id', sc.organization_id,
      'organization_name', sc.organization_name,
      'candidate_count', coalesce(a.candidate_count, 0),
      'interview_reached_count', coalesce(a.interview_reached_count, 0),
      'interview_completed_count', coalesce(a.interview_completed_count, 0),
      'selection_count', coalesce(a.selection_count, 0),
      'offered_count', coalesce(a.offered_count, 0),
      'hired_count', coalesce(a.hired_count, 0),
      'declined_count', coalesce(a.declined_count, 0),
      'rejected_count', coalesce(a.rejected_count, 0)
    ) order by sc.organization_name, sc.store_name, sc.store_id), '[]'::jsonb) as j
    from scope sc
    left join store_agg a on a.store_id = sc.store_id
  )
  select jsonb_build_object(
    'period_from', p_from,
    'period_to', p_to,
    'cohort', tot.j,
    'by_source', by_source.j,
    'by_store', by_store.j,
    'unknown_dates', unk.j
  )
  into v_result
  from tot, by_source, by_store, unk;

  return v_result;
end;
$function$;

-- get_company_hiring_period_analytics(p_from timestamp with time zone, p_to timestamp with time zone, p_organization_id uuid)
CREATE OR REPLACE FUNCTION public.get_company_hiring_period_analytics(p_from timestamp with time zone, p_to timestamp with time zone, p_organization_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'salon') then
    raise exception 'caller is not a salon';
  end if;
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'invalid period';
  end if;
  if not exists (
    select 1 from public.organization_members om
    where om.user_id = v_uid
      and om.role in ('company_owner', 'company_admin', 'recruiting_admin', 'area_manager')
      and (p_organization_id is null or om.organization_id = p_organization_id)
  ) then
    raise exception 'company analytics not accessible';
  end if;

  with scope as (
    select s.id as store_id, s.store_name, s.organization_id, o.name as organization_name
    from public.salon_stores s
    join public.salon_organizations o on o.id = s.organization_id
    where (p_organization_id is null or s.organization_id = p_organization_id)
      and (
        exists (
          select 1 from public.organization_members om
          where om.organization_id = s.organization_id and om.user_id = v_uid
            and om.role in ('company_owner', 'company_admin', 'recruiting_admin')
        )
        or (
          exists (
            select 1 from public.organization_members om
            where om.organization_id = s.organization_id and om.user_id = v_uid and om.role = 'area_manager'
          )
          and exists (select 1 from public.store_members sm where sm.store_id = s.id and sm.user_id = v_uid)
        )
      )
  ),
  base as (
    select p.id, p.store_id, p.source
    from public.store_hiring_processes p
    join scope on scope.store_id = p.store_id
  ),
  reach as (
    -- 採用進捗ごとの「初到達日」。履歴が無い採用進捗はここに現れない。
    select e.hiring_process_id,
           min(e.created_at) filter (where e.event_type = 'candidate_added') as added_at,
           min(e.created_at) filter (where public.hiring_stage_rank(e.to_status) >= 2) as interview_reached_at,
           min(e.created_at) filter (where public.hiring_stage_rank(e.to_status) >= 3) as interview_completed_at,
           min(e.created_at) filter (where public.hiring_stage_rank(e.to_status) >= 4) as selection_at,
           min(e.created_at) filter (where public.hiring_stage_rank(e.to_status) >= 5) as offered_at,
           min(e.created_at) filter (where public.hiring_stage_rank(e.to_status) >= 6) as hired_at,
           bool_or(e.event_type = 'declined' and e.created_at >= p_from and e.created_at < p_to) as declined_in_period,
           bool_or(e.event_type = 'rejected' and e.created_at >= p_from and e.created_at < p_to) as rejected_in_period
    from public.store_hiring_process_events e
    join base on base.id = e.hiring_process_id
    group by e.hiring_process_id
  ),
  flow as (
    select b.id, b.store_id, b.source,
           (r.hiring_process_id is null) as no_events,
           (r.added_at is null) as no_candidate_added,
           coalesce(r.added_at >= p_from and r.added_at < p_to, false) as f_added,
           coalesce(r.interview_reached_at >= p_from and r.interview_reached_at < p_to, false) as f_interview,
           coalesce(r.interview_completed_at >= p_from and r.interview_completed_at < p_to, false) as f_completed,
           coalesce(r.selection_at >= p_from and r.selection_at < p_to, false) as f_selection,
           coalesce(r.offered_at >= p_from and r.offered_at < p_to, false) as f_offered,
           coalesce(r.hired_at >= p_from and r.hired_at < p_to, false) as f_hired,
           coalesce(r.declined_in_period, false) as f_declined,
           coalesce(r.rejected_in_period, false) as f_rejected
    from base b
    left join reach r on r.hiring_process_id = b.id
  ),
  act as (
    select jsonb_build_object(
      'added_count', count(*) filter (where f_added),
      'interview_reached_count', count(*) filter (where f_interview),
      'interview_completed_count', count(*) filter (where f_completed),
      'selection_count', count(*) filter (where f_selection),
      'offered_count', count(*) filter (where f_offered),
      'hired_count', count(*) filter (where f_hired),
      'declined_count', count(*) filter (where f_declined),
      'rejected_count', count(*) filter (where f_rejected)
    ) as j,
    jsonb_build_object(
      'no_candidate_added_count', count(*) filter (where no_candidate_added),
      'no_events_count', count(*) filter (where no_events)
    ) as unk
    from flow
  ),
  src_agg as (
    select source,
           count(*) filter (where f_added) as added_count,
           count(*) filter (where f_interview) as interview_reached_count,
           count(*) filter (where f_completed) as interview_completed_count,
           count(*) filter (where f_offered) as offered_count,
           count(*) filter (where f_hired) as hired_count
    from flow
    group by source
  ),
  by_source as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'source', src.source,
      'added_count', coalesce(a.added_count, 0),
      'interview_reached_count', coalesce(a.interview_reached_count, 0),
      'interview_completed_count', coalesce(a.interview_completed_count, 0),
      'offered_count', coalesce(a.offered_count, 0),
      'hired_count', coalesce(a.hired_count, 0)
    ) order by src.ord), '[]'::jsonb) as j
    from (values ('interest', 1), ('scout', 2), ('salary_offer', 3)) as src(source, ord)
    left join src_agg a on a.source = src.source
  ),
  store_agg as (
    select store_id,
           count(*) filter (where f_added) as added_count,
           count(*) filter (where f_interview) as interview_reached_count,
           count(*) filter (where f_completed) as interview_completed_count,
           count(*) filter (where f_selection) as selection_count,
           count(*) filter (where f_offered) as offered_count,
           count(*) filter (where f_hired) as hired_count,
           count(*) filter (where f_declined) as declined_count,
           count(*) filter (where f_rejected) as rejected_count
    from flow
    group by store_id
  ),
  by_store as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'store_id', sc.store_id,
      'store_name', sc.store_name,
      'organization_id', sc.organization_id,
      'organization_name', sc.organization_name,
      'added_count', coalesce(a.added_count, 0),
      'interview_reached_count', coalesce(a.interview_reached_count, 0),
      'interview_completed_count', coalesce(a.interview_completed_count, 0),
      'selection_count', coalesce(a.selection_count, 0),
      'offered_count', coalesce(a.offered_count, 0),
      'hired_count', coalesce(a.hired_count, 0),
      'declined_count', coalesce(a.declined_count, 0),
      'rejected_count', coalesce(a.rejected_count, 0)
    ) order by sc.organization_name, sc.store_name, sc.store_id), '[]'::jsonb) as j
    from scope sc
    left join store_agg a on a.store_id = sc.store_id
  )
  select jsonb_build_object(
    'period_from', p_from,
    'period_to', p_to,
    'activity', act.j,
    'by_source', by_source.j,
    'by_store', by_store.j,
    'unknown_dates', act.unk
  )
  into v_result
  from act, by_source, by_store;

  return v_result;
end;
$function$;

-- get_received_salon_interests()
CREATE OR REPLACE FUNCTION public.get_received_salon_interests()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_salon_uid uuid := auth.uid(); v_result jsonb;
begin
  if v_salon_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id=v_salon_uid and role='salon') then raise exception 'caller is not a salon'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'stylist_user_id',i.stylist_user_id,'created_at',i.created_at,'public_name',sp.public_name,
    'prefecture',sp.prefecture,'desired_work_location',sp.desired_work_location,
    'experience_years',sp.experience_years,'current_position',sp.current_position,
    'specialties',sp.specialties,'job_change_intent',sp.job_change_intent,'bio',sp.bio,
    'match_profile',case when mp.stylist_user_id is null then null else jsonb_build_object(
      'primary_goal',mp.primary_goal,'secondary_goals',mp.secondary_goals,'career_stage',mp.career_stage,
      'wants_performance_offer',mp.wants_performance_offer,
      'evidence_period_months',mp.evidence_period_months,'avg_monthly_technical_sales',mp.avg_monthly_technical_sales,
      'avg_monthly_retail_sales',mp.avg_monthly_retail_sales,'avg_monthly_clients',mp.avg_monthly_clients,
      'avg_monthly_named_clients',mp.avg_monthly_named_clients,'average_ticket',mp.average_ticket,
      'repeat_rate',mp.repeat_rate,'monthly_working_days',mp.monthly_working_days,
      'average_daily_hours',mp.average_daily_hours,'self_acquired_clients',mp.self_acquired_clients,
      'expected_transfer_clients',mp.expected_transfer_clients,'assistant_usage',mp.assistant_usage,
      'verification_status',mp.verification_status,'consistency_issues',mp.consistency_issues,
      'evidence_document_count',(select count(*) from public.stylist_evidence_documents d where d.stylist_user_id=i.stylist_user_id)
    ) end
  ) order by i.created_at desc),'[]'::jsonb) into v_result
  from public.stylist_salon_interests i join public.stylist_profiles sp on sp.user_id=i.stylist_user_id
  left join public.stylist_match_profiles mp on mp.stylist_user_id=i.stylist_user_id
  where i.salon_user_id=v_salon_uid;
  return v_result;
end;
$function$;

-- get_store_received_interests(p_store_id uuid)
CREATE OR REPLACE FUNCTION public.get_store_received_interests(p_store_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'salon') then
    raise exception 'caller is not a salon';
  end if;
  if not public.is_store_accessible(p_store_id) then
    raise exception 'store not found or not accessible';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'interest_id', i.id,
    'stylist_user_id', i.stylist_user_id,
    'store_id', i.store_id, 'kind', i.kind,
    'created_at', i.created_at,
    'public_name', sp.public_name, 'prefecture', sp.prefecture,
    'desired_work_location', sp.desired_work_location,
    'experience_years', sp.experience_years, 'current_position', sp.current_position,
    'specialties', sp.specialties, 'job_change_intent', sp.job_change_intent, 'bio', sp.bio,
    'match', public.calculate_match_axes_by_store(i.stylist_user_id, p_store_id),
    'match_profile', case when mp.stylist_user_id is null then null else jsonb_build_object(
      'primary_goal', mp.primary_goal, 'secondary_goals', mp.secondary_goals,
      'career_stage', mp.career_stage, 'wants_performance_offer', mp.wants_performance_offer,
      'evidence_period_months', mp.evidence_period_months,
      'avg_monthly_technical_sales', mp.avg_monthly_technical_sales,
      'avg_monthly_retail_sales', mp.avg_monthly_retail_sales,
      'avg_monthly_clients', mp.avg_monthly_clients,
      'avg_monthly_named_clients', mp.avg_monthly_named_clients,
      'average_ticket', mp.average_ticket, 'repeat_rate', mp.repeat_rate,
      'monthly_working_days', mp.monthly_working_days,
      'average_daily_hours', mp.average_daily_hours,
      'self_acquired_clients', mp.self_acquired_clients,
      'expected_transfer_clients', mp.expected_transfer_clients,
      'assistant_usage', mp.assistant_usage,
      'verification_status', mp.verification_status,
      'consistency_issues', mp.consistency_issues,
      'evidence_document_count', (select count(*) from public.stylist_evidence_documents d where d.stylist_user_id = i.stylist_user_id)
    ) end
  ) order by i.created_at desc), '[]'::jsonb)
  into v_result
  from public.stylist_salon_interests i
  join public.stylist_profiles sp on sp.user_id = i.stylist_user_id
  left join public.stylist_match_profiles mp on mp.stylist_user_id = i.stylist_user_id
  where i.store_id = p_store_id and public._visit_source_visible_to_salon('interest', i.id, i.created_at);

  return v_result;
end;
$function$;

-- get_store_salary_offers(p_store_id uuid)
CREATE OR REPLACE FUNCTION public.get_store_salary_offers(p_store_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'salon') then
    raise exception 'caller is not a salon';
  end if;
  if not public.is_store_accessible(p_store_id) then
    raise exception 'store not found or not accessible';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id,
    'store_id', o.store_id,
    'created_by_user_id', o.created_by_user_id,
    'stylist_user_id', o.stylist_user_id,
    'monthly_guarantee', o.monthly_guarantee,
    'performance_addition', o.performance_addition,
    'guarantee_months', o.guarantee_months,
    'performance_condition', coalesce(o.performance_condition_pending, o.performance_condition),
    'salon_message', coalesce(o.salon_message, o.salon_message_pending), 'message_review_status', o.message_review_status,
    'status', o.status,
    'response_reason', o.response_reason,
    'response_note', o.response_note,
    'responded_at', o.responded_at,
    'created_at', o.created_at,
    'updated_at', o.updated_at
  ) order by o.created_at desc), '[]'::jsonb)
  into v_result
  from public.salary_offers o
  where o.store_id = p_store_id;

  return v_result;
end;
$function$;

-- refresh_stylist_match_verification()
CREATE OR REPLACE FUNCTION public.refresh_stylist_match_verification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_document_count integer;
  v_submitted_count integer;
  v_verified_count integer;
  v_has_matching_snapshot boolean;
begin
  new.consistency_issues := public.calculate_stylist_match_consistency(
    new.avg_monthly_technical_sales,new.avg_monthly_clients,new.average_ticket,new.self_acquired_clients
  );

  select count(*),count(*) filter(where review_status='submitted'),count(*) filter(where review_status='verified')
  into v_document_count,v_submitted_count,v_verified_count
  from public.stylist_evidence_documents where stylist_user_id=new.stylist_user_id;

  -- ★重要: snapshotの4項目が現在値と一致するだけでなく、そのsnapshotの
  -- 元になった資料（evidence_document_id）が「現在も」review_status='verified'
  -- であることまで確認する。verified→snapshot作成→後から同じ資料を
  -- rejectedへ変更した場合、古いsnapshotだけを根拠に verified へ戻って
  -- しまわないようにするため（stylist_evidence_documentsとevidence_
  -- document_idでJOIN）。過去snapshot自体は削除しない。
  select exists (
    select 1
    from public.stylist_match_verification_snapshots s
    join public.stylist_evidence_documents d on d.id = s.evidence_document_id
    where s.stylist_user_id = new.stylist_user_id
      and d.review_status = 'verified'
      and s.avg_monthly_technical_sales is not distinct from new.avg_monthly_technical_sales
      and s.avg_monthly_clients is not distinct from new.avg_monthly_clients
      and s.avg_monthly_named_clients is not distinct from new.avg_monthly_named_clients
      and s.average_ticket is not distinct from new.average_ticket
  ) into v_has_matching_snapshot;

  new.verification_status := case
    when not new.wants_performance_offer then 'self_reported'
    when v_document_count=0 then 'self_reported'
    when cardinality(new.consistency_issues)>0 then 'needs_review'
    when v_has_matching_snapshot then 'verified'
    when v_verified_count>0 then 'reverification_needed'
    when v_submitted_count=0 then 'rejected'
    else 'submitted' end;
  return new;
end;
$function$;

-- register_stylist_evidence_document(p_document_type text, p_storage_path text, p_original_file_name text)
CREATE OR REPLACE FUNCTION public.register_stylist_evidence_document(p_document_type text, p_storage_path text, p_original_file_name text)
 RETURNS stylist_evidence_documents
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_row public.stylist_evidence_documents;
begin
  if public._ops_staff_account(auth.uid()) then raise exception 'operations accounts cannot use stylist features' using errcode = '42501'; end if;
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'stylist') then
    raise exception 'caller is not a stylist';
  end if;
  if p_document_type not in ('pos_sales','payslip','performance_report','other') then
    raise exception 'invalid document type';
  end if;
  if p_storage_path !~ ('^' || v_uid::text || '/(pos_sales|payslip|performance_report|other)/[0-9a-f-]+\.(jpg|png|pdf)$') then
    raise exception 'invalid storage path';
  end if;
  if not exists (
    select 1 from storage.objects
    where bucket_id = 'stylist-evidence' and name = p_storage_path and owner = v_uid
  ) then raise exception 'evidence object not found'; end if;
  if (select count(*) from public.stylist_evidence_documents where stylist_user_id = v_uid) >= 5 then
    raise exception 'document limit reached';
  end if;
  if not exists (
    select 1 from public.stylist_match_profiles
    where stylist_user_id = v_uid and career_stage = 'results_stylist'
  ) then raise exception 'results profile required'; end if;

  insert into public.stylist_evidence_documents (
    stylist_user_id, document_type, storage_path, original_file_name
  ) values (
    v_uid, p_document_type, p_storage_path, left(trim(p_original_file_name), 180)
  ) returning * into v_row;

  update public.stylist_match_profiles
  set average_ticket = average_ticket
  where stylist_user_id = v_uid;
  return v_row;
end;
$function$;

-- require_performance_offer_opt_in()
CREATE OR REPLACE FUNCTION public.require_performance_offer_opt_in()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not exists (
    select 1 from public.stylist_match_profiles
    where stylist_user_id = new.stylist_user_id
      and career_stage = 'results_stylist' and wants_performance_offer
  ) then raise exception 'performance offer opt-in required'; end if;
  return new;
end;
$function$;

-- respond_salary_offer(p_offer_id uuid, p_response text, p_reason text, p_note text)
CREATE OR REPLACE FUNCTION public.respond_salary_offer(p_offer_id uuid, p_response text, p_reason text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS salary_offers
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_row public.salary_offers;
  v_stylist_name text;
  v_notif_type text;
  v_title text;
  v_message text;
begin
  if public._ops_staff_account(auth.uid()) then raise exception 'operations accounts cannot use stylist features' using errcode = '42501'; end if;
  if p_response not in ('accepted','revision_requested','declined') then raise exception 'invalid response'; end if;
  if p_response='revision_requested' and (
    p_reason is null
    or p_reason not in ('workdays','guarantee_period','role','performance_basis','other')
  ) then
    raise exception 'reason required';
  end if;
  update public.salary_offers set status=p_response,
    response_reason=case when p_response='revision_requested' then p_reason end,
    response_note=case when p_response='revision_requested' then nullif(left(trim(coalesce(p_note,'')),500),'') end,
    responded_at=now()
  where id=p_offer_id and stylist_user_id=v_uid and status='pending'
  returning * into v_row;
  if v_row.id is null then raise exception 'offer not found'; end if;

  select public_name into v_stylist_name from public.stylist_profiles where user_id = v_uid;
  v_stylist_name := coalesce(v_stylist_name, '美容師') || 'さん';
  v_notif_type := case p_response
    when 'accepted' then 'salary_offer_accepted'
    when 'revision_requested' then 'salary_offer_revision_requested'
    else 'salary_offer_declined'
  end;
  v_title := case p_response
    when 'accepted' then v_stylist_name || 'が給与条件を承諾しました'
    when 'revision_requested' then v_stylist_name || 'から条件相談が届きました'
    else v_stylist_name || 'が給与条件を辞退しました'
  end;
  v_message := case p_response
    when 'accepted' then v_stylist_name || 'が提示した給与条件を承諾しました。'
    when 'revision_requested' then v_stylist_name || 'から条件について相談したいという連絡がありました。'
    else v_stylist_name || 'が今回の給与条件を辞退しました。'
  end;
  perform public.create_notification(v_row.salon_user_id, v_notif_type, v_title, v_message, 'salary_offer', v_row.id);

  return v_row;
end;
$function$;

-- review_stylist_evidence_document(p_document_id uuid, p_decision text, p_reason text, p_note text)
CREATE OR REPLACE FUNCTION public.review_stylist_evidence_document(p_document_id uuid, p_decision text, p_reason text, p_note text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_stylist_uid uuid;
  v_snapshot record;
begin
  if not public.is_platform_admin() then raise exception 'admin access required'; end if;
  if p_decision not in ('verified','rejected') then raise exception 'invalid decision'; end if;
  if p_decision = 'verified' and p_reason is distinct from 'valid' then
    raise exception 'verified requires valid reason';
  end if;
  if p_decision = 'rejected' and (
    p_reason is null
    or p_reason not in ('unrelated','unreadable','insufficient','numbers_mismatch','suspected_tampering')
  ) then
    raise exception 'invalid rejection reason';
  end if;

  update public.stylist_evidence_documents set
    review_status = p_decision,
    review_reason = p_reason,
    review_note = nullif(left(trim(coalesce(p_note, '')), 500), ''),
    reviewed_by = auth.uid(),
    reviewed_at = now()
  where id = p_document_id
  returning stylist_user_id into v_stylist_uid;
  if v_stylist_uid is null then raise exception 'document not found'; end if;

  if p_decision = 'verified' then
    select avg_monthly_technical_sales, avg_monthly_clients, avg_monthly_named_clients, average_ticket
    into v_snapshot
    from public.stylist_match_profiles
    where stylist_user_id = v_stylist_uid;

    insert into public.stylist_match_verification_snapshots (
      stylist_user_id, evidence_document_id,
      avg_monthly_technical_sales, avg_monthly_clients, avg_monthly_named_clients, average_ticket,
      verified_by, verified_at
    ) values (
      v_stylist_uid, p_document_id,
      v_snapshot.avg_monthly_technical_sales, v_snapshot.avg_monthly_clients,
      v_snapshot.avg_monthly_named_clients, v_snapshot.average_ticket,
      auth.uid(), now()
    );
  end if;

  update public.stylist_match_profiles
  set average_ticket = average_ticket
  where stylist_user_id = v_stylist_uid;

  perform public.create_notification(
    v_stylist_uid,
    case when p_decision='verified' then 'evidence_verified' else 'evidence_rejected' end,
    case when p_decision='verified' then '提出資料が確認されました' else '資料の再提出が必要です' end,
    case when p_decision='verified' then '提出した実績資料が確認され、実績の状態が更新されました。'
         else '提出した実績資料について再提出が必要です。理由をご確認のうえ再提出してください。' end,
    'evidence_document', p_document_id
  );

  return true;
end;
$function$;

-- save_stylist_match_profile_v2(p_primary_goal text, p_secondary_goals text[], p_career_stage text, p_wants_performance_offer boolean, p_evidence_period_months integer, p_avg_monthly_technical_sales integer, p_avg_monthly_retail_sales integer, p_avg_monthly_clients integer, p_avg_monthly_named_clients integer, p_average_ticket integer, p_repeat_rate integer, p_monthly_working_days integer, p_average_daily_hours numeric, p_self_acquired_clients integer, p_expected_transfer_clients integer, p_assistant_usage text)
CREATE OR REPLACE FUNCTION public.save_stylist_match_profile_v2(p_primary_goal text, p_secondary_goals text[], p_career_stage text, p_wants_performance_offer boolean, p_evidence_period_months integer, p_avg_monthly_technical_sales integer, p_avg_monthly_retail_sales integer, p_avg_monthly_clients integer, p_avg_monthly_named_clients integer, p_average_ticket integer, p_repeat_rate integer, p_monthly_working_days integer, p_average_daily_hours numeric, p_self_acquired_clients integer, p_expected_transfer_clients integer, p_assistant_usage text)
 RETURNS stylist_match_profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_enabled boolean := coalesce(p_wants_performance_offer, false) and p_career_stage = 'results_stylist';
  v_allowed_goals constant text[] := array[
    'fair_evaluation','keep_clients','increase_clients','higher_unit_price','income_growth','more_days_off',
    'flexible_hours','education_growth','management_career','independence','personal_brand','better_relationships'
  ];
  v_row public.stylist_match_profiles;
begin
  if public._ops_staff_account(auth.uid()) then raise exception 'operations accounts cannot use stylist features' using errcode = '42501'; end if;
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = 'stylist') then raise exception 'caller is not a stylist'; end if;
  if not (p_primary_goal = any(v_allowed_goals)) then raise exception 'invalid primary goal'; end if;
  if cardinality(coalesce(p_secondary_goals, '{}')) > 2
     or cardinality(coalesce(p_secondary_goals, '{}')) <> (select count(distinct g) from unnest(coalesce(p_secondary_goals, '{}')) g)
     or exists (select 1 from unnest(coalesce(p_secondary_goals, '{}')) g where not (g = any(v_allowed_goals)))
     or p_primary_goal = any(coalesce(p_secondary_goals, '{}')) then raise exception 'invalid secondary goals'; end if;
  if p_career_stage not in ('results_stylist','growing_stylist','assistant_newcomer') then raise exception 'invalid career stage'; end if;

  insert into public.stylist_match_profiles (
    stylist_user_id, primary_goal, secondary_goals, career_stage, wants_performance_offer,
    evidence_period_months, avg_monthly_technical_sales, avg_monthly_retail_sales,
    avg_monthly_clients, avg_monthly_named_clients, average_ticket, repeat_rate,
    monthly_working_days, average_daily_hours, self_acquired_clients, expected_transfer_clients, assistant_usage
  ) values (
    v_uid, p_primary_goal, coalesce(p_secondary_goals, '{}'), p_career_stage, v_enabled,
    case when v_enabled then p_evidence_period_months end,
    case when v_enabled then p_avg_monthly_technical_sales end,
    case when v_enabled then p_avg_monthly_retail_sales end,
    case when v_enabled then p_avg_monthly_clients end,
    case when v_enabled then p_avg_monthly_named_clients end,
    case when v_enabled then p_average_ticket end,
    case when v_enabled then p_repeat_rate end,
    case when v_enabled then p_monthly_working_days end,
    case when v_enabled then p_average_daily_hours end,
    case when v_enabled then p_self_acquired_clients end,
    case when v_enabled then p_expected_transfer_clients end,
    case when v_enabled then p_assistant_usage end
  ) on conflict (stylist_user_id) do update set
    primary_goal=excluded.primary_goal, secondary_goals=excluded.secondary_goals,
    career_stage=excluded.career_stage, wants_performance_offer=excluded.wants_performance_offer,
    evidence_period_months=excluded.evidence_period_months,
    avg_monthly_technical_sales=excluded.avg_monthly_technical_sales,
    avg_monthly_retail_sales=excluded.avg_monthly_retail_sales,
    avg_monthly_clients=excluded.avg_monthly_clients,
    avg_monthly_named_clients=excluded.avg_monthly_named_clients,
    average_ticket=excluded.average_ticket, repeat_rate=excluded.repeat_rate,
    monthly_working_days=excluded.monthly_working_days, average_daily_hours=excluded.average_daily_hours,
    self_acquired_clients=excluded.self_acquired_clients,
    expected_transfer_clients=excluded.expected_transfer_clients, assistant_usage=excluded.assistant_usage
  returning * into v_row;
  return v_row;
end;
$function$;

-- store_hiring_processes_guard()
CREATE OR REPLACE FUNCTION public.store_hiring_processes_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.store_id <> old.store_id or new.stylist_user_id <> old.stylist_user_id then
    raise exception 'store_id and stylist_user_id cannot be changed';
  end if;
  if new.source <> old.source
     or new.source_scout_id is distinct from old.source_scout_id
     or new.source_salary_offer_id is distinct from old.source_salary_offer_id then
    raise exception 'source cannot be changed';
  end if;
  -- 採用確定後は状態を戻せず、確定日時も書き換えられない。
  if old.status = 'hired' and new.status <> 'hired' then
    raise exception 'a hired process cannot change status';
  end if;
  if old.hired_at is not null and new.hired_at is distinct from old.hired_at then
    raise exception 'hired_at cannot be changed';
  end if;
  if old.hired_by_user_id is not null
     and new.hired_by_user_id is distinct from old.hired_by_user_id then
    raise exception 'hired_by_user_id cannot be changed';
  end if;
  new.updated_at := now();
  return new;
end;
$function$;
