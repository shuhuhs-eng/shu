-- 0138 適用後チェック（読み取り専用）。

-- 1. 列・テーブルが追加されたこと。
select exists (
  select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'admin_threads' and column_name = 'visit_request_id'
) as visit_request_id_added;
select to_regclass('public.admin_visit_slot_responses') as admin_visit_slot_responses_added;
select to_regclass('public.admin_visit_slot_presentations') as admin_visit_slot_presentations_added;
select to_regclass('public.admin_visit_slot_selections') as admin_visit_slot_selections_added;
select proname from pg_proc where proname in ('admin_list_visit_slots_for_party', 'admin_set_visit_slot_selection') and pronamespace = 'public'::regnamespace;

-- 2. indexが作られたこと。
select indexname from pg_indexes where tablename = 'admin_threads' and indexname = 'admin_threads_visit_request_id_idx';
select indexname from pg_indexes where tablename = 'admin_visit_slot_responses';
select indexname from pg_indexes where tablename = 'admin_visit_slot_presentations';

-- 3. backfillの結果。preapply_checkの4〜6の数値と比較してください
--    （matched_count + ambiguous_thread_count + dangling_reference_count は、preapply_checkの4の数値と一致するはずです）。
select
  count(*) filter (where visit_request_id is not null) as matched_count,
  count(*) filter (where visit_request_id is null) as still_null_count
from public.admin_threads;

-- 3b. ★backfill対象スレッド（trigger導入前に作られた過去スレッド）には、
--     候補日時のpresentationsを一括登録しない（実際に提示した候補を確認
--     できないため）。この時点（適用直後・まだ新しい連絡を1件も送っていない
--     状態）ではadmin_visit_slot_presentationsは必ず0件のはず:
select count(*) as presentations_immediately_after_apply from public.admin_visit_slot_presentations;
--     ↑ 0件であること。0件でなければbackfillの撤回が効いていないため中止してご連絡ください。

-- 4. triggerが作られたこと。
select tgname, tgenabled, tgrelid::regclass as on_table from pg_trigger where tgname = 'trg_admin_threads_link_visit_request';

-- 5. admin_list_threads が「ちょうど1件」の7引数版だけになっていること（旧6引数版と新7引数版の
--    2つが残っていないか。2件以上ならDROPが効いておらず、既存呼び出しが曖昧になる危険あり）。
select count(*) as overload_count, array_agg(pg_get_function_arguments(oid)) as args_list
from pg_proc where proname = 'admin_list_threads' and pronamespace = 'public'::regnamespace;

-- 5b. ガードがis_admin_operator()のまま（is_platform_admin()に戻っていない）こと。
select pg_get_functiondef(oid) ilike '%is_admin_operator()%' as uses_is_admin_operator
from pg_proc where proname = 'admin_list_threads' and pronamespace = 'public'::regnamespace;

-- 6. admin_list_threads の実行権限が authenticated・postgres の両方に付与されていること
--    （DROPで失われていないか。本番の現行権限と同じ2ロールであること）。
select grantee, privilege_type
from information_schema.role_routine_grants
where routine_name = 'admin_list_threads' and routine_schema = 'public';

-- 7. ★既存機能への影響確認: /admin/messages（visit_request_idを渡さない既存の呼び出し）が
--    正常に動くことを実際に開いて確認する（このSQLでは確認できない。手順8参照）。

-- 8. ★実地確認手順（このSQL単体では確認できません）。
--    a. /admin/messages を開く（既存のvisit_request_id無し呼び出し）→ エラーにならないこと。
--    b. 受付詳細画面の「この受付の連絡を作る」で1件送信 → 直後のスレッドでvisit_request_idが設定されること:
select id, visit_request_id, created_at from public.admin_threads order by created_at desc limit 5;
--    c. 受付詳細画面の三者間調整パネルの「①サロンへ連絡する」で1件送信 → 同様に確認
--       （admin_visit_forward_to_salonはadmin_create_visit_threadを内部で呼ぶため、
--       visit_request_idが設定されるはずです。設定されない場合はtriggerの不具合のため中止しご連絡ください）。
--    d. ★候補A・B・Cを登録し、選択画面でA・Cだけを選んでから連絡を送る
--       （「候補を記録する」でstylist向けに3件登録 →「①サロンへ連絡する」の候補選択
--       チェックリストでA・Cだけにチェック → 送信）。送信直後のスレッドの
--       presentationsにA・Cだけが入り、Bは入っていないこと:
select pr.thread_id, s.id as slot_id, s.starts_at from public.admin_visit_slot_presentations pr
  join public.admin_visit_slots s on s.id = pr.slot_id order by pr.presented_at desc limit 10;
