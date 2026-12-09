-- 0138 本番確認用（読み取り専用・1本にまとめ）。
-- ★このファイルの項目1〜9は、query-154・query-155（本番の読み取り専用チェック）で
-- 既に回答済みです（admin_list_threadsは6引数・is_admin_operator()、
-- email_outboxという名前のテーブルは存在せず実体はnotification_email_outbox、
-- 等）。参照用として残していますが、新たに実行する場合は項目4・5の誤記
-- （email_outbox → notification_email_outbox）を修正済みの下記で実行してください。
-- 目的: (1) admin_list_threadsの現行定義が0138の前提と一致するか、
--       (2) admin_get_thread/admin_post_messageのガードがis_platform_admin()のままか
--           is_admin_operator()へ既に更新されているか（運営スタッフが受付詳細の
--           連絡履歴・返信欄を使えるかに直結）、
--       (3) notification_email_outboxの列定義、
--       (4) 'ops_visit_request'をnotification_email_outboxへ投入している関数
--           （運営向け通知を同じ経路に乗せるために必要）。
-- 実行後、結果をそのまま共有してください。

-- 1. admin_list_threads の現行定義・引数・戻り値（0138のdrop+createの前提と一致するか確認）。
select
  p.oid::regprocedure as signature,
  pg_get_function_arguments(p.oid) as args,
  pg_get_functiondef(p.oid) as full_definition
from pg_proc p
where p.proname = 'admin_list_threads' and p.pronamespace = 'public'::regnamespace;

-- 2. admin_list_threads の実行権限（どのロールにgrantされているか）。
select grantee, privilege_type
from information_schema.role_routine_grants
where routine_name = 'admin_list_threads' and routine_schema = 'public';

-- 3. admin_get_thread・admin_post_message の現行ガード（is_platform_admin か is_admin_operator か）。
select
  p.proname,
  pg_get_functiondef(p.oid) ilike '%is_platform_admin()%' as uses_is_platform_admin,
  pg_get_functiondef(p.oid) ilike '%is_admin_operator()%' as uses_is_admin_operator
from pg_proc p
where p.proname in ('admin_get_thread', 'admin_post_message', 'inbox_list_threads', 'inbox_get_thread', 'inbox_reply')
  and p.pronamespace = 'public'::regnamespace;

-- 4. notification_email_outbox の列定義一式（email_outboxという名前のテーブルは
--    存在しないことをquery-154で確認済み。実体はこちら）。
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'notification_email_outbox'
order by ordinal_position;

-- 5. notification_email_outbox の制約（notification_idの参照先・template_keyの許容値等）。
select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.notification_email_outbox'::regclass;

-- 6. 'ops_visit_request' という文字列を本文(prosrc)に含む関数・トリガーを総当たりで検索
--    （これが notification_email_outbox への投入元を特定する最短経路）。
select p.proname, p.prosrc ilike '%ops_visit_request%' as mentions_ops_visit_request
from pg_proc p
where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%ops_visit_request%';

-- 7. 上記6で見つかった関数それぞれの全文（6の結果を見てから、該当するproname分だけ下記のinを書き換えて実行）。
-- 例: select pg_get_functiondef(oid) from pg_proc where proname in ('admin_visit_forward_to_salon', 'admin_claim_visit_request') and pronamespace='public'::regnamespace;

-- 8. 参考: admin_visit_requests の列一覧（0138のRPCが参照する列が実在するかの最終確認）。
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'admin_visit_requests'
order by ordinal_position;

-- 9. 参考: notifications.type のCHECK制約一覧（emailがこの経路を通る種別かどうかの判断材料）。
select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.notifications'::regclass and contype = 'c';
