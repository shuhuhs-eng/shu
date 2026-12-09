-- 0138 ロールバック。
--
-- ★実データが入った後でも安全に実行できることを重視した設計:
--   - notifications_type_check は一切触れない（Section Eは既存のtype='message_received'に
--     乗るだけで、このCHECK制約自体を変更していないため、ロールバックでも変更不要。
--     既存の'message_received'通知行・将来'message_received'として作られる他の通知
--     （admin連絡の初回送信等、0138とは無関係のもの）にも一切影響しない）。
--   - 構造化された履行記録を失わない: admin_visit_slot_responses（候補日時への回答）・
--     admin_visit_slot_presentations（提示スナップショット）は削除しない。
--     いずれもRLS有効・直接権限なし（revoke all）のまま残すため、RPCを削除した
--     後はアプリから一切アクセスできない「凍結された履歴」になる（service_role・
--     postgresでの直接照会のみ可能）。再適用（0138を再度CREATEし直す）すれば、
--     既存の行はそのまま引き続き使える。
--   - _notify_on_admin_message()（既存trigger trg_admin_messages_notifyが呼ぶ、
--     本番の既存関数）は、0138が書き換えた2点（受付案件の担当者優先・
--     受付詳細へのリンク）だけを元に戻し、query-155で確認した適用前の本文へ
--     完全に復元する（trg_admin_messages_notify自体は0138が作ったものではない
--     ため削除しない。この関数のCREATE OR REPLACEだけで復元が完了する）。
--   - 削除するRPCはinbox_get_visit_slots・inbox_respond_visit_slots・
--     admin_get_visit_slot_responses（いずれも0138が新設したもの）のみ。
--   - admin_list_threadsは「適用直前の6引数版（ガードはis_admin_operator()、
--     実行権限はauthenticated・postgres）」へ完全に戻す（7引数版をDROPし、
--     6引数版をCREATEして実行権限を再付与する）。
--   - admin_threads.visit_request_id列は削除する（この列はadmin_audit_eventsから
--     always再構築可能な補助列であり、admin_audit_events自体は0138で一切変更
--     していないため、将来0138相当を再適用すれば同じ内容に自動で復元できる。
--     admin_visit_slot_responses/presentationsのthread_id・request_idは
--     admin_threads.id・admin_visit_requests.idを直接参照するため、この列の
--     削除では一切影響を受けない）。★列を削除する前に_notify_on_admin_message()・
--     _email_recipient_entitled()の両方を元の本文へ復元すること（復元前の本文は
--     いずれもt.visit_request_id／admin_threads.visit_request_idを参照するため、
--     先に列を消すと次の呼び出しでエラーになる。このファイルの実行順はその順）。
--   - admin_visit_slot_selections（運営が送信前に選ぶ一時的な選択）は削除する。
--     これは正常運用時には常に消費済み（空）のはずの「一回限りの送信指示」の
--     ステージング表であり、admin_visit_slot_responses/presentationsのような
--     完了済みの履行記録ではないため、削除しても履歴は失われない（送信前の
--     未送信の選択が残っていた場合のみ、その選択自体は失われる）。
-- ★既存のRPC・trigger（admin_create_thread・admin_post_message・
--   admin_create_visit_thread・admin_visit_forward_to_salon・
--   admin_visit_notify_schedule・admin_visit_slots・admin_visit_requests・
--   create_notification・create_hiring_notification・trg_admin_messages_notify・
--   trg_admin_messages_rules・aa_salon_card_gate等）は、_notify_on_admin_message()・
--   _email_recipient_entitled()の本文復元以外、このロールバックでは一切触れません。

begin;

