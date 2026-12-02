import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONV_BODY_MAX, isUuid, mapConversationError, parseConversationBody, REPORT_REASONS, salonConversationPath, stylistConversationPath,
} from "../lib/conversations/shared";
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("会話の本文: 前後の空白を除き、空・2000字超を拒否（DBと同じ基準）", () => {
  assert.deepEqual(parseConversationBody("  こんにちは  "), { ok: true, value: "こんにちは" });
  assert.equal(parseConversationBody("   ").ok, false);
  assert.equal(parseConversationBody(undefined).ok, false);
  assert.equal(parseConversationBody("あ".repeat(CONV_BODY_MAX)).ok, true);
  assert.equal(parseConversationBody("あ".repeat(CONV_BODY_MAX + 1)).ok, false);
});

test("エラー文言: DBの識別子を利用者向けの日本語に。理由の詳細（ブロック等）は出さない", () => {
  const codes = ["conv_rate_limited", "conv_room_limited", "conv_noreply_limit", "conv_duplicate_body", "conv_bulk_body", "conv_invalid_body", "conv_stopped", "conv_read_only", "conv_unavailable", "conv_org_suspended", "recruiting is paused", "conv_not_startable", "conv_not_found", "conv_report_not_open"];
  const seen = new Set<string>();
  for (const c of codes) { const m = mapConversationError(`ERROR: ${c}`); assert.match(m, /[ぁ-ん]/, c); assert.doesNotMatch(m, /conv_|ERROR|paused/, c); seen.add(m); }
  assert.ok(seen.size >= 10, "原因ごとに案内が分かれている");
  assert.doesNotMatch(mapConversationError("conv_unavailable"), /ブロック/);       // ブロックされたことを相手に明かさない
  assert.match(mapConversationError("conv_noreply_limit"), /1日3件/);
  assert.match(mapConversationError("conv_rate_limited"), /30件/);
  assert.match(mapConversationError("something unexpected: secret detail"), /もう一度/);
  assert.doesNotMatch(mapConversationError("something unexpected: secret detail"), /secret/);
});

test("経路: 通知のlink_pathはDBの正規表現（/で始まる300字以内）に合う", () => {
  const id = "11111111-1111-4111-8111-111111111111", st = "22222222-2222-4222-8222-222222222222";
  for (const p of [stylistConversationPath(id), salonConversationPath(st, id)]) { assert.match(p, /^\/[A-Za-z0-9]/); assert.ok(p.length <= 300); }
  assert.ok(isUuid(id)); assert.equal(isUuid("x"), false);
});

test("通報の理由はDBのCHECKと同じ5種類", () => {
  assert.deepEqual(REPORT_REASONS.map((r) => r.value).sort(), ["fraud", "harassment", "other", "solicitation", "spam"]);
});

test("無料: メッセージの処理はスカウト台帳・残高・請求・採用料のコードを一切呼ばない", () => {
  for (const f of ["lib/conversations/actions.ts", "lib/conversations/load.ts", "lib/conversations/rpc.ts", "lib/conversations/ops.ts", "components/conversations/start-conversation-button.tsx", "components/conversations/conversation-thread.tsx"]) {
    assert.doesNotMatch(src(f), /ledger|send_scout|consume|quota|invoice|hiring_success_fee|stripe|billing/i, f);
  }
});

