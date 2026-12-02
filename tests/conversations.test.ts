import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
  for (const f of ["lib/conversations/actions.ts", "lib/conversations/load.ts", "lib/conversations/rpc.ts", "lib/conversations/ops.ts", "components/conversations/conversation-thread.tsx"]) {
    assert.doesNotMatch(src(f), /ledger|send_scout|consume|quota|invoice|hiring_success_fee|stripe|billing/i, f);
  }
});

test("サーバー処理（0135）: 開始・送信は停止（DBを呼ばず案内を返す）。既読・終了・ブロック・通報は引き続きDBのRPC", () => {
  const a = src("lib/conversations/actions.ts");
  for (const rpc of ["mark_conversation_read", "set_conversation_closed", "set_conversation_block", "report_conversation", "ops_resolve_conversation_report"]) assert.match(a, new RegExp(rpc), rpc);
  assert.doesNotMatch(a, /"start_conversation"|"send_conversation_message"/);          // 停止した関数を呼ばない
  assert.match(a, /DIRECT_MESSAGING_STOPPED_MESSAGE/);
  assert.doesNotMatch(a, /\.from\(\s*["']salon_conversation/);
  assert.match(a, /isAdminOperator/);                       // 運営の対応は運営のみ
  assert.match(src("lib/conversations/rpc.ts"), /import "server-only"/);
});

test("会話画面（0135）: 閲覧専用。入力欄・送信は無く、停止の案内・既読・自動更新・非表示の表示は残る", () => {
  const t = src("components/conversations/conversation-thread.tsx");
  assert.doesNotMatch(t, /<textarea|<form|sendConversationMessageAction/);
  assert.match(t, /DIRECT_MESSAGING_STOPPED_NOTE/);
  assert.match(t, /markConversationReadAction/);
  assert.match(t, /router\.refresh\(\)/);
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

test("開始の入口（0135）: 開始ボタンはどこにも無い（コンポーネントも削除）。履歴の一覧・閲覧は残る", () => {
  assert.equal(existsSync(new URL("../components/conversations/start-conversation-button.tsx", import.meta.url)), false);
  for (const f of ["components/scouts/stylist-scout-card.tsx", "components/store-activity/store-interest-card.tsx", "app/salon/stores/[storeId]/scouts/page.tsx", "app/stylist/conversations/page.tsx"]) {
    assert.doesNotMatch(src(f), /StartConversationButton|start-conversation/, f);
  }
  assert.match(src("app/stylist/conversations/page.tsx"), /ConversationList/);
  assert.match(src("app/stylist/conversations/page.tsx"), /停止しました/);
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

test("運営マニュアル: 直接メッセージの停止・通報・オファー補足の確認を記載", () => {
  const m = src("lib/admin/manual-content.ts");
  for (const k of ["直接メッセージは停止しました", "削除せず、閲覧のみ", "通報のない会話は読めません", "監査に記録", "/admin/conversation-reports", "オファーの補足メッセージの確認", "/admin/offer-messages"]) assert.ok(m.includes(k), k);
});