-- _notify_on_admin_message() を適用前の本文（query-155で確認した本番の現行定義）へ
-- 完全に復元する。kind='to_recipient'分岐はもともと0138で変更していないため、
-- そのまま戻す（復元であり変更ではない）。
create or replace function public._notify_on_admin_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare t public.admin_threads; v_u uuid;
begin
  begin
    if new.kind not in ('to_recipient', 'from_recipient') then return new; end if;
    select * into t from public.admin_threads where id = new.thread_id;
    if not found then return new; end if;
    if new.kind = 'to_recipient' then
      for v_u in
        select t.recipient_user_id where t.audience = 'stylist'
        union
        select om.user_id from public.organization_members om where t.audience = 'salon' and om.organization_id = t.organization_id and om.role in ('company_owner', 'company_admin', 'recruiting_admin')
        union
        select sm.user_id from public.store_members sm join public.salon_stores s on s.id = sm.store_id
          where t.audience = 'salon' and t.store_id is not null and sm.store_id = t.store_id and s.organization_id = t.organization_id and sm.role in ('store_manager', 'recruiter')
      loop
        if v_u is not null and v_u <> new.author_user_id and exists (select 1 from auth.users where id = v_u) then
          insert into public.notifications (user_id, type, title, message, related_entity_type, related_entity_id, link_path)
          values (v_u, 'message_received', '運営から連絡が届いています', '内容はログイン後の画面でご確認ください。', 'admin_message', new.id, '/messages/' || t.id::text)
          on conflict (user_id, type, related_entity_id) do nothing;
        end if;
      end loop;
    else
      select m.author_user_id into v_u from public.admin_messages m where m.thread_id = t.id and m.kind = 'to_recipient' order by m.created_at desc, m.id limit 1;
      if not public._email_admin_valid(v_u) then v_u := t.created_by; end if;
      if not public._email_admin_valid(v_u) then
        select a.user_id into v_u from public.platform_admins a where public._email_admin_valid(a.user_id) order by a.created_at, a.user_id limit 1;
      end if;
      if v_u is not null then
        insert into public.notifications (user_id, type, title, message, related_entity_type, related_entity_id, link_path)
        values (v_u, 'message_received', '利用者から返信が届いています', '内容は管理画面でご確認ください。', 'admin_message', new.id, '/admin/messages/' || t.id::text)
        on conflict (user_id, type, related_entity_id) do nothing;
      end if;
    end if;
  exception when others then
    raise warning '_notify_on_admin_message failed (message %): % [%]', new.id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;
comment on function public._notify_on_admin_message is '本番の既存関数。0138の変更（受付案件の担当者優先・受付詳細へのリンク）をロールバックし、query-155で確認した適用前の本文へ復元した。';

-- _email_recipient_entitled() も適用前の本文（query-155で確認した本番の現行定義）へ
-- 完全に復元する。他の分岐は0138で変更していないため、そのまま戻す（復元であり変更ではない）。
create or replace function public._email_recipient_entitled(p_notification_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare n public.notifications; v_store uuid; v_thread uuid; v_kind text; v_u uuid; v_ok boolean;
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
    return exists (select 1 from public.platform_admins a where a.user_id = v_u) or exists (select 1 from public.admin_staff st where st.user_id = v_u and st.status = 'active');
  elsif n.type = 'message_received' then
    select m.thread_id, m.kind into v_thread, v_kind from public.admin_messages m where m.id = n.related_entity_id;
    if v_thread is null then return false; end if;
    if v_kind = 'from_recipient' then return exists (select 1 from public.platform_admins a where a.user_id = v_u); end if;
    return public._admin_thread_visible_to(v_thread, v_u);
  end if;
  return false;
end;
$$;
comment on function public._email_recipient_entitled is '本番の既存関数。0138の変更（message_received・from_recipient分岐でのvisit_request_id紐づきスタッフへの拡張）をロールバックし、query-155で確認した適用前の本文（from_recipientはplatform_admins限定）へ復元した。';

drop function if exists public.admin_get_visit_slot_responses(uuid);
drop function if exists public.inbox_respond_visit_slots(uuid, uuid, text, uuid);
drop function if exists public.inbox_get_visit_slots(uuid);
-- ★admin_visit_slot_responses・admin_visit_slot_presentationsはDROPしない
-- （上記のとおり、構造化された回答・提示履歴を保持する）。RLS有効・revoke all済みの
-- ため、RPCを削除した時点でアプリからは一切アクセスできなくなる。

drop function if exists public.admin_set_visit_slot_selection(uuid, text, uuid[]);
drop function if exists public.admin_list_visit_slots_for_party(uuid, text);
drop table if exists public.admin_visit_slot_selections;
-- ★admin_visit_slot_selectionsは「一回限りの送信指示」のステージング表であり、
-- 正常運用時は常に消費済み（空）のはずなので、DROPしても履行記録は失われない
-- （admin_visit_slot_responses/presentationsとは異なる扱い）。

drop trigger if exists trg_admin_threads_link_visit_request on public.admin_audit_events;
drop function if exists public._admin_threads_link_visit_request_from_audit();

-- admin_list_threads を適用直前の6引数版（p_visit_request_id無し、ガードは
-- is_admin_operator()、実行権限はauthenticated・postgres）へ戻す。
drop function if exists public.admin_list_threads(uuid, uuid, uuid, text, integer, integer, uuid);

create function public.admin_list_threads(p_organization_id uuid default null, p_store_id uuid default null, p_visit_case_id uuid default null,
  p_status text default null, p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_offset int := greatest(coalesce(p_offset, 0), 0); v_result jsonb;
begin
  if not public.is_admin_operator() then raise exception 'admin access required'; end if;
  if p_status is not null and p_status not in ('open_internal','waiting_recipient','waiting_admin','done') then raise exception 'invalid status'; end if;
  with m as (
    select t.* from public.admin_threads t
    where (p_organization_id is null or t.organization_id = p_organization_id)
      and (p_store_id is null or t.store_id = p_store_id)
      and (p_visit_case_id is null or t.visit_case_id = p_visit_case_id)
      and (p_status is null or t.status = p_status)
  ), page as (select * from m order by updated_at desc, id limit v_limit offset v_offset)
  select jsonb_build_object('total', (select count(*) from m),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'audience', p.audience, 'subject', p.subject, 'status', p.status, 'updated_at', p.updated_at,
        'organization_id', p.organization_id, 'organization_name', (select o.name from public.salon_organizations o where o.id = p.organization_id),
        'store_id', p.store_id, 'store_name', (select s.store_name from public.salon_stores s where s.id = p.store_id),
        'visit_case_id', p.visit_case_id, 'recipient_user_id', p.recipient_user_id,
        'recipient_access_lost', (p.audience = 'salon' and p.recipient_user_id is not null and not public._admin_salon_access(p.organization_id, p.store_id, p.recipient_user_id)),
        'delivery_failed', exists (select 1 from public.admin_message_deliveries d join public.admin_messages mm on mm.id = d.message_id
                                   where mm.thread_id = p.id and d.status = 'failed')
      ) order by p.updated_at desc, p.id) from page p), '[]'::jsonb)) into v_result;
  return v_result;
