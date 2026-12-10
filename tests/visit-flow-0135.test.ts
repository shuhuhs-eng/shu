// 0135: 運営を介した見学・体験入店・面接の調整（画面・サーバー処理・表示規則）。DBの動作は検証SQL（verify_0135）で確認する。
/* eslint-disable @typescript-eslint/no-explicit-any */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";

type Call = { name: string; args: Record<string, any> };
const env: { calls: Call[]; err: { message: string } | null; data: unknown } = { calls: [], err: null, data: null };
const fake = { rpc: async (name: string, args: Record<string, unknown>) => { env.calls.push({ name, args }); return { data: env.data, error: env.err }; } };
const orig = (Module as unknown as { _load: (...a: unknown[]) => unknown })._load;
(Module as unknown as { _load: unknown })._load = function (request: string, ...rest: unknown[]) {
  if (request === "server-only") return {};
  if (request === "next/cache") return { revalidatePath: () => {} };
  if (request === "@/lib/supabase/server") return { createClient: async () => fake };
  return orig.call(this, request, ...rest);
};
after(() => { (Module as unknown as { _load: unknown })._load = orig; });
/* eslint-disable @typescript-eslint/no-require-imports */
const A = require("../lib/admin/visit-requests-actions");
const OA = require("../lib/offer-messages/actions");
const S = require("../lib/admin/visit-requests-shared");
const K = require("../lib/interests/kinds");
const O = require("../lib/scouts/options");
/* eslint-enable @typescript-eslint/no-require-imports */
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const reset = () => { env.calls = []; env.err = null; env.data = null; };
const U = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

test("希望は3種類に統一: サロン見学・体験入店・面接（美容師の表示文言）", () => {
  assert.deepEqual([...K.INTEREST_KINDS], ["visit", "trial", "interview"]);
  assert.equal(K.INTEREST_KIND_LABELS.visit, "サロン見学をしたい");
  assert.equal(K.INTEREST_KIND_LABELS.trial, "体験勤務をしてみたい");
  assert.equal(K.INTEREST_KIND_LABELS.interview, "面接をしたい");
  assert.deepEqual(O.SCOUT_RESPONSE_OPTIONS.map((o: { label: string }) => o.label).slice(0, 3), ["サロン見学をしたい", "体験勤務をしてみたい", "面接をしたい"]);
  assert.deepEqual([...S.VISIT_KINDS], ["visit", "trial", "interview"]);
  assert.equal(S.KIND_LABELS.interview, "面接");
  assert.ok(O.isVisitOrTrialRequest("interview_requested") && O.isPositiveScoutResponse("interview_requested"));
});

test("料金: 面接のみでは発生しない（見学・体験入店だけが請求の対象）", () => {
  assert.equal(S.kindHasFee("visit"), true); assert.equal(S.kindHasFee("trial"), true);
  assert.equal(S.kindHasFee("interview"), false); assert.equal(S.kindHasFee(null), false);
  const d = src("app/admin/visit-requests/[id]/page.tsx");
  assert.match(d, /kindHasFee\(d\.kind\) && visitFeeEnabled\(\)/);        // 面接は料金の取得もしない
  assert.match(src("components/admin/visit-coordination-panel.tsx"), /面接のみでは料金は発生しません/);
});

test("運営TOP: 5つの件数（新規希望・未回答・日程調整中・実施確認待ち・請求待ち）。取得失敗は0にしない", () => {
  const ok = S.buildVisitDashboardCards({ new_requests: 3, unanswered: 2, scheduling: 1, awaiting_confirmation: 4, billing_waiting: 5 });
  assert.deepEqual(ok.map((c: { value: number }) => c.value), [3, 2, 1, 4, 5]);
  assert.equal(ok.length, 5);
  assert.ok(ok[0].alert);
  const ng = S.buildVisitDashboardCards(null);
  assert.ok(ng.every((c: { value: number | null }) => c.value === null));
  assert.equal(S.isVisitDashboardCounts({ new_requests: 0, unanswered: 0, scheduling: 0, awaiting_confirmation: 0, billing_waiting: 0 }), true);
  assert.equal(S.isVisitDashboardCounts({ new_requests: -1 }), false); assert.equal(S.isVisitDashboardCounts(null), false);
  const page = src("app/admin/page.tsx");
  assert.match(page, /loadVisitDashboardCounts\(supabase\)/); assert.match(page, /buildVisitDashboardCards\(visitCounts\)/);
  assert.match(src("lib/admin/visit-requests.ts"), /admin_visit_dashboard_counts/);
});

