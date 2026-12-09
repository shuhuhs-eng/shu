import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = (p: string) => readFileSync(new URL(`../docs/0138-admin-visit-request-thread-link/${p}`, import.meta.url), "utf8");
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const draft = sql("0138_admin_visit_request_thread_link.draft.sql");
const rollback = sql("0138_rollback.sql");

test("0138draftはsupabase/migrations配下ではない（既存の回帰ガードに合わせる）", () => {
  assert.throws(() => readFileSync(new URL("../supabase/migrations/0138_admin_visit_request_thread_link.sql", import.meta.url)));
});

test("admin_list_threads: 旧6引数版を明示的にDROPしてから7引数版をCREATEする（CREATE OR REPLACEで引数を増やさない）。ガードは本番確認済みのis_admin_operator()", () => {
  assert.match(draft, /drop function public\.admin_list_threads\(uuid, uuid, uuid, text, integer, integer\);/);
  assert.match(draft, /create function public\.admin_list_threads\(p_organization_id uuid default null, p_store_id uuid default null, p_visit_case_id uuid default null,\s*\n\s*p_status text default null, p_limit integer default 50, p_offset integer default 0, p_visit_request_id uuid default null\)/);
  assert.match(draft, /admin_list_threads.*が1件ではありません/);
  // 本番確認（query-154）により、is_admin_operator()が現行ガードであることが判明したため、
  // is_platform_admin()への誤った後退をしていないことを固定する。
  const bSection = draft.slice(draft.indexOf("create function public.admin_list_threads"), draft.indexOf("revoke all on function public.admin_list_threads(uuid, uuid, uuid, text, integer, integer, uuid)"));
  assert.match(bSection, /if not public\.is_admin_operator\(\) then raise exception 'admin access required'; end if;/);
  assert.doesNotMatch(bSection, /is_platform_admin/);
  // 実行権限は本番確認済みのauthenticated・postgresの両方へ再付与する（DROPでACLが失われるため）。
  assert.match(draft, /grant execute on function public\.admin_list_threads\(uuid, uuid, uuid, text, integer, integer, uuid\) to authenticated, postgres;/);
});

test("admin_list_threadsのロールバックも、本番確認済みのis_admin_operator()・authenticated+postgres権限で6引数版へ戻す", () => {
  assert.match(rollback, /if not public\.is_admin_operator\(\) then raise exception 'admin access required'; end if;/);
  assert.match(rollback, /grant execute on function public\.admin_list_threads\(uuid, uuid, uuid, text, integer, integer\) to authenticated, postgres;/);
});