--       ↑ Bのslot_idがこの結果に含まれないことを確認する。送信に使ったadmin_visit_slot_selections
--       の該当行は消費されて0件になっていること:
select count(*) as remaining_selection_rows from public.admin_visit_slot_selections;
--    e. 相手側（サロン）でdの連絡を開く → 候補日時セクションにA・Cだけが表示され、
--       Bは表示されないこと（画面で確認）。Bのslot_idを直接指定してinbox_respond_visit_slots
--       を呼ぶと'chosen slot was not presented in this thread'で拒否されることを確認する。
--    f. 相手側で候補日時のある受付へ「候補日時を選ぶ」を1回操作する:
select id, response, chosen_slot_id, created_at from public.admin_visit_slot_responses order by created_at desc limit 5;
--       → 対応するadmin_messagesにkind='from_recipient'の自動生成本文が1件増えていること:
select id, kind, body, created_at from public.admin_messages order by created_at desc limit 5;
--    g. ★2人の運営担当者による同時操作の確認（同じ受付案件を2つのブラウザ・
--       2つの運営アカウントXさん・Yさんで開く）。候補はD・E・Fの3件を登録しておく:
--       1. Xの画面で「①サロンへ連絡する」のチェックリストでDにチェックを入れる
--          （まだ「サロンへ連絡する」ボタンは押さない）。
--       2. Yの画面で同じチェックリストでEにチェックを入れて先に送信する。
--       3. Xの画面で（Dにチェックが入ったまま）送信する。
--       4. admin_messages（kind='to_recipient'、audience=salon）の送信者
--          (author_user_id)ごとに、そのスレッドのpresentationsを確認する:
select m.id as message_id, m.author_user_id as sender, m.thread_id, m.created_at,
  (select array_agg(s.starts_at order by s.starts_at) from public.admin_visit_slot_presentations pr
     join public.admin_visit_slots s on s.id = pr.slot_id where pr.thread_id = m.thread_id) as presented_slot_times
from public.admin_messages m
where m.kind = 'to_recipient' and m.thread_id in (
  select id from public.admin_threads where visit_request_id = (select id from public.admin_visit_requests order by created_at desc limit 1)
)
order by m.created_at desc limit 5;
--       ↑ Xが送った行の候補にDだけが入っていること、Yが送った行の候補に
--       Eだけが入っていること（互いのチェックが紛れ込んでいないこと）を確認する。
--       5. 操作の順序を入れ替えても（Yが後に送信する等）同じ結果になることを確認する。
--    h. ★過去スレッド（0138適用前から存在した、backfillでvisit_request_idだけが
--       設定されたスレッド）を相手側で開く → 「候補日時」セクション自体が表示
--       されないこと（本文のやり取りは通常どおり表示される）。対象のスレッドを選ぶ:
select t.id as old_thread_id, t.visit_request_id, t.created_at
from public.admin_threads t
where t.visit_request_id is not null
  and not exists (select 1 from public.admin_visit_slot_presentations p where p.thread_id = t.id)
order by t.created_at limit 5;
--       ↑ ここに出たthread_idのうち、0138適用前から存在していたものを相手側の
--       /messages/{thread_id}で開き、候補日時セクションが出ないことを確認する。

-- 9a. ★返信通知の実地確認（担当者が割り当て済みの受付案件で、サロンまたは美容師が
--     本文返信・候補日時への回答のいずれかを1件行った後に実行する）:
--     担当運営のnotificationsにtype='message_received'・related_entity_type='admin_message'
--     の行が1件増えていること、link_pathが正しい受付案件を指していること。
select id, user_id, type, related_entity_type, related_entity_id, link_path, created_at
from public.notifications
where type = 'message_received' and related_entity_type = 'admin_message'
order by created_at desc limit 5;
--     ↑ link_pathが /admin/visit-requests/{正しい受付案件id} になっていることを目視で確認する。

