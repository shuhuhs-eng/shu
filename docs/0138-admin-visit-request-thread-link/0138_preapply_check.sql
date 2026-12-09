-- 0138 適用前チェック（読み取り専用）。
-- ★先に 0138_production_verification_readonly.sql（query-154）・query-155で
--   取得済みの結果を確認し、admin_list_threads の現行定義が0138の前提（6引数:
--   organization_id, store_id, visit_case_id, status, limit, offset、
--   ガードはis_admin_operator()）と一致すること、_notify_on_admin_message()の
--   現行本文がquery-155の内容と一致することを確認してから、このファイルに
--   進んでください。一致しない場合は0138を適用せず、差分をご連絡ください。

-- 1. 前提テーブルが実在すること。
select to_regclass('public.admin_visit_requests') as admin_visit_requests_exists;
select to_regclass('public.admin_visit_slots') as admin_visit_slots_exists;

-- 2. 新設する列・テーブルがまだ存在しないこと（存在する場合は適用済みの可能性）。
select exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'admin_threads' and column_name = 'visit_request_id'
) as visit_request_id_already_exists;
select to_regclass('public.admin_visit_slot_responses') as admin_visit_slot_responses_already_exists;  -- nullなら未作成でOK
select to_regclass('public.admin_visit_slot_presentations') as admin_visit_slot_presentations_already_exists;  -- nullなら未作成でOK
select to_regclass('public.admin_visit_slot_selections') as admin_visit_slot_selections_already_exists;  -- nullなら未作成でOK

-- 3. 現在のスレッド総数（backfill対象の母数）。
select count(*) as admin_threads_total from public.admin_threads;

-- 4. admin_audit_events から読み取れる「thread_created かつ visit_request_id 付き」の件数。
select count(*) as thread_created_with_visit_request_id
from public.admin_audit_events
where action = 'thread_created' and target_type = 'thread'
  and after_value ? 'visit_request_id' and after_value->>'visit_request_id' is not null;

-- 5. 曖昧（同じスレッドに複数の異なる visit_request_id が記録されている）な件数の事前確認。
select count(*) as ambiguous_thread_count
from (
  select target_id
  from public.admin_audit_events
  where action = 'thread_created' and target_type = 'thread'
    and after_value ? 'visit_request_id' and after_value->>'visit_request_id' is not null
  group by target_id
  having count(distinct after_value->>'visit_request_id') > 1
) dupes;

-- 6. 参照先が存在しない（admin_visit_requestsに無い）件数の事前確認。
select count(*) as dangling_reference_count
from (
  select target_id, (array_agg(distinct after_value->>'visit_request_id'))[1]::uuid as vrid
  from public.admin_audit_events
  where action = 'thread_created' and target_type = 'thread'
    and after_value ? 'visit_request_id' and after_value->>'visit_request_id' is not null
  group by target_id
  having count(distinct after_value->>'visit_request_id') = 1
) one
where not exists (select 1 from public.admin_visit_requests r where r.id = one.vrid);

-- 7. admin_list_threads の現在のオーバーロード数（1件であること。複数なら0138を中止）。
select count(*) as admin_list_threads_overload_count
from pg_proc where proname = 'admin_list_threads' and pronamespace = 'public'::regnamespace;

-- 7b. admin_list_threads の現行ガード（is_admin_operator()であること。is_platform_admin()に
--     変わっていたら0138のSection Bはそのまま適用できるが、ロールバック後の挙動が変わるため
--     適用前にご連絡ください）。
select pg_get_functiondef(oid) ilike '%is_admin_operator()%' as uses_is_admin_operator,
       pg_get_functiondef(oid) ilike '%is_platform_admin()%' as uses_is_platform_admin
from pg_proc where proname = 'admin_list_threads' and pronamespace = 'public'::regnamespace;

-- 7c. admin_list_threads の現在の実行権限（authenticated・postgresの両方であること）。
select grantee, privilege_type
from information_schema.role_routine_grants
where routine_name = 'admin_list_threads' and routine_schema = 'public';

-- 8. admin_visit_slots の既存件数（候補日時機能の実データ確認用）。
select count(*) as admin_visit_slots_total, count(distinct request_id) as distinct_requests_with_slots
from public.admin_visit_slots;

