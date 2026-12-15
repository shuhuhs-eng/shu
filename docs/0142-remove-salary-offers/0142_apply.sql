-- 0142 給与オファー・実績資料の廃止（DB）
-- 生成元：0142_precheck.sql の本番の結果（2026-12）。本番の関数本文をそのまま元にしている。
-- 実行：Supabase の SQL Editor に全文を貼って実行。1つのトランザクションで、途中で止まれば何も変わらない。
-- 前提：アプリ bbb02fd 以降がデプロイ済み（オファー・実績資料の画面を使っていない）。
--       実行直前にバックアップを取っておく（Database → Backups、または schema のダンプ）。

begin;
set local lock_timeout = '5s';

-- ============================================================
-- 0. 前提の確認（本番が事前確認の時点から変わっていれば、ここで止まる）
-- ============================================================
do $$
declare r record; v_md5 text; v_n bigint; v_bad text;
begin
  -- 書き換える関数の本文が、事前確認のときと同じであること（空白の差は無視）
  for r in select * from (values
    ('_email_link_path(text,text)', 'b6e00db39dc9715ca0b0782efb061f59'),
    ('_email_notification_store(uuid)', '8e82dfffef9cbd8023c080b3535d43cb'),
    ('_email_recipient_entitled(uuid)', '9f134c2bb5a19c644994285d177b8b01'),
    ('_email_template_key(text,text,uuid)', '6b8b0a802f722a9f035ada8527fc0fad'),
    ('email_template_keys()', 'e4a0e8250b8ecbf215ea68181cce5e35'),
    ('_org_suspension_guard()', 'c27b7f8e7089f15e09d5a945fad484c5'),
    ('add_hiring_candidate(uuid,uuid,text)', 'd2ded57152814b66e837d473834db475'),
    ('admin_get_stylist(uuid)', 'd65717eeca72abdcb85f0c916e577021'),
    ('get_store_received_interests(uuid)', '8cd22f695ba0fc030fae4688966dab92'),
    ('get_received_salon_interests()', 'c511b229996eb6b7154921f2a2c66475'),
    ('get_company_hiring_analytics(uuid)', 'c2cb3fedae084178073e8d222494cf04'),
    ('get_company_hiring_cohort_analytics(timestamp with time zone,timestamp with time zone,uuid)', '97f49b4c15305d29fa7ed18764c77554'),
    ('get_company_hiring_period_analytics(timestamp with time zone,timestamp with time zone,uuid)', 'e86ae389c9a6fc60a7fa19606036104c'),
    ('store_hiring_processes_guard()', '7c36c885dbd62cbd2acd151dad164672'),
    ('save_stylist_match_profile_v2(text,text[],text,boolean,integer,integer,integer,integer,integer,integer,integer,integer,numeric,integer,integer,text)', '3e40ad8bb3c1115735518e61e0ceacdc')
  ) as t(sig, md5) loop
    select md5(regexp_replace(prosrc, '\s+', '', 'g')) into v_md5 from pg_proc where oid = to_regprocedure('public.' || r.sig);
    if v_md5 is null then raise exception '0142 適用中止: 関数が見つかりません: %', r.sig; end if;
    if v_md5 <> r.md5 then raise exception '0142 適用中止: 関数の定義が事前確認のときと違います: %', r.sig; end if;
  end loop;

  -- 削除するテーブルが空であること（事前確認ではすべて0件）
  foreach v_bad in array array['salary_offers', 'stylist_evidence_documents', 'stylist_match_verification_snapshots'] loop
    execute format('select count(*) from public.%I', v_bad) into v_n;
    if v_n > 0 then raise exception '0142 適用中止: % に % 件のデータがあります', v_bad, v_n; end if;
  end loop;
  select count(*) into v_n from public.store_hiring_processes where source = 'salary_offer' or source_salary_offer_id is not null;
  if v_n > 0 then raise exception '0142 適用中止: 給与オファー経由の採用進捗が % 件あります（請求とつながるため要相談）', v_n; end if;
  select count(*) into v_n from storage.objects where bucket_id = 'stylist-evidence';
  if v_n > 0 then raise exception '0142 適用中止: 実績資料のファイルが % 件残っています。先に Storage から削除してください', v_n; end if;

  -- 作り直す制約が、事前確認のときと同じであること
  if (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.notifications'::regclass and conname = 'notifications_type_check') is distinct from 'CHECK ((type = ANY (ARRAY[''scout_received''::text, ''scout_responded''::text, ''salary_offer_received''::text, ''salary_offer_revised''::text, ''salary_offer_accepted''::text, ''salary_offer_revision_requested''::text, ''salary_offer_declined''::text, ''evidence_verified''::text, ''evidence_rejected''::text, ''interview_action_required''::text, ''stylist_interest_received''::text, ''hiring_interview_scheduled''::text, ''hiring_interview_rescheduled''::text, ''hiring_status_updated''::text, ''hiring_offered''::text, ''hiring_hired''::text, ''hiring_declined_by_stylist''::text, ''age_disclosure_requested''::text, ''age_disclosure_approved''::text, ''message_received''::text, ''conversation_message''::text, ''visit_request_received''::text, ''ops_offer_received''::text, ''party_report_requested''::text, ''party_report_matched''::text, ''party_report_mismatch''::text])))' then
    raise exception '0142 適用中止: notifications_type_check が事前確認のときと違います';
  end if;
  if (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.store_hiring_processes'::regclass and conname = 'store_hiring_processes_source_check') is distinct from 'CHECK ((source = ANY (ARRAY[''interest''::text, ''scout''::text, ''salary_offer''::text])))'
     or (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.store_hiring_processes'::regclass and conname = 'store_hiring_processes_source_consistency') is distinct from 'CHECK ((((source = ''interest''::text) AND (source_scout_id IS NULL) AND (source_salary_offer_id IS NULL)) OR ((source = ''scout''::text) AND (source_scout_id IS NOT NULL) AND (source_salary_offer_id IS NULL)) OR ((source = ''salary_offer''::text) AND (source_scout_id IS NULL) AND (source_salary_offer_id IS NOT NULL))))' then
    raise exception '0142 適用中止: store_hiring_processes の経路の制約が事前確認のときと違います';
  end if;

  -- メール関係のテーブルに、消すメールの種類・通知の種類の行が無いこと（あれば内容を見て判断する）
  for r in
    select c.table_name, c.column_name from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and (c.table_name ilike '%email%' or c.table_name ilike '%mail%')
      and c.data_type in ('text', 'character varying')
  loop
    execute format('select count(*) from public.%I where %I = any(%L::text[])', r.table_name, r.column_name,
      array['offer_update', 'evidence_update', 'ops_offer', 'salary_offer_received', 'salary_offer_revised', 'salary_offer_accepted', 'salary_offer_revision_requested', 'salary_offer_declined', 'evidence_verified', 'evidence_rejected', 'ops_offer_received']::text[]) into v_n;
    if v_n > 0 then raise exception '0142 適用中止: %.% に、消すメール・通知の種類の行が % 件あります', r.table_name, r.column_name, v_n; end if;
  end loop;
end $$;

-- ============================================================
-- 1. マッチ条件の保存：実績を扱わない新しい関数（v3）を作り、v2 はそれに委ねる
-- ============================================================
create function public.save_stylist_match_profile_v3(p_primary_goal text, p_secondary_goals text[], p_career_stage text)
returns public.stylist_match_profiles
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_uid uuid := auth.uid();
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

  insert into public.stylist_match_profiles (stylist_user_id, primary_goal, secondary_goals, career_stage)
  values (v_uid, p_primary_goal, coalesce(p_secondary_goals, '{}'), p_career_stage)
  on conflict (stylist_user_id) do update set
    primary_goal = excluded.primary_goal, secondary_goals = excluded.secondary_goals, career_stage = excluded.career_stage
  returning * into v_row;
  return v_row;
end;
$function$;
revoke all on function public.save_stylist_match_profile_v3(text, text[], text) from public, anon;
grant execute on function public.save_stylist_match_profile_v3(text, text[], text) to authenticated;

-- ============================================================
-- 2. 残る機能の関数から、オファー・実績資料の分岐だけを除く（本番の本文を元に最小の変更）
-- ============================================================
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
    when p_type = 'stylist_interest_received' then '/salon/mypage#interests'
    when p_type = 'age_disclosure_requested' then '/stylist/age-requests'
    when p_type = 'age_disclosure_approved' then '/salon/mypage'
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
  elsif n.type in ('visit_request_received', 'party_report_matched', 'party_report_mismatch') then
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
  elsif p_type in ('age_disclosure_requested', 'age_disclosure_approved') then return 'age_disclosure_update';
  elsif p_type = 'interview_action_required' then return 'action_required';
  end if;
  return null;
end;
$function$;

-- email_template_keys()
CREATE OR REPLACE FUNCTION public.email_template_keys()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
AS $function$ select array['interest_visit','interest_trial','interest_generic','interest_interview','scout_received','scout_reply_visit','scout_reply_trial','scout_reply_other','scout_reply_interview','hiring_interview','hiring_interview_changed','hiring_update',
  'message_received','message_reply_received','age_disclosure_update','action_required','cancel_interest_visit','cancel_interest_trial','cancel_interest_generic','cancel_interest_interview','ops_visit_request','report_request','ops_report'] $function$;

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
  else   -- store_hiring_processes / age_disclosure_requests（いずれも store_id）
    if new.store_id is not null then select organization_id into v_org from public.salon_stores where id = new.store_id; end if;
  end if;
  if v_org is not null and exists (select 1 from public.organization_suspensions where organization_id = v_org) then
    raise exception 'organization is suspended' using errcode = 'P0001', hint = 'org_suspended';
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

  -- 接点の確認と起点の決定（スカウト > Interest の順で採用）。
  select id into v_scout_id from public.scouts
  where store_id = p_store_id and stylist_user_id = p_stylist_user_id
    and response_status in ('visit_requested', 'trial_requested', 'interview_requested', 'interested', 'question')
  order by sent_at desc limit 1;

  -- sourceに対応するIDだけを保存する（他方は必ずnull）。
  if v_scout_id is not null then
    v_source := 'scout';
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
    store_id, stylist_user_id, status, source, source_scout_id,
    internal_note, created_by_user_id, updated_by_user_id
  ) values (
    p_store_id, p_stylist_user_id, 'contacting', v_source, v_scout_id,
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
      'career_stage', mp.career_stage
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
      'primary_goal',mp.primary_goal,'secondary_goals',mp.secondary_goals,'career_stage',mp.career_stage
    ) end
  ) order by i.created_at desc),'[]'::jsonb) into v_result
  from public.stylist_salon_interests i join public.stylist_profiles sp on sp.user_id=i.stylist_user_id
  left join public.stylist_match_profiles mp on mp.stylist_user_id=i.stylist_user_id
  where i.salon_user_id=v_salon_uid;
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
    from (values ('interest', 1), ('scout', 2)) as src(source, ord)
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
    from (values ('interest', 1), ('scout', 2)) as src(source, ord)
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
    from (values ('interest', 1), ('scout', 2)) as src(source, ord)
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
     or new.source_scout_id is distinct from old.source_scout_id then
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

