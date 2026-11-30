import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { legalEditorEnabled } from "../lib/billing/hire-flags";
import { bodyFromCode, diffBodies, draftToSnapshot, isValidVersion, listToText, mapLegalError, normalizeBody, parseDraftRow, suggestNextVersion, textToList, validateDraft } from "../lib/legal/draft";
import { LEGAL_DOCUMENTS } from "../lib/legal/documents";
import { OVERVIEW_MAX_STORES } from "../lib/salon/overview";
import { parseStoreQuery, storeHref, totalPages, STORE_PAGE_SIZE } from "../lib/stores/page";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const body = bodyFromCode(LEGAL_DOCUMENTS.terms);
const op = { name: "株式会社テスト", address: "東京都", contactEmail: "a@example.com", effectiveDate: null };

test("本文編集フラグは '1' だけが有効（既定オフ）", () => {
  assert.equal(legalEditorEnabled({}), false); assert.equal(legalEditorEnabled({ LEGAL_EDITOR_ENABLED: "true" }), false); assert.equal(legalEditorEnabled({ LEGAL_EDITOR_ENABLED: "1" }), true);
});
test("段落・箇条書きの変換と往復", () => {
  assert.deepEqual(textToList("a\n\n\nb\r\n\r\nc", "paragraphs"), ["a", "b", "c"]);
  assert.deepEqual(textToList(" x \n\n y", "items"), ["x", "y"]);
  const l = ["一", "二"]; assert.deepEqual(textToList(listToText(l, "paragraphs"), "paragraphs"), l);
});
test("既存の本文は検証を通り、空・長すぎ・本文なしは拒否", () => {
  assert.equal(validateDraft(normalizeBody(body)), null);
  assert.ok(validateDraft({ ...body, title: " " })); assert.ok(validateDraft({ ...body, lead: "" })); assert.ok(validateDraft({ ...body, sections: [] }));
  assert.ok(validateDraft({ ...body, sections: [{ heading: "h", paragraphs: [], items: [] }] }));
  assert.ok(validateDraft({ ...body, title: "あ".repeat(101) }));
});
test("版番号の提案と検証", () => {
  assert.equal(suggestNextVersion([]), "1.0"); assert.equal(suggestNextVersion(["1.0"]), "1.1"); assert.equal(suggestNextVersion(["1.0", "1.9"]), "1.10"); assert.equal(suggestNextVersion(["2026-a"]), "1.0");
  assert.ok(isValidVersion("1.1")); assert.ok(!isValidVersion("")); assert.ok(!isValidVersion("1 1")); assert.ok(!isValidVersion("a".repeat(41)));
});
test("差分の要約", () => {
  assert.equal(diffBodies(body, body).identical, true);
  const n = { ...body, sections: [...body.sections.slice(1), { heading: "新", paragraphs: ["x"], items: [] }] };
  const d = diffBodies(body, n); assert.deepEqual(d.added, ["新"]); assert.deepEqual(d.removed, [body.sections[0].heading]); assert.equal(d.identical, false);
});
test("公開用の完成本文：運営者情報がなければ作らない", () => {
  assert.equal(draftToSnapshot("terms", "1.1", body, { ...op, name: null }, "2026-12-01"), null);
  const s = draftToSnapshot("terms", " 1.1 ", body, op, "2026-12-01"); assert.equal(s?.version, "1.1"); assert.equal(s?.operator.contact, "a@example.com");
});
test("下書きの応答の検証とエラー文言", () => {
  assert.deepEqual(parseDraftRow({ exists: false }), { exists: false });
  assert.equal(parseDraftRow({ exists: true, title: "t", lead: "l", sections: [{ heading: "h", paragraphs: ["p"], items: [] }], revision: 2, base_version: null, updated_at: "x", updated_by_email: null })?.exists, true);
  assert.equal(parseDraftRow({ exists: true, title: 1 }), null);
  assert.match(mapLegalError("x", "legal_draft_stale"), /更新されています/); assert.match(mapLegalError("responsible only"), /責任者のみ/);
  assert.doesNotMatch(mapLegalError("internal pg detail secret"), /secret/);
});
test("サーバー処理：フラグ・責任者確認・保存済み下書きからのハッシュ照合・表への直接書き込みなし", () => {
  const a = src("lib/legal/editor-actions.ts");
  for (const fn of ["saveLegalDraftAction", "discardLegalDraftAction", "previewLegalDraftPublishAction", "publishLegalDraftAction"]) assert.match(a, new RegExp(`export async function ${fn}`));
  assert.equal((a.match(/legalEditorEnabled\(\)/g) ?? []).length, 4); assert.equal((a.match(/isPlatformAdmin\(supabase\)/g) ?? []).length, 4);
  assert.match(a, /b\.hash !== input\.confirmedHash/); assert.doesNotMatch(a, /\.from\(["']legal_/);
  assert.match(a, /admin_publish_legal_document/);
});
test("既存の公開ボタンの経路は変更していない・SQLはリポジトリに入れない", () => {
  assert.match(src("lib/legal/actions.ts"), /publishLegalDocumentAction/);
  const names = readdirSync(new URL("../supabase/migrations", import.meta.url)); assert.ok(!names.some((n) => /^012[6-9]/.test(n)));
});
test("サロン概要は5店舗まで・20件ページ・検索条件の解釈", () => {
  assert.equal(OVERVIEW_MAX_STORES, 5); assert.equal(STORE_PAGE_SIZE, 20);
  const m = src("app/salon/mypage/page.tsx"); assert.match(m, /range\(0, OVERVIEW_MAX_STORES - 1\)/); assert.match(m, /すべての店舗を見る/); assert.match(m, /登録店舗数：/);
  assert.equal(totalPages(0), 1); assert.equal(totalPages(20), 1); assert.equal(totalPages(21), 2); assert.equal(totalPages(200), 10);
  const q = parseStoreQuery({ q: " 渋谷 ", region: "東京", status: "bogus", page: "0" }); assert.equal(q.q, "渋谷"); assert.equal(q.listing, "all"); assert.equal(q.page, 1);
  assert.equal(storeHref({ q: "a", region: "", listing: "listed", page: 1 }, 3), "/salon/company?q=a&status=listed&page=3");
  assert.equal(parseStoreQuery({ page: "3", status: "stopped" }).listing, "stopped");
});

import { bodyToFullText, parseFullText } from "../lib/legal/bulk";
const TERMS = `利用規約

本規約は、Beauty Reach（以下「本サービス」）の利用条件を定めるものです。
利用者は本規約に同意の上、本サービスを利用するものとします。

第1条（目的）
本規約は、本サービスの提供条件および運営者と利用者との間の権利義務関係を定めることを目的とします。

第2条（定義）
本規約において使用する用語の定義は、次のとおりとします。
・「利用者」とは、本サービスを利用する全ての方をいいます。
・「サロン」とは、本サービスに登録する美容室をいいます。

第3条 禁止事項
1. 利用者は、次の行為をしてはなりません。
(1) 法令に違反する行為
(2) 他の利用者に不利益を与える行為
2. 運営者は、禁止事項に該当すると判断した場合、利用を停止できます。

第4条 本サービスは、予告なく内容を変更することがあります。
`;
test("全文一括入力: 題名・前文・条の見出し・本文に自動分割", () => {
  const r = parseFullText(TERMS);
  assert.equal(r.title, "利用規約"); assert.match(r.lead ?? "", /^本規約は、Beauty Reach/); assert.match(r.lead ?? "", /同意の上/);
  assert.deepEqual(r.sections.map((s) => s.heading), ["第1条（目的）", "第2条（定義）", "第3条 禁止事項", "第4条"]);
  assert.equal(r.sections[0].paragraphs.length, 1); assert.equal(r.sections[0].items.length, 0);
  assert.equal(r.sections[1].items.length, 2); assert.match(r.sections[1].items[0], /^「利用者」とは/); assert.doesNotMatch(r.sections[1].items[0], /^・/);
  assert.deepEqual(r.sections[2].paragraphs, ["1. 利用者は、次の行為をしてはなりません。", "2. 運営者は、禁止事項に該当すると判断した場合、利用を停止できます。"]);
  assert.deepEqual(r.sections[2].items, ["(1) 法令に違反する行為", "(2) 他の利用者に不利益を与える行為"]);
  assert.equal(r.sections[3].heading, "第4条"); assert.match(r.sections[3].paragraphs[0], /^本サービスは、予告なく/);
  assert.equal(validateDraft(normalizeBody({ title: r.title!, lead: r.lead!, sections: r.sections })), null);
});
test("全文一括入力: 全角数字・折り返し行・CRLF・条の枝番・他形式の見出し", () => {
  const a = parseFullText("第１条（目的）\r\nこの規約は、本サービスの\r\n利用条件を定めます。\r\n\r\n第２条の２（追加）\r\n追加の定め。");
  assert.deepEqual(a.sections.map((s) => s.heading), ["第１条（目的）", "第２条の２（追加）"]); assert.equal(a.sections[0].paragraphs[0], "この規約は、本サービスの利用条件を定めます。");
  const b = parseFullText("プライバシーポリシー\n\n当社は個人情報を適切に取り扱います。\n\n1. 取得する情報\n氏名・連絡先を取得します。\n\n2. 利用目的\nサービスの提供のために利用します。");
  assert.equal(b.title, "プライバシーポリシー"); assert.deepEqual(b.sections.map((s) => s.heading), ["1. 取得する情報", "2. 利用目的"]);
  const c = parseFullText("# 概要\nこれは概要です。\n\n# 連絡先\nお問い合わせください。");
  assert.deepEqual(c.sections.map((s) => s.heading), ["概要", "連絡先"]);
});
test("全文一括入力: 見出しがない・空・警告", () => {
  assert.equal(parseFullText("   ").sections.length, 0);
  const r = parseFullText("ただの文章です。\n\n二つ目の段落。"); assert.equal(r.sections.length, 1); assert.ok(r.warnings.some((w) => /見出しが見つかりませんでした/.test(w)));
  const e = parseFullText("第1条（目的）\n\n第2条（定義）\n本文。"); assert.ok(e.warnings.some((w) => /本文が空の見出し/.test(w)));
});
test("全文一括入力: 現在の内容を全文にして貼り直すと同じ内容に戻る", () => {
  const r = parseFullText(TERMS); const body = { title: r.title!, lead: r.lead!, sections: r.sections };
  const again = parseFullText(bodyToFullText(body));
  assert.equal(again.title, body.title); assert.equal(again.lead, body.lead); assert.deepEqual(again.sections, body.sections);
});
test("全文一括入力: 長い貼り付けでも分割できる（100条）", () => {
  const big = Array.from({ length: 100 }, (_, i) => `第${i + 1}条（見出し${i + 1}）\n本文${i + 1}。`).join("\n\n");
  const r = parseFullText(`題名\n\n前文です。\n\n${big}`); assert.equal(r.sections.length, 100);
});
test("編集画面: 全文一括入力のタブを追加し、個別編集・プレビュー・保存・公開はそのまま", () => {
  const ui = src("components/admin/legal-editor.tsx");
  assert.match(ui, /全文一括入力/); assert.match(ui, /parseFullText/); assert.match(ui, /この分割で反映する/); assert.match(ui, /現在の内容を全文として書き出す/);
  for (const k of ["下書きを保存", "プレビュー", "＋ 項目を追加", "公開内容を確認する", "この項目を削除"]) assert.match(ui, new RegExp(k));
  assert.doesNotMatch(src("lib/legal/bulk.ts"), /supabase|rpc\(|fetch\(/);   // 分割は画面内だけ（保存はこれまでの下書き保存）
});