-- 9b. ★メール確認は3段階に分けて報告すること:
--     段階1「送信待ちに登録」= notification_email_outboxに行が積まれているか。
--     段階2「配信可否の判定を通過」= _email_recipient_entitled()がtrueか（9hで確認）。
--     段階3「実際に到着」= status='sent'（または実際のメールボックスでの受信確認）。
--     段階1を確認する: 上記9aの通知idに対応して、notification_email_outboxに1件
--     （mail_kind='notice'、template_key='message_reply_received'）が積まれていること
--     （_enqueue_notification_email trigger経由。0138はこのtrigger・_email_template_keyを
--     一切変更していない）:
select o.id, o.notification_id, o.mail_kind, o.template_key, o.status, o.created_at
from public.notification_email_outbox o
join public.notifications n on n.id = o.notification_id
where n.type = 'message_received' and n.related_entity_type = 'admin_message'
order by o.created_at desc limit 5;
--     ↑ statusが'pending'（まだ送信待ち）であれば段階1は通過。もし'cancelled'等に
--     なっていた場合、notification_email_config.enabled_fromが未設定（メール送信機能
--     自体が無効）の可能性があるため、下記で確認する:
select enabled_from from public.notification_email_config;
--     ↑ nullまたは未来の日時の場合、検証環境ではメール送信自体が無効になっている
--     可能性がある（この場合、段階3「実際に到着」は検証DBでは確認できない。
--     段階1・2（登録・entitlement）までで報告すること）。

-- 9c. 未割当（またはassigned_admin_idが無効）の受付案件で同様の返信を1件行った場合、
--     9a・9bと同じクエリで、従来の宛先決定順（最後にto_recipientを送った運営→
--     スレッド作成者→最も早く登録された有効な運営）で解決された1名に通知が
--     1件作られること（0138は宛先ロジックを「担当者優先」に変えただけで、
--     未割当時のフォールバック自体は本番の既存ロジックのまま）。

-- 9d. 重複が無いこと: 同じadmin_messages.idに対して、notificationsの行が2件以上
--     （同じuser_idでも別のuser_idでも）作られていないこと。新規triggerを追加していないため、
--     既存trg_admin_messages_notify1本だけが発火し、構造的に2件目は作られない。
select related_entity_id, count(*) as notif_count, array_agg(distinct user_id) as recipients
from public.notifications
where type = 'message_received' and related_entity_type = 'admin_message'
group by related_entity_id
having count(*) > 1;
--     ↑ 0行が正常（1通の返信につき通知は最大1件）。

-- 9e. 0138が新しいtrigger・ヘルパーを追加していないこと（既存のtrg_admin_messages_notify・
--     _notify_on_admin_message()だけが使われていること）。
select tgname, tgrelid::regclass as on_table
from pg_trigger
where tgrelid = 'public.admin_messages'::regclass and not tgisinternal;
--     ↑ aa_salon_card_gate・trg_admin_messages_notify・trg_admin_messages_rulesの3件のまま
--       （preapply_checkの10cと同じであること）。

-- 9f. _notify_on_admin_message()の本文に、0138の変更（担当者優先・受付詳細へのリンク）が
--     反映されていること。kind='to_recipient'分岐（'/messages/'へのinsert文）は
--     1文字も変わっていないことも確認する。
select
  pg_get_functiondef(oid) ilike '%assigned_admin_id%' as mentions_assigned_admin_id,
  pg_get_functiondef(oid) ilike '%/admin/visit-requests/%' as mentions_visit_request_link,
  pg_get_functiondef(oid) ilike '%''運営から連絡が届いています''%' as to_recipient_branch_unchanged
from pg_proc where proname = '_notify_on_admin_message' and pronamespace = 'public'::regnamespace;

-- 9j. _email_recipient_entitled()の本文に、Section Fの拡張（visit_request_id紐づき・
--     _email_admin_valid）が反映されていること。
select
  pg_get_functiondef(oid) ilike '%visit_request_id%' as mentions_visit_request_id,
  pg_get_functiondef(oid) ilike '%_email_admin_valid%' as mentions_email_admin_valid
from pg_proc where proname = '_email_recipient_entitled' and pronamespace = 'public'::regnamespace;

-- 9g. notifications_type_check が0138で変更されていないこと（Section Eは既存の
--     'message_received'に乗るだけで、ALTER TABLE ... CHECK は一切実行していない）。
--     preapply_checkで事前に保存した定義と完全に一致するはずです。
select pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.notifications'::regclass and contype = 'c' and conname = 'notifications_type_check';