-- save_stylist_match_profile_v2(p_primary_goal text, p_secondary_goals text[], p_career_stage text, p_wants_performance_offer boolean, p_evidence_period_months integer, p_avg_monthly_technical_sales integer, p_avg_monthly_retail_sales integer, p_avg_monthly_clients integer, p_avg_monthly_named_clients integer, p_average_ticket integer, p_repeat_rate integer, p_monthly_working_days integer, p_average_daily_hours numeric, p_self_acquired_clients integer, p_expected_transfer_clients integer, p_assistant_usage text)
CREATE OR REPLACE FUNCTION public.save_stylist_match_profile_v2(p_primary_goal text, p_secondary_goals text[], p_career_stage text, p_wants_performance_offer boolean, p_evidence_period_months integer, p_avg_monthly_technical_sales integer, p_avg_monthly_retail_sales integer, p_avg_monthly_clients integer, p_avg_monthly_named_clients integer, p_average_ticket integer, p_repeat_rate integer, p_monthly_working_days integer, p_average_daily_hours numeric, p_self_acquired_clients integer, p_expected_transfer_clients integer, p_assistant_usage text)
 RETURNS stylist_match_profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- 0142: 実績の引数は受け取るが使わない（旧版アプリとの互換のため。アプリ更新後に関数ごと削除する）。
  return public.save_stylist_match_profile_v3(p_primary_goal, p_secondary_goals, p_career_stage);