test("運営の操作: サロンへの連絡・回答の記録・日程候補（日本時間→+09:00）・時刻・双方への連絡が、それぞれのRPCを呼ぶ", async () => {
  reset(); env.data = U(9);
  let r = await A.forwardVisitToSalon({ requestId: U(1), visitRequestId: U(2), subject: "件名", body: "本文" });
  assert.deepEqual(r, { success: true, id: U(9) });
  assert.deepEqual(env.calls[0], { name: "admin_visit_forward_to_salon", args: { p_rid: U(1), p_visit_request_id: U(2), p_subject: "件名", p_body: "本文" } });
  reset(); r = await A.recordSalonResponse({ visitRequestId: U(2), response: "accepted", note: "電話で承諾" });
  assert.equal(r.success, true); assert.equal(env.calls[0].name, "admin_visit_record_salon_response");
  reset(); r = await A.recordVisitSlots({ visitRequestId: U(2), party: "salon", slots: ["2026-12-10T10:00", "2026-12-11T14:30"], note: null });
  assert.equal(r.success, true);
  assert.deepEqual((env.calls[0] as Call).args.p_slots, ["2026-12-10T10:00:00+09:00", "2026-12-11T14:30:00+09:00"]);
  reset(); r = await A.recordVisitSlots({ visitRequestId: U(2), party: "salon", slots: Array(6).fill("2026-12-10T10:00"), note: null });
  assert.equal(r.success, false); assert.equal(env.calls.length, 0);          // 6件はDBへ送らない
  reset(); r = await A.setVisitTime({ visitRequestId: U(2), time: "10:00" });
  assert.equal(r.success, true); assert.equal(env.calls[0].name, "admin_visit_set_time");
  reset(); r = await A.notifyVisitSchedule({ visitRequestId: U(2), ridStylist: U(3), ridSalon: U(4), subject: "s", bodyStylist: "a", bodySalon: "b" });
  assert.equal(r.success, true); assert.equal(env.calls[0].name, "admin_visit_notify_schedule");
  reset(); r = await A.forwardVisitToSalon({ requestId: "x", visitRequestId: U(2), subject: "s", body: "b" });
  assert.equal(r.success, false); assert.equal(env.calls.length, 0);
});

test("運営の操作: DBの拒否は日本語の案内にし、生のエラーは出さない", async () => {
  reset(); env.err = { message: "already forwarded to salon" };
  const r = await A.forwardVisitToSalon({ requestId: U(1), visitRequestId: U(2), subject: "s", body: "b" });
  assert.deepEqual(r, { success: false, error: "すでにサロンへ連絡済みです。" });
  for (const m of ["salon has not been contacted yet", "too many slots", "date and time must be confirmed before notifying", "time can be set while scheduling or scheduled"]) {
    assert.doesNotMatch(S.visitErrorMessage(m), /salon|slots|time|date/i, m);
    assert.notEqual(S.visitErrorMessage(m), S.visitErrorMessage("zzz"), m);
  }
});

test("三者間の調整画面: ①連絡→②回答→③候補→④確定→⑤双方への連絡。美容師とサロンの直接のやり取りは無い", () => {
  const p = src("components/admin/visit-coordination-panel.tsx");
  for (const k of ["サロンへ連絡する", "サロンの回答を記録する", "日程候補を記録する", "確定する時刻", "双方へ連絡する", "forwardVisitToSalon", "recordSalonResponse", "recordVisitSlots", "setVisitTime", "notifyVisitSchedule"]) assert.ok(p.includes(k), k);
  assert.match(p, /送る前にはサロンには見えません/);
  assert.match(src("app/admin/visit-requests/[id]/page.tsx"), /VisitCoordinationPanel/);
  // 運営の画面だけ: 受付の詳細は運営権限が必要
  assert.match(src("app/admin/visit-requests/[id]/page.tsx"), /requireAdminOperator/);
});

test("直接メッセージの停止: 新規の開始・送信は無く、履歴は閲覧専用", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const C = require("../lib/conversations/actions");
  reset();
  const a = await C.startConversationAction("scout", U(1)); const b = await C.sendConversationMessageAction(new FormData());
  assert.equal(a.ok, false); assert.equal(b.ok, false);
  assert.equal(env.calls.length, 0, "DBを呼ばない");
  assert.match(src("components/conversations/conversation-thread.tsx"), /DIRECT_MESSAGING_STOPPED_NOTE/);
});

