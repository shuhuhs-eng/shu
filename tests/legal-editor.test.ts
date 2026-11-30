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