end;
$function$;

-- ============================================================
-- 3. トリガー・テーブル・関数を削除する（依存が残っていれば CASCADE せずにエラーで止まる）
-- ============================================================
-- 3-1. 消すテーブル上のトリガーと、実績の整合性チェックのトリガー（共有の関数は消さない）
drop trigger trg_stylist_match_verification on public.stylist_match_profiles;
do $$
declare r record;
begin
  for r in
    select t.tgname, t.tgrelid::regclass as rel from pg_trigger t
    where not t.tgisinternal and t.tgrelid in ('public.salary_offers'::regclass, 'public.stylist_evidence_documents'::regclass,
                                              'public.stylist_match_verification_snapshots'::regclass)
  loop
    execute format('drop trigger %I on %s', r.tgname, r.rel);
  end loop;
end $$;

-- 3-2. 関数（返り値にテーブルの型を使うものがあるため、テーブルより先に消す）
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any(array['_notify_on_salary_offer_created', '_salary_offer_hold_message', 'admin_list_offer_messages', 'admin_review_offer_message', 'backfill_legacy_salary_offer_store_context', 'block_salary_offer_insert_when_paused', 'create_salary_offer', 'create_salary_offer_v2', 'delete_stylist_evidence_document', 'get_admin_evidence_queue', 'get_store_salary_offers', 'refresh_stylist_match_verification', 'register_stylist_evidence_document', 'require_performance_offer_opt_in', 'respond_salary_offer', 'review_stylist_evidence_document', 'save_stylist_match_profile', 'calculate_stylist_match_consistency']::text[])
  loop
    execute format('drop function %s', r.sig);
    raise notice '0142: dropped %', r.sig;
  end loop;