-- 9h. 段階2「配信可否の判定を通過」を確認する: メール送信時の権限判定（0138のSection F
--     で拡張した_email_recipient_entitled）の実地確認。3通りの受付案件（責任者担当・
--     一般運営スタッフ担当・未割当）で返信を1件ずつ作り、いずれもentitled=trueになることを
--     直接呼んで確認する（SQL editorからservice_role等で実行することを想定）:
--       - 1件目: 受付担当者(assigned_admin_id)がplatform_admins本人の案件。
--       - 2件目: 受付担当者がplatform_admins以外の有効なadmin_staffの案件
--         （0138適用前はここがfalseになり、メールが送られなかった想定のケース）。
--       - 3件目: 担当者が未割当（または無効）の案件（従来のフォールバック順で
--         解決された運営1名がentitledになること）。
select n.id as notification_id, n.user_id,
  exists (select 1 from public.platform_admins a where a.user_id = n.user_id) as recipient_is_platform_admin,
  exists (select 1 from public.admin_staff st where st.user_id = n.user_id and st.status = 'active') as recipient_is_admin_staff,
  public._email_recipient_entitled(n.id) as entitled
from public.notifications n
where n.type = 'message_received' and n.related_entity_type = 'admin_message'
order by n.created_at desc limit 10;
--     ↑ 3件ともentitled=trueであることを確認する（0138適用前はrecipient_is_platform_admin=false
--       の行がentitled=falseだったはず）。
-- 9h2. 段階3「実際に到着」の確認: notification_email_outboxのstatusが'sent'になるには、
--     実際にメール送信を行うワーカー（cron・edge function等。0138の対象外、本リポジトリの
--     範囲外）が動く必要がある。検証環境でそのワーカーが動いていない場合、statusは
--     'pending'のまま進まない。これは0138の不具合ではなく、「段階3は検証DBのSQLだけでは
--     確認できない」という制約として報告すること。ワーカーが動く環境であれば、
--     以下で実際の到着を確認する:
select o.id, o.status, o.sent_at, o.provider_message_id
from public.notification_email_outbox o
join public.notifications n on n.id = o.notification_id
where n.type = 'message_received' and n.related_entity_type = 'admin_message'
order by o.created_at desc limit 10;
--     ↑ status='sent'かつsent_atが設定されていれば段階3まで確認できたことになる。
--     実際のメールボックスでの受信確認ができる環境であれば、それも併せて報告すること。
-- 9i. ★対象外のユーザーには送信されないこと（entitlementが特定の1名に限定されている）の確認:
--     9hの2件目の通知のuser_id以外の、別の有効なadmin_staffの誰かのidを使って
--     同じ通知idを評価しても、本来の宛先以外は無関係（notifications行自体がその人の
--     ものではないため、notifications.user_id=auth.uid()のRLSで他人の通知は
--     そもそも見えない。entitled判定もn.user_id固定で、呼び出し元のuidは見ていない）。
--     念のため、visit_request_idに紐づかない通常の運営連絡（message_received・
--     kind=to_recipient）の通知は、この拡張の影響を受けていないことも確認する:
select n.id, n.user_id, public._email_recipient_entitled(n.id) as entitled
from public.notifications n
join public.admin_messages m on m.id = n.related_entity_id
where n.type = 'message_received' and m.kind = 'to_recipient'
order by n.created_at desc limit 5;
--     ↑ 0138適用前と同じ結果（_admin_thread_visible_toの判定のまま）になることを確認する。

-- 10. 既存関数（admin_create_thread・admin_post_message・admin_set_thread_status・
--    admin_get_thread・admin_record_delivery・inbox_list_threads・inbox_get_thread・
--    inbox_reply・admin_create_visit_thread・admin_visit_forward_to_salon・
--    admin_visit_notify_schedule・create_notification・create_hiring_notification）が
--    無変更であることの確認。
select p.proname, pg_get_functiondef(p.oid) ilike '%visit_request_id%' as mentions_new_column
from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('admin_create_thread','admin_post_message','admin_set_thread_status','admin_get_thread',
                     'inbox_list_threads','inbox_get_thread','inbox_reply',
                     'admin_create_visit_thread','admin_visit_forward_to_salon','admin_visit_notify_schedule',
                     'create_notification','create_hiring_notification')
order by p.proname;
-- ↑ admin_create_visit_thread・admin_visit_forward_to_salon・admin_visit_notify_scheduleは
--   元からvisit_request_idを引数名として含むため true が正常（本文自体は0138で変更していない）。
--   それ以外（admin_create_thread・admin_post_message等）は false であることを確認してください。