end $$;

revoke all on function public.admin_list_threads(uuid, uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_threads(uuid, uuid, uuid, text, integer, integer) to authenticated, postgres;

drop index if exists public.admin_threads_visit_request_id_idx;
alter table public.admin_threads drop column if exists visit_request_id;

commit;

-- ロールバック後の確認:
--   select count(*) from pg_proc where proname='admin_list_threads' and pronamespace='public'::regnamespace; -- 1件のみ
--   select pg_get_function_arguments(oid) from pg_proc where proname='admin_list_threads' and pronamespace='public'::regnamespace; -- 6引数に戻ること
--   select pg_get_functiondef(oid) ilike '%is_admin_operator()%' from pg_proc where proname='admin_list_threads'; -- true
--   select grantee from information_schema.role_routine_grants where routine_name='admin_list_threads'; -- authenticated・postgresの両方
--   select exists (select 1 from information_schema.columns where table_name='admin_threads' and column_name='visit_request_id'); -- false
--   select to_regclass('public.admin_visit_slot_responses'); -- 残っていること（削除しない）
--   select to_regclass('public.admin_visit_slot_presentations'); -- 残っていること（削除しない）
--   select count(*) from public.admin_visit_slot_responses; -- ロールバック前と同じ件数（データ保持の確認）
--   select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.notifications'::regclass and conname='notifications_type_check'; -- ロールバック前と完全に同じ（変更していない）
--   select pg_get_functiondef(oid) ilike '%assigned_admin_id%' from pg_proc where proname='_notify_on_admin_message'; -- false（0138の変更が完全に取れていること）
--   select tgname from pg_trigger where tgrelid='public.admin_messages'::regclass and not tgisinternal; -- aa_salon_card_gate・trg_admin_messages_notify・trg_admin_messages_rulesの3件のまま（0138が増やしたtriggerは無い）
--   select pg_get_functiondef(oid) ilike '%visit_request_id%' from pg_proc where proname='_email_recipient_entitled'; -- false（0138の変更が完全に取れていること）
--   select to_regclass('public.admin_visit_slot_selections'); -- null（DROP済み）
-- ★アプリ側（lib/messages/rpc.ts・app/admin/visit-requests/[id]/page.tsx・
--   app/messages/[threadId]/page.tsx等）も、このロールバックと同時に該当コミットを
--   revertしてください（新しいRPC・列を前提にしたコードが残っているとエラーになります）。
