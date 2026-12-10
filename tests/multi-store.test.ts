import test from "node:test";
import assert from "node:assert/strict";
import { parseStoreCsv, splitCsv, CSV_TEMPLATE, MAX_STORE_ROWS } from "../lib/stores/csv";
import { addStores, previewStores, REGISTER_FORBIDDEN, REGISTER_ROW_INVALID } from "../lib/stores/register";
import { multiStoreRegistrationEnabled } from "../lib/billing/hire-flags";
import { saveStoreProfile, STORE_PROFILE_INCOMPLETE } from "../lib/salon/store-profile-save";

const row = { store_name: "A", prefecture: "東京都", city: "渋谷区", street_address: "", employee_size_code: "" };
const deps = (res: { data?: unknown; error?: { message: string } | null }) => ({ rpc: async () => ({ data: res.data ?? null, error: res.error ?? null }), log: () => {} });

test("複数店舗登録: フラグは '1' だけが有効", () => {
  assert.equal(multiStoreRegistrationEnabled({}), false);
  assert.equal(multiStoreRegistrationEnabled({ MULTI_STORE_REGISTRATION_ENABLED: "true" }), false);
  assert.equal(multiStoreRegistrationEnabled({ MULTI_STORE_REGISTRATION_ENABLED: "1" }), true);
});

test("CSV: ひな形（BOM・日本語見出し・規模の表示名）", () => {
  const r = parseStoreCsv("﻿" + CSV_TEMPLATE);
  assert.equal(r.error, null); assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows.map((row) => row.shampoo_style), ["side", "both"]);
  assert.equal(r.rows[0].store_name, "ミモザ 渋谷店"); assert.equal(r.rows[0].employee_size_code, "6_15");
  assert.equal(parseStoreCsv("店舗名,都道府県,市区町村,規模\nA,東京都,渋谷区,6〜15名").rows[0].employee_size_code, "6_15");
});

test("CSV: 英語見出し・CRLF・引用符内のカンマ/改行/二重引用符", () => {
  const r = parseStoreCsv('store_name,prefecture,city,address\r\n"A, ""本店""",東京都,渋谷区,"1-1\n2F"\r\n');
  assert.equal(r.error, null); assert.equal(r.rows[0].store_name, 'A, "本店"'); assert.equal(r.rows[0].street_address, "1-1\n2F");
});

test("CSV: 必須列なし・空・見出しだけ・列重複・閉じない引用符は拒否", () => {
  assert.match(parseStoreCsv("店舗名,都道府県\nA,東京都").error ?? "", /市区町村/);
  assert.ok(parseStoreCsv("").error);
  assert.match(parseStoreCsv("店舗名,都道府県,市区町村").error ?? "", /店舗の行がありません/);
  assert.match(parseStoreCsv("店舗名,店舗名,都道府県,市区町村\nA,B,東京都,渋谷区").error ?? "", /重複/);
  assert.equal(splitCsv('a,"b'), null);
});

test("CSV: 500行まで（501行は拒否）。10店舗・25店舗は読める", () => {
  const mk = (n: number) => "店舗名,都道府県,市区町村\n" + Array.from({ length: n }, (_, i) => `店${i},東京都,渋谷区`).join("\n");
  assert.equal(parseStoreCsv(mk(MAX_STORE_ROWS)).rows.length, 500);
  assert.match(parseStoreCsv(mk(MAX_STORE_ROWS + 1)).error ?? "", /500/);
  assert.equal(parseStoreCsv(mk(25)).rows.length, 25); assert.equal(parseStoreCsv(mk(10)).rows.length, 10);
});

test("CSV: 空行は無視し、行番号は元ファイルの行", () => {
  assert.deepEqual(parseStoreCsv("店舗名,都道府県,市区町村\n\nA,東京都,渋谷区\nB,東京都,渋谷区").lineNumbers, [3, 4]);
});

test("プレビュー: 件数が合わなければ失敗。行の結果はそのまま返す", async () => {
  assert.equal((await previewStores(deps({ data: [] }), "o", [row])).ok, false);
  const ok = await previewStores(deps({ data: [{ index: 1, ok: false, error: "duplicate_existing", key: "a" }] }), "o", [row]);
  assert.ok(ok.ok && ok.rows[0].error === "duplicate_existing");
});

test("登録: 権限なし・不正行・DB失敗は専用/汎用メッセージ（DBの文言は出さない）", async () => {
  const f = async (m: string) => { const r = await addStores(deps({ error: { message: m } }), "o", "r", [row]); return r.ok ? "" : r.error; };
  assert.equal(await f("insufficient permission (company owner or admin only)"), REGISTER_FORBIDDEN);
  assert.equal(await f("row 2: duplicate_existing"), REGISTER_ROW_INVALID);
  assert.doesNotMatch(await f("boom secret"), /secret/);
});

test("登録: 件数が送った行数と違えば成功と表示しない／再送は repeated", async () => {
  assert.equal((await addStores(deps({ data: { count: 0, store_ids: [] } }), "o", "r", [row])).ok, false);
  const r = await addStores(deps({ data: { count: 1, repeated: true, store_ids: ["x"] } }), "o", "r", [row]);
  assert.ok(r.ok && r.repeated);
});

test("プロフィール保存: 未完成での公開拒否を専用メッセージにする", async () => {
  const v = { salonName: "A", prefecture: "東京都", city: "", streetAddress: "", employeeSizeCode: "", targetSpecialties: [], bio: "", visibility: "PUBLIC", hotpepperUrl: "" } as never;
  const r = await saveStoreProfile(deps({ error: { message: "store profile incomplete: cannot publish" } }), "s", v);
  assert.deepEqual(r, { success: false, error: STORE_PROFILE_INCOMPLETE });
});