-- 9. 現在のマイグレーション番号の最大値（0138が本当に次の空き番号か最終確認）。
select version from supabase_migrations.schema_migrations order by version desc limit 5;

-- 10. notifications.type に 'message_received' が既に含まれていること（Section Eはこの
--     既存typeに乗るだけで、notifications_type_check自体は一切変更しない。含まれていない
--     場合はSection Eの前提が崩れるため適用を中止してご連絡ください）。
select pg_get_constraintdef(oid) ilike '%message_received%' as message_received_already_allowed
from pg_constraint
where conrelid = 'public.notifications'::regclass and contype = 'c' and conname = 'notifications_type_check';

-- 10b. ★Section Eは既存関数 _notify_on_admin_message() を書き換える（新規trigger・
--      ヘルパーは追加しない）。query-155で確認した本文から1文字でも変わっていれば、
--      0138のCREATE OR REPLACEが他の変更を巻き戻してしまう危険があるため、
--      適用前に必ず下記の現在の本文をquery-155の内容と一字一句比較してください
--      （特にkind='to_recipient'分岐・宛先のフォールバック順）。
select pg_get_functiondef(oid) as current_notify_on_admin_message_body
from pg_proc where proname = '_notify_on_admin_message' and pronamespace = 'public'::regnamespace;

-- 10c. admin_messagesの既存trigger一覧（trg_admin_messages_notify・trg_admin_messages_rules・
--      aa_salon_card_gateの3件のままであること。0138はこれらのうちどれも新設しない）。
select tgname, tgrelid::regclass as on_table
from pg_trigger
where tgrelid = 'public.admin_messages'::regclass and not tgisinternal;

-- 10d. _email_admin_valid()（0138の新しい分岐が依存する既存関数）が存在すること。
select proname from pg_proc where proname = '_email_admin_valid' and pronamespace = 'public'::regnamespace;

-- 10e. ★Section Fは既存関数 _email_recipient_entitled() を書き換える。query-155で
--      確認した本文から1文字でも変わっていれば0138のCREATE OR REPLACEが他の変更を
--      巻き戻す危険があるため、適用前に必ず下記の現在の本文をquery-155の内容と
--      一字一句比較してください（特にmessage_received以外の分岐。1行も変更しない）。
select pg_get_functiondef(oid) as current_email_recipient_entitled_body
from pg_proc where proname = '_email_recipient_entitled' and pronamespace = 'public'::regnamespace;

-- 10f. 参考: platform_admins・一般の運営スタッフ(admin_staff)それぞれの人数
--      （Section Fの拡張が実際に効く対象の母数）。
select count(*) as platform_admins_total from public.platform_admins;
select count(*) as admin_staff_active_total from public.admin_staff where status = 'active';

-- 11. assigned_admin_idが設定済みの受付案件数（0138の新しい優先順位が実際に使われる
--     母数の参考値）。未割当の件数は、従来のフォールバック順（最後にto_recipientを
--     送った運営→スレッド作成者→最も早く登録された有効な運営）がそのまま使われる。
select count(*) as assigned_total, count(*) filter (where status not in ('attended','closed')) as assigned_open
from public.admin_visit_requests where assigned_admin_id is not null;
select count(*) as unassigned_total, count(*) filter (where status not in ('attended','closed')) as unassigned_open
from public.admin_visit_requests where assigned_admin_id is null;

-- 11b. assigned_admin_idが設定されていても、その人が有効（_email_admin_valid）でない
--      ケースが無いかの参考値（この場合は0138の新しい分岐がフォールバックへ流れる）。
select count(*) as assigned_but_invalid
from public.admin_visit_requests where assigned_admin_id is not null and not public._email_admin_valid(assigned_admin_id);

-- 12. ★メール送信（段階3「実際に到着」）が検証環境で確認可能かどうかの事前確認。
--     enabled_fromがnull・未来日時、またはメール送信ワーカーが動いていない環境では、
--     段階1「送信待ちに登録」・段階2「配信可否の判定を通過」までしか確認できない
--     （これは0138の制約ではなく検証環境側の制約）。
select enabled_from from public.notification_email_config;