end $$;

-- 3-3. テーブル
drop table public.stylist_match_verification_snapshots;
drop table public.stylist_evidence_documents;
drop table public.salary_offers;

-- ============================================================
-- 4. 列・制約
-- ============================================================
-- 採用進捗の経路から「給与オファー」をなくす（該当する行は0件であることを確認済み）
alter table public.store_hiring_processes drop constraint store_hiring_processes_source_consistency;
alter table public.store_hiring_processes drop constraint store_hiring_processes_source_check;
alter table public.store_hiring_processes drop column source_salary_offer_id;
alter table public.store_hiring_processes add constraint store_hiring_processes_source_check
  check (source in ('interest', 'scout'));
alter table public.store_hiring_processes add constraint store_hiring_processes_source_consistency
  check ((source = 'interest' and source_scout_id is null) or (source = 'scout' and source_scout_id is not null));

-- マッチ条件から実績オファー・実績の入力・資料確認の列をなくす
alter table public.stylist_match_profiles drop constraint stylist_match_profile_results_core_required;
alter table public.stylist_match_profiles drop constraint stylist_match_profiles_verification_status_check;
alter table public.stylist_match_profiles
  drop column wants_performance_offer,
  drop column verification_status,
  drop column consistency_issues,
  drop column evidence_period_months,
  drop column avg_monthly_technical_sales,
  drop column avg_monthly_retail_sales,
  drop column avg_monthly_clients,
  drop column avg_monthly_named_clients,
  drop column average_ticket,
  drop column repeat_rate,
  drop column monthly_working_days,
  drop column average_daily_hours,
  drop column self_acquired_clients,
  drop column expected_transfer_clients,
  drop column assistant_usage;

-- 通知の種類からオファー・実績資料をなくす（行は0件。念のため削除してから制約を作り直す）
delete from public.notifications where type = any(array['salary_offer_received', 'salary_offer_revised', 'salary_offer_accepted', 'salary_offer_revision_requested', 'salary_offer_declined', 'evidence_verified', 'evidence_rejected', 'ops_offer_received']::text[]);
alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array['scout_received', 'scout_responded', 'interview_action_required', 'stylist_interest_received', 'hiring_interview_scheduled', 'hiring_interview_rescheduled', 'hiring_status_updated', 'hiring_offered', 'hiring_hired', 'hiring_declined_by_stylist', 'age_disclosure_requested', 'age_disclosure_approved', 'message_received', 'conversation_message', 'visit_request_received', 'party_report_requested', 'party_report_matched', 'party_report_mismatch']::text[]));

-- 給与オファーの一時停止の設定
delete from public.feature_pauses where feature = 'salary_offer_presentation';