test("サーバー処理: 権限・制限はDBのRPCに任せ、テーブルへ直接書き込まない", () => {
  const a = src("lib/conversations/actions.ts");
  for (const rpc of ["start_conversation", "send_conversation_message", "mark_conversation_read", "set_conversation_closed", "set_conversation_block", "report_conversation", "ops_resolve_conversation_report"]) assert.match(a, new RegExp(rpc), rpc);
  assert.doesNotMatch(a, /\.from\(\s*["']salon_conversation/);
  assert.match(a, /isAdminOperator/);                       // 運営の対応は運営のみ
  assert.match(src("lib/conversations/rpc.ts"), /import "server-only"/);
});

test("会話画面: 送信IDは成功まで保持・連絡先は確認・入力欄は44px以上で下部固定・自動更新", () => {
  const t = src("components/conversations/conversation-thread.tsx");
  assert.match(t, /setRid\(crypto\.randomUUID\(\)\)/);
  assert.match(t, /contactWarning|res\.sent/);
  assert.match(t, /CONTACT_WARNING_TEXT/);
  assert.match(t, /min-h-\[44px\]/);
  assert.match(t, /sticky bottom-0/);
  assert.match(t, /safe-area-inset-bottom/);
  assert.match(t, /router\.refresh\(\)/);
  assert.match(t, /text-\[16px\]/);                         // iOSのズーム防止
  assert.match(t, /運営により非表示/);
});

test("一覧・会話ページ: ログイン必須・役割確認・URLの店舗と会話の店舗が違えば開かない", () => {
  for (const f of ["app/stylist/conversations/page.tsx", "app/stylist/conversations/[conversationId]/page.tsx", "app/salon/conversations/page.tsx", "app/salon/stores/[storeId]/conversations/page.tsx", "app/salon/stores/[storeId]/conversations/[conversationId]/page.tsx"]) {
    const s = src(f); assert.match(s, /redirect\(.*login/, f); assert.match(s, /hasCompletedRole/, f);
  }
  assert.match(src("app/salon/stores/[storeId]/conversations/[conversationId]/page.tsx"), /header\.store_id !== storeId/);
  assert.match(src("app/stylist/conversations/[conversationId]/page.tsx"), /header\.side !== "stylist"/);
});

test("マイページ: 美容師・サロンの両方に「メッセージ」の入口と未読件数", () => {
  for (const [f, href] of [["app/stylist/mypage/page.tsx", "/stylist/conversations"], ["app/salon/mypage/page.tsx", "/salon/conversations"]]) {
    const s = src(f); assert.match(s, /MessageEntry/); assert.match(s, new RegExp(href)); assert.match(s, /loadUnreadCount\(supabase\)/);
  }
  const e = src("components/conversations/message-entry.tsx");
  assert.match(e, /unread != null && unread > 0/);          // 取得できない・0件のときはバッジを出さない
  assert.match(e, /99\+/);
});

test("開始の入口: スカウトの前向きな返信・興味表示（過去分も）からだけ。自動作成はしない", () => {
  assert.match(src("components/scouts/stylist-scout-card.tsx"), /isPositiveScoutResponse\(x\.response_status\) && x\.store_id/);
  assert.match(src("components/store-activity/store-interest-card.tsx"), /origin="interest"/);
  assert.match(src("app/salon/stores/[storeId]/scouts/page.tsx"), /isPositiveScoutResponse\(scout\.response_status\) && canShowAddHiring/);
  const load = src("lib/conversations/load.ts");
  assert.match(load, /"visit_requested", "trial_requested", "interested", "question"/);
  assert.match(load, /existingStoreIds/);                   // 既に会話がある店舗は候補に出さない
});

test("通知: 新しい種類は会話一覧へ遷移できる（link_pathが無い場合の保険）", () => {
  const b = src("components/notifications/notification-bell.tsx");
  assert.match(b, /case "conversation_message"/);
  assert.match(b, /\/stylist\/conversations/); assert.match(b, /\/salon\/conversations/);
});

test("運営: 通報の一覧に本文を出さず、本文は『会話を読む』を押した時だけ取得（閲覧は監査に記録）", () => {
  const list = src("app/admin/conversation-reports/page.tsx");
  assert.match(list, /requireAdminOperator/); assert.doesNotMatch(list, /opsReadConversation|\.body/);
  const d = src("app/admin/conversation-reports/[reportId]/page.tsx");
  assert.match(d, /requireAdminOperator/);
  assert.match(d, /searchParams\)\.read === "1"/); assert.match(d, /prefetch=\{false\}/);
  assert.match(d, /閲覧を記録/);
  assert.match(src("components/admin/admin-nav.tsx"), /\/admin\/conversation-reports/);
  assert.match(src("lib/admin/staff-menu.ts"), /\/admin\/conversation-reports/);
});

test("運営マニュアル: メッセージの運用（無料・通報・監査・制限）を記載", () => {
  const m = src("lib/admin/manual-content.ts");
  for (const k of ["メッセージ（美容師×サロン）", "無料", "スカウト残高", "1時間30件", "1日3件", "通報のない会話は読めません", "監査に記録", "/admin/conversation-reports"]) assert.ok(m.includes(k), k);
});