test("候補日時: 相手側の受信画面には、このスレッドが『実際に提示した』候補（presentations）だけを見せる", () => {
  const body = draft.slice(draft.indexOf("function public.inbox_get_visit_slots"), draft.indexOf("$$;\ncomment on function public.inbox_get_visit_slots"));
  assert.match(body, /from public\.admin_visit_slot_presentations p\s*\n\s*join public\.admin_visit_slots s on s\.id = p\.slot_id\s*\n\s*where p\.thread_id = p_thread_id/);
  // admin_visit_slots全体をrequest_id・partyだけで直接フィルタしていない（スレッド作成後に
  // 追加された候補・未送信の候補まで見えてしまう不具合を修正したあとの形）。
  assert.doesNotMatch(body, /where s\.request_id = v_request_id and s\.party/);
  assert.match(body, /return jsonb_build_object\('available', false/);
});

test("候補日時への回答: 選んだslotがこのスレッドに実際に提示された候補（presentations）であることをサーバー側で検証する", () => {
  const body = draft.slice(draft.indexOf("function public.inbox_respond_visit_slots"), draft.indexOf("$$;\ncomment on function public.inbox_respond_visit_slots"));
  assert.match(body, /join public\.admin_visit_slot_presentations pr on pr\.slot_id = s\.id\s*\n\s*where s\.id = p_chosen_slot_id and pr\.thread_id = p_thread_id/);
  assert.match(body, /if not found then raise exception 'chosen slot was not presented in this thread'/);
  // request_idはクライアント入力を信用せず、常にスレッド(admin_threads.visit_request_id)から導出する。
  assert.doesNotMatch(body, /p_request_id/);
});

test("候補日時の提示スナップショット: 運営が選んだ候補（selections）だけをコピーし、消費（削除）する。admin_visit_slots全件は参照しない", () => {
  assert.match(draft, /create table public\.admin_visit_slot_presentations/);
  assert.match(draft, /unique \(thread_id, slot_id\)/);
  assert.match(draft, /create table public\.admin_visit_slot_selections/);
  assert.match(draft, /unique \(visit_request_id, party, created_by, slot_id\)/);
  const trgFn = draft.slice(draft.indexOf("function public._admin_threads_link_visit_request_from_audit"), draft.indexOf("$$;\ncomment on function public._admin_threads_link_visit_request_from_audit"));
  assert.match(trgFn, /returning audience into v_audience/);
  assert.match(trgFn, /v_uid uuid := auth\.uid\(\);/);
  // admin_visit_slots全件ではなく、admin_visit_slot_selectionsを消費（delete...returning）してコピーする。
  // created_by = v_uid（このスレッドを作った本人）に限定しているため、他の担当者の未送信の選択を誤って消費しない。
  assert.match(trgFn, /delete from public\.admin_visit_slot_selections\s*\n\s*where visit_request_id = v_vrid and party = v_other_party and created_by = v_uid\s*\n\s*returning slot_id/);
  assert.match(trgFn, /insert into public\.admin_visit_slot_presentations \(thread_id, slot_id\)\s*\n\s*select new\.target_id, c\.slot_id from consumed c/);
  assert.doesNotMatch(trgFn, /from public\.admin_visit_slots s\s*\n\s*where s\.request_id = v_vrid and s\.party = v_other_party/);
  // visit_request_idの更新が0行（既に設定済み）だった場合は選択の消費もしない。
  assert.match(trgFn, /if v_audience is not null then/);
});

test("候補選択RPC: admin_set_visit_slot_selectionは各slot_idがそのrequest_id・partyのadmin_visit_slotsに属することを検証し、呼び出した本人(created_by)の選択だけを入れ替える", () => {
  const fn = draft.slice(draft.indexOf("function public.admin_set_visit_slot_selection"), draft.indexOf("$$;\ncomment on function public.admin_set_visit_slot_selection"));
  assert.match(fn, /v_uid uuid := auth\.uid\(\);/);
  assert.match(fn, /if v_uid is null then raise exception 'login required'; end if;/);
  assert.match(fn, /if not public\.is_admin_operator\(\) then raise exception 'admin access required'; end if;/);
  assert.match(fn, /where not exists \(select 1 from public\.admin_visit_slots s where s\.id = sid and s\.request_id = p_visit_request_id and s\.party = p_party\)/);
  assert.match(fn, /raise exception 'slot does not belong to this request\/party'/);
  // DELETE・INSERTのいずれもcreated_by = v_uidで限定（他の担当者の選択には触れない）。
  assert.match(fn, /delete from public\.admin_visit_slot_selections where visit_request_id = p_visit_request_id and party = p_party and created_by = v_uid;/);
  assert.match(fn, /select distinct p_visit_request_id, p_party, v_uid, sid from unnest\(p_slot_ids\) sid/);
});

test("候補選択RPC: admin_list_visit_slots_for_partyは運営のみ呼べる読み取り専用RPC", () => {
  const fn = draft.slice(draft.indexOf("function public.admin_list_visit_slots_for_party"), draft.indexOf("$$;\ncomment on function public.admin_list_visit_slots_for_party"));
  assert.match(fn, /if not public\.is_admin_operator\(\) then raise exception 'admin access required'; end if;/);
  assert.match(fn, /where s\.request_id = p_visit_request_id and s\.party = p_party/);
});

test("過去スレッドへのbackfillは、visit_request_idの紐づけだけを行い、候補日時のpresentationsは一括登録しない", () => {
  const backfillBlock = draft.slice(draft.indexOf("do $$\ndeclare\n  v_ambiguous"), draft.indexOf("end $$;\n\ncreate or replace function public._admin_threads_link_visit_request_from_audit"));
  assert.match(backfillBlock, /update public\.admin_threads t\s*\n\s*set visit_request_id = r\.vrid/);
  // admin_visit_slots全件をpresentationsへ一括insertする処理が無いこと（撤回済み）。
  assert.doesNotMatch(backfillBlock, /insert into public\.admin_visit_slot_presentations/);
  assert.doesNotMatch(backfillBlock, /join public\.admin_visit_slots s on s\.request_id = t\.visit_request_id/);
});

test("過去スレッド（presentationsが空）では候補日時の選択欄を出さない: inbox_get_visit_slotsがslots:[]を返し、VisitSlotPickerが非表示になる", () => {
  const body = draft.slice(draft.indexOf("function public.inbox_get_visit_slots"), draft.indexOf("$$;\ncomment on function public.inbox_get_visit_slots"));
  // visit_request_idがあってもpresentationsが無ければslots:[]（admin_visit_slots全件には一切フォールバックしない）。
  assert.doesNotMatch(body, /from public\.admin_visit_slots s\s*\n\s*where s\.request_id/);
  const picker = src("components/messages/visit-slot-picker.tsx");
  assert.match(picker, /if \(!data\.available \|\| data\.slots\.length === 0\) return null;/);
});

test("本番確認用の読み取り専用SQLは notification_email_outbox を参照する（存在しない public.email_outbox を直接クエリしない）", () => {
  const verif = sql("0138_production_verification_readonly.sql");
  assert.doesNotMatch(verif, /table_name = 'email_outbox'/);
  assert.doesNotMatch(verif, /'public\.email_outbox'::regclass/);
  assert.match(verif, /table_name = 'notification_email_outbox'/);
  assert.match(verif, /'public\.notification_email_outbox'::regclass/);
});

test("返信通知: 独自のtrigger・ヘルパーは追加しない（本番の既存trg_admin_messages_notify/_notify_on_admin_messageだけを使う）", () => {
  assert.doesNotMatch(draft, /create trigger trg_notify_admin_on_visit_request_reply/);
  assert.doesNotMatch(draft, /function public\.create_visit_request_reply_notification/);
  assert.doesNotMatch(draft, /function public\._notify_admin_on_visit_request_reply/);
  assert.doesNotMatch(draft, /alter table public\.notifications add constraint notifications_type_check/);
  assert.doesNotMatch(draft, /visit_request_reply_received/);
});

test("返信通知: 既存の_notify_on_admin_message()のfrom_recipient分岐だけを書き換える。担当者が有効ならそれを優先し、無効/未割当なら既存のフォールバック順に戻る", () => {
  const fn = draft.slice(draft.indexOf("create or replace function public._notify_on_admin_message"), draft.indexOf("$$;\ncomment on function public._notify_on_admin_message"));
  // kind='to_recipient'分岐は本番の現行本文と一字一句同じ（変更していないことの固定）。
  assert.match(fn, /values \(v_u, 'message_received', '運営から連絡が届いています', '内容はログイン後の画面でご確認ください。', 'admin_message', new\.id, '\/messages\/' \|\| t\.id::text\)/);
  // from_recipient分岐: 担当者優先→既存フォールバック順の順序。
  assert.match(fn, /if t\.visit_request_id is not null then\s*\n\s*select assigned_admin_id into v_u from public\.admin_visit_requests where id = t\.visit_request_id;\s*\n\s*if not public\._email_admin_valid\(v_u\) then v_u := null; end if;\s*\n\s*end if;/);
  assert.match(fn, /if v_u is null then[\s\S]*select m\.author_user_id into v_u from public\.admin_messages m where m\.thread_id = t\.id and m\.kind = 'to_recipient' order by m\.created_at desc, m\.id limit 1;/);
  assert.match(fn, /if not public\._email_admin_valid\(v_u\) then v_u := t\.created_by; end if;/);
  // リンク先: visit_request_idがあれば受付詳細、無ければ従来のまま。
  assert.match(fn, /coalesce\('\/admin\/visit-requests\/' \|\| t\.visit_request_id::text, '\/admin\/messages\/' \|\| t\.id::text\)/);
  // related_entity_id・type・重複防止は変更していない。
  assert.match(fn, /'message_received', '利用者から返信が届いています', '内容は管理画面でご確認ください。', 'admin_message', new\.id,/);
  assert.match(fn, /on conflict \(user_id, type, related_entity_id\) do nothing;/);
});

test("返信通知のメール送信権限: 既存の_email_recipient_entitled()のfrom_recipient分岐を拡張。platform_admins本人は従来どおり、加えて受付案件に紐づく場合はn.user_id本人が有効なら対象", () => {
  const fn = draft.slice(draft.indexOf("create or replace function public._email_recipient_entitled"), draft.indexOf("$$;\ncomment on function public._email_recipient_entitled"));
  // platform_admins本人は従来どおり常にentitled（条件を削除していない）。
  assert.match(fn, /if exists \(select 1 from public\.platform_admins a where a\.user_id = v_u\) then return true; end if;/);
  // 加えて、visit_request_idに紐づく場合はn.user_id(=v_u、固定の1名)が有効なら対象。
  assert.match(fn, /select visit_request_id into v_vrid from public\.admin_threads where id = v_thread;\s*\n\s*return v_vrid is not null and public\._email_admin_valid\(v_u\);/);
  // 他の分岐（scout_received等）は1行も変更していない（既存の判定文字列がそのまま残っている）。
  assert.match(fn, /exists \(select 1 from public\.scouts s where s\.id = n\.related_entity_id and s\.stylist_user_id = v_u\)/);
  assert.match(fn, /return exists \(select 1 from public\.platform_admins a where a\.user_id = v_u\) or exists \(select 1 from public\.admin_staff st where st\.user_id = v_u and st\.status = 'active'\);/);
});

test("ロールバック: notifications_type_checkには触れず、構造化された回答・提示履歴（responses/presentations）は削除しない。_notify_on_admin_message・_email_recipient_entitledは適用前の本文に完全復元する", () => {
  assert.doesNotMatch(rollback, /alter table public\.notifications/);
  assert.doesNotMatch(rollback, /drop constraint/);
  assert.doesNotMatch(rollback, /drop table.*admin_visit_slot_responses/);
  assert.doesNotMatch(rollback, /drop table.*admin_visit_slot_presentations/);
  // 独自trigger・ヘルパーを作っていないため、ロールバックでもそれらをDROPしない
  // （存在しないものをdropするとDROPの対象自体が曖昧になるため）。既存triggerは触れない。
  assert.doesNotMatch(rollback, /drop trigger if exists trg_notify_admin_on_visit_request_reply/);
  assert.doesNotMatch(rollback, /drop function if exists public\.create_visit_request_reply_notification/);
  // RPCは削除してアクセス経路を断つ（候補選択の2RPC・テーブルも含む。選択はステージングなので履歴ではない）。
  assert.match(rollback, /drop function if exists public\.inbox_get_visit_slots\(uuid\);/);
  assert.match(rollback, /drop function if exists public\.inbox_respond_visit_slots\(uuid, uuid, text, uuid\);/);
  assert.match(rollback, /drop function if exists public\.admin_get_visit_slot_responses\(uuid\);/);
  assert.match(rollback, /drop function if exists public\.admin_set_visit_slot_selection\(uuid, text, uuid\[\]\);/);
  assert.match(rollback, /drop function if exists public\.admin_list_visit_slots_for_party\(uuid, text\);/);
  assert.match(rollback, /drop table if exists public\.admin_visit_slot_selections;/);
  // _notify_on_admin_messageを適用前の本文（assigned_admin_idへの言及が無い）へ復元する。
  const restoredNotify = rollback.slice(rollback.indexOf("create or replace function public._notify_on_admin_message"), rollback.indexOf("$$;\ncomment on function public._notify_on_admin_message"));
  assert.doesNotMatch(restoredNotify, /assigned_admin_id/);
  assert.match(restoredNotify, /values \(v_u, 'message_received', '利用者から返信が届いています', '内容は管理画面でご確認ください。', 'admin_message', new\.id, '\/admin\/messages\/' \|\| t\.id::text\)/);
  // _email_recipient_entitledを適用前の本文（visit_request_id・v_vridへの言及が無い）へ復元する。
  const restoredEntitled = rollback.slice(rollback.indexOf("create or replace function public._email_recipient_entitled"), rollback.indexOf("$$;\ncomment on function public._email_recipient_entitled"));
  assert.doesNotMatch(restoredEntitled, /visit_request_id|v_vrid/);
  assert.match(restoredEntitled, /if v_kind = 'from_recipient' then return exists \(select 1 from public\.platform_admins a where a\.user_id = v_u\); end if;/);
});

test("TS側: エラーメッセージの対応がSQLの例外文言と一致している（chosen slot was not presented in this thread）", () => {
  const shared = src("lib/messages/shared.ts");
  assert.match(shared, /chosen slot was not presented in this thread/);
});

test("TS側: inboxRespondVisitSlotsActionはp_rid方式で冪等、threadIdのみからvisit_request_idを解決する設計", () => {
  const actions = src("lib/messages/actions.ts");
  assert.match(actions, /export async function inboxRespondVisitSlotsAction/);
  assert.match(actions, /p_rid: rid, p_thread_id: threadId, p_response: response, p_chosen_slot_id/);
  const picker = src("components/messages/visit-slot-picker.tsx");
  assert.match(picker, /const \[rid, setRid\] = useState\(\(\) => crypto\.randomUUID\(\)\)/);
  assert.match(picker, /setRid\(crypto\.randomUUID\(\)\)/);  // 成功後にだけ新しいridへ切り替える
});

test("TS側: 受付詳細画面が候補日時への回答（本文とは別）を表示する", () => {
  const page = src("app/admin/visit-requests/[id]/page.tsx");
  assert.match(page, /adminGetVisitSlotResponses/);
  assert.match(page, /候補日時への回答（本文とは別に記録）/);
});

test("TS側: 候補選択アクションは0138未適用のDBでも落ちない（isMissingFunctionErrorで空配列に縮退）", () => {
  const actions = src("lib/admin/visit-requests-actions.ts");
  assert.match(actions, /export async function listVisitSlotsForParty/);
  assert.match(actions, /export async function setVisitSlotSelection/);
  assert.match(actions, /if \(isMissingFunctionError\(error\)\) return \{ success: true, slots: \[\] \};/);
});

test("TS側: ①サロンへ連絡する前に候補選択をセットしてから送信する（送信前に選ぶ順序）", () => {
  const panel = src("components/admin/visit-coordination-panel.tsx");
  assert.match(panel, /const sel = await setVisitSlotSelection\(\{ visitRequestId: d\.id, party: "stylist", slotIds: \[\.\.\.fSelectedSlots\] \}\);/);
  assert.match(panel, /const r = await forwardVisitToSalon\(\{ requestId: fRid, visitRequestId: d\.id, subject: fSubject, body: fBody \}\);/);
  // 選択の保存がforwardVisitToSalonより先。
  assert.ok(panel.indexOf("setVisitSlotSelection({ visitRequestId: d.id, party: \"stylist\"") < panel.indexOf("forwardVisitToSalon({ requestId: fRid"));
});

test("検証手順: 同時操作・メールの3段階報告・A/B/C検証が手順書に含まれている", () => {
  const drill = sql("0138_rollback_drill_with_data.sql");
  assert.match(drill, /2人の運営担当者による同時操作/);
  assert.match(drill, /created_by単位で分離/);
  assert.match(drill, /送信待ちに登録/);
  assert.match(drill, /配信可否の判定を通過/);
  assert.match(drill, /実際に到着/);
  const postapply = sql("0138_postapply_check.sql");
  assert.match(postapply, /2人の運営担当者による同時操作の確認/);
  assert.match(postapply, /段階2「配信可否の判定を通過」/);
  assert.match(postapply, /段階3「実際に到着」/);
});

test("TS側: 『この受付の連絡を作る』は宛先(tAud)の反対側の候補を提示し、宛先切替で選択をリセットする", () => {
  const panel = src("components/admin/visit-request-panel.tsx");
  assert.match(panel, /const tOppositeParty = tAud === "stylist" \? "salon" : "stylist";/);
  assert.match(panel, /const tOppositeSlots = tAud === "stylist" \? salonSlotOptions : stylistSlotOptions;/);
  assert.match(panel, /setTAud\(e\.target\.value as "stylist" \| "salon"\); setTSelectedSlots\(new Set\(\)\);/);
  assert.match(panel, /const sel = await setVisitSlotSelection\(\{ visitRequestId: d\.id, party: tOppositeParty, slotIds: \[\.\.\.tSelectedSlots\] \}\);/);
  assert.ok(panel.indexOf("setVisitSlotSelection({ visitRequestId: d.id, party: tOppositeParty") < panel.indexOf("createVisitThread({ requestId: tRid"));
});