test("オファーの自由記入文（補足メッセージ・成果条件の文）: 運営の確認（承認・修正・差し戻し）。金額は対象外", async () => {
  reset(); env.data = [{ offer_id: U(1), status: "pending", store_name: "店", stylist_public_name: "美", pending_text: "文", shown_text: null, created_at: "t", reviewed_at: null }];
  const l = await OA.listOfferMessages("pending");
  assert.equal(l.ok, true); assert.deepEqual(env.calls[0], { name: "admin_list_offer_messages", args: { p_status: "pending" } });
  reset(); env.data = null;
  const bad = await OA.listOfferMessages("pending"); assert.equal(bad.ok, false);   // 取得失敗は「0件」にしない
  reset();
  const ap = await OA.reviewOfferMessage({ offerId: U(1), decision: "approve", text: "直した文", note: "調整" });
  assert.equal(ap.success, true);
  assert.deepEqual((env.calls[0] as Call).args, { p_offer_id: U(1), p_decision: "approve", p_text: "直した文", p_note: "調整", p_condition_text: null });
  reset(); await OA.reviewOfferMessage({ offerId: U(1), decision: "approve", text: null, conditionText: "月売上100万円以上", note: null });
  assert.equal((env.calls[0] as Call).args.p_condition_text, "月売上100万円以上", "成果条件の文も直して承認できる");
  reset(); await OA.reviewOfferMessage({ offerId: U(1), decision: "reject", text: "無視される", conditionText: "無視される", note: null });
  assert.equal((env.calls[0] as Call).args.p_text, null, "差し戻しでは文面を送らない");
  assert.equal((env.calls[0] as Call).args.p_condition_text, null);
  reset(); const long = await OA.reviewOfferMessage({ offerId: U(1), decision: "approve", text: "あ".repeat(501), note: null });
  assert.equal(long.success, false); assert.equal(env.calls.length, 0);
  const page = src("app/admin/offer-messages/page.tsx");
  assert.match(page, /requireAdminOperator/); assert.match(page, /金額（保証額・成果加算額・保証期間）はこの確認の対象ではなく/); assert.match(page, /成果条件の文/);
  assert.match(src("lib/admin/staff-menu.ts"), /\/admin\/offer-messages/); assert.match(src("components/admin/admin-nav.tsx"), /\/admin\/offer-messages/);
  assert.match(src("app/salon/stores/[storeId]/offers/page.tsx"), /成果条件の文は運営が確認中/);
  assert.match(src("components/salary-offers/salon-offer-form.tsx"), /成果条件の文は、運営が確認したあとに美容師へ表示/);
});

test("運営への通知: メールの種類が定義され、本文に個人名・店舗名を入れない", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const T = require("../lib/email/templates");
  assert.ok(T.NOTICE_KEYS.includes("ops_visit_request"));
  const m = T.renderMail("ops_visit_request", "https://example.test/admin/visit-requests?status=unclaimed");
  assert.ok(m && m.subject.includes("運営") && m.text.includes("https://example.test/admin/visit-requests"));
  assert.doesNotMatch(m.text, /さん|様|確定しました/);
});

test("マニュアル: 3種類の希望・運営への通知・件数・料金（面接なし）・補足確認を記載", () => {
  const m = src("lib/admin/manual-content.ts");
  for (const k of ["サロン見学をしたい", "体験勤務をしてみたい", "面接をしたい", "まず運営に届き", "新規希望（未受付）", "サロンの回答待ち", "日程調整中", "実施確認待ち", "請求待ち", "面接のみでは料金は発生しません", "オファーの補足確認", "成果条件の文", "運営が確認中です", "/admin/offer-messages"]) assert.ok(m.includes(k), k);
});

// ---- 0136: 希望・オファー送信時の通知（定型文・個人情報なし）----
import { renderMail as renderMail0136, NOTICE_KEYS as KEYS0136 } from "../lib/email/templates";
test("0136: 面接・運営向けオファーの通知メールがあり、相手側は定型文で個人名・金額・自由記入を含まない", () => {
  for (const k of ["interest_interview", "scout_reply_interview", "ops_offer"]) assert.ok((KEYS0136 as readonly string[]).includes(k), k);
  for (const k of ["interest_visit", "interest_trial", "interest_interview", "scout_reply_visit", "scout_reply_trial", "scout_reply_interview"]) {
    const m = renderMail0136(k, "https://example.test/x")!;
    assert.ok(m.text.includes("運営からご連絡いたします。"), k);
    assert.ok(!/円|@|0[0-9]{1,3}-/.test(m.text), k);
  }
  const o = renderMail0136("ops_offer", "https://example.test/admin")!;
  assert.ok(!/円|万/.test(o.text) && o.subject.includes("【運営】"));
});