-- ============================================================
-- 5. 実績資料の保存場所（Supabase の保護で SQL から消せない場合は警告だけ出し、ダッシュボードで消す）
-- ============================================================
do $$
declare v_policy text;
begin
  foreach v_policy in array array['stylist_evidence_storage_delete_own', 'stylist_evidence_storage_insert_own',
                                  'stylist_evidence_storage_select_admin', 'stylist_evidence_storage_select_own'] loop
    begin
      execute format('drop policy if exists %I on storage.objects', v_policy);
    exception when others then
      raise warning '0142: storage のポリシー % を削除できませんでした（%）。ダッシュボードの Storage → Policies から削除してください', v_policy, sqlerrm;
    end;
  end loop;
  begin
    delete from storage.buckets where id = 'stylist-evidence';
  exception when others then
    raise warning '0142: バケット stylist-evidence を削除できませんでした（%）。ダッシュボードの Storage から削除してください', sqlerrm;
  end;
end $$;

-- ============================================================
-- 6. 最終確認：残った関数・ビュー・ポリシーに、消したものへの参照が無いこと（あれば全体を取り消す）
-- ============================================================
do $$
declare v_bad text;
begin
  select string_agg(distinct p.oid::regprocedure::text || ' -> ' || w, ', ') into v_bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  cross join unnest(array['salary_offer', 'stylist_evidence', 'match_verification', 'source_salary_offer_id', 'evidence_verified', 'evidence_rejected', 'ops_offer', 'offer_update', 'evidence_update', 'performance_offer', 'wants_performance_offer', 'verification_status', 'consistency_issues', 'evidence_period_months', 'avg_monthly_technical_sales', 'avg_monthly_retail_sales', 'avg_monthly_clients', 'avg_monthly_named_clients', 'average_ticket', 'repeat_rate', 'monthly_working_days', 'average_daily_hours', 'self_acquired_clients', 'expected_transfer_clients', 'assistant_usage']::text[]) w
  where n.nspname = 'public' and p.prosrc ilike '%' || w || '%';
  if v_bad is not null then raise exception '0142 適用中止: 消したものを参照する関数が残っています: %', v_bad; end if;

  select string_agg(distinct v.viewname || ' -> ' || w, ', ') into v_bad
  from pg_views v cross join unnest(array['salary_offer', 'stylist_evidence', 'match_verification', 'source_salary_offer_id', 'evidence_verified', 'evidence_rejected', 'ops_offer', 'offer_update', 'evidence_update', 'performance_offer', 'wants_performance_offer', 'verification_status', 'consistency_issues', 'evidence_period_months', 'avg_monthly_technical_sales', 'avg_monthly_retail_sales', 'avg_monthly_clients', 'avg_monthly_named_clients', 'average_ticket', 'repeat_rate', 'monthly_working_days', 'average_daily_hours', 'self_acquired_clients', 'expected_transfer_clients', 'assistant_usage']::text[]) w
  where v.schemaname = 'public' and v.definition ilike '%' || w || '%';
  if v_bad is not null then raise exception '0142 適用中止: 消したものを参照するビューが残っています: %', v_bad; end if;

  select string_agg(distinct pol.schemaname || '.' || pol.tablename || '.' || pol.policyname, ', ') into v_bad
  from pg_policies pol cross join unnest(array['salary_offer', 'stylist_evidence', 'match_verification', 'source_salary_offer_id', 'evidence_verified', 'evidence_rejected', 'ops_offer', 'offer_update', 'evidence_update', 'performance_offer', 'wants_performance_offer', 'verification_status', 'consistency_issues', 'evidence_period_months', 'avg_monthly_technical_sales', 'avg_monthly_retail_sales', 'avg_monthly_clients', 'avg_monthly_named_clients', 'average_ticket', 'repeat_rate', 'monthly_working_days', 'average_daily_hours', 'self_acquired_clients', 'expected_transfer_clients', 'assistant_usage']::text[]) w
  where pol.schemaname = 'public' and (coalesce(pol.qual, '') ilike '%' || w || '%' or coalesce(pol.with_check, '') ilike '%' || w || '%');
  if v_bad is not null then raise exception '0142 適用中止: 消したものを参照するポリシーが残っています: %', v_bad; end if;
end $$;

commit;
