// 実施確認（0137）のアプリ側の試験: 選択肢・文面・画面の表示ルール・安全な呼び出し。DBの動作は verify_0137.py（使い捨てDB）で確認する。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADMIN_STATE_LABELS, MY_STATE_LABELS, REPORT_OPTIONS, RESULT_LABELS, isAdminPartyReports, isMyPartyReports, partyReportErrorMessage } from "../lib/party-reports/shared";
import { renderMail, NOTICE_KEYS } from "../lib/email/templates";

test("回答の選択肢: 案件に応じたボタンで、実施・未実施・延期・辞退を報告できる", () => {
  const v = (m: keyof typeof REPORT_OPTIONS) => REPORT_OPTIONS[m].map((o) => o.value);
  assert.deepEqual(v("implementation"), ["held", "not_held", "postponed", "declined"]);
  assert.deepEqual(v("offer"), ["offered", "declined", "undecided"]);
  assert.deepEqual(v("joined"), ["joined", "not_joined", "postponed", "declined"]);
  for (const m of Object.keys(REPORT_OPTIONS) as (keyof typeof REPORT_OPTIONS)[]) for (const o of REPORT_OPTIONS[m]) assert.ok(RESULT_LABELS[o.value], o.value);
  assert.ok(ADMIN_STATE_LABELS.mismatch.includes("要確認"));
});
test("画面の選択肢は、DBが許可する回答（fixture。0137のSQLの _party_report_valid と同じ内容）と一致する", () => {
  const sql = readFileSync("tests/fixtures/party-report-results.json", "utf8");
  const dbMap = JSON.parse(sql) as Record<string, string[]>;
  for (const [m, vals] of Object.entries(dbMap)) assert.deepEqual(REPORT_OPTIONS[m as keyof typeof REPORT_OPTIONS].map((o) => o.value), vals, m);
});
test("相手の回答の中身・個人名は、自分の確認一覧に出さない（型にも画面にも無い）", () => {
  const src = readFileSync("components/party-reports/my-party-reports.tsx", "utf8");
  assert.ok(!/other_result|salon_result|stylist_result|stylist_name/.test(src));
  assert.ok(!/<textarea|type="text"/.test(src), "回答に自由記入欄は無い");
  assert.ok(MY_STATE_LABELS.checking.includes("運営"));
  assert.ok(isMyPartyReports([{ case_id: "x", milestone: "joined" }]) && !isMyPartyReports([{ foo: 1 }]) && isAdminPartyReports([]) && !isAdminPartyReports({}));
});
test("エラー文言: 内部のメッセージを出さず、要確認・入社確認前の請求は理由を伝える", () => {
  assert.match(partyReportErrorMessage("party reports are not confirmed (operator check required)"), /一致しない/);
  assert.match(partyReportErrorMessage("join confirmation is not completed by the operator"), /入社の確認/);
  assert.match(partyReportErrorMessage("some internal pg error 42P01"), /時間をおいて/);
});
test("確認依頼メール: 定型文で個人名・金額・日時を含まず、運営向けは別の文面", () => {
  for (const k of ["report_request", "ops_report"]) assert.ok((NOTICE_KEYS as readonly string[]).includes(k), k);
  const m = renderMail("report_request", "https://example.test/stylist/mypage")!;
  assert.ok(m.subject.startsWith("【Beauty Reach】") && m.text.includes("マイページ") && !/円|様/.test(m.text));
  assert.ok(renderMail("ops_report", "https://example.test/admin/party-reports")!.subject.includes("【運営】"));
  assert.equal(renderMail("cancel_report_request", "https://example.test/x"), null, "取消の訂正連絡の対象ではない");
});
test("定期処理のルート: 認証が先・サービスクライアントはその後・請求や決済は呼ばない", () => {
  const src = readFileSync("app/api/cron/party-report-dispatch/route.ts", "utf8");
  assert.ok(src.indexOf("verifyCronAuth(") < src.indexOf("createServiceClient()"));
  assert.match(src, /export const GET = run;/); assert.match(src, /export const POST = run;/);
  assert.ok(!/stripe|manual_invoice|charge/i.test(src.replace(/\/\*\*[\s\S]*?\*\//, "")), "請求・決済には触れない");
});
test("運営の操作: 請求の発行・採用料の自動請求の設定を、この機能のサーバー操作から呼ばない", () => {
  const src = readFileSync("lib/party-reports/actions.ts", "utf8");
  assert.ok(!/admin_manual_invoice|auto_charge|billing_settings|hire_fee_begin/.test(src));
  for (const rpc of ["submit_party_report", "get_my_party_reports", "admin_party_report_list", "admin_party_report_resend", "admin_party_report_resolve", "admin_party_report_finalize", "admin_visit_apply_reports"]) assert.ok(src.includes(rpc), rpc);
});
test("画面の配置: マイページ（美容師・サロン）と運営の一覧・受付詳細に確認が出る", () => {
  assert.ok(readFileSync("app/stylist/mypage/page.tsx", "utf8").includes("MyPartyReports") && readFileSync("app/salon/mypage/page.tsx", "utf8").includes("MyPartyReports"));
  assert.ok(readFileSync("components/admin/admin-nav.tsx", "utf8").includes("/admin/party-reports"));
  assert.ok(readFileSync("app/admin/visit-requests/[id]/page.tsx", "utf8").includes("AdminPartyReportActions"));
});
