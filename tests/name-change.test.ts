import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { nameChangeControlEnabled, storeListingControlEnabled } from "../lib/billing/hire-flags";
import { isAdminHistory, isAdminRequests, isListingEvents, isSalonRequests, mapNameError, NAME_FAILED, normalizeName, parseRequestForm, validateName, validateReason } from "../lib/names/names";

const U1 = "11111111-1111-4111-8111-111111111111", U2 = "22222222-2222-4222-8222-222222222222";
const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
const base = { target: `store:${U1}`, newName: "ミモザ新宿本店", reason: "改装のため", requestId: U2 };
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("フラグは '1' だけが有効（既定オフ・2つは別）", () => {
  for (const f of [nameChangeControlEnabled, storeListingControlEnabled]) { assert.equal(f({}), false); assert.equal(f({ NAME_CHANGE_CONTROL_ENABLED: "true", STORE_LISTING_CONTROL_ENABLED: "true" }), false); }
  assert.equal(nameChangeControlEnabled({ NAME_CHANGE_CONTROL_ENABLED: "1" }), true); assert.equal(nameChangeControlEnabled({ STORE_LISTING_CONTROL_ENABLED: "1" }), false);
  assert.equal(storeListingControlEnabled({ STORE_LISTING_CONTROL_ENABLED: "1" }), true);
});
test("名称の整形・検証（DBの _name_norm と同じ: 連続空白・全角空白を1つに、前後を削除）", () => {
  assert.equal(normalizeName("  ミモザ　　新宿  本店 "), "ミモザ 新宿 本店");
  assert.deepEqual(validateName(" 新店 "), { ok: true, name: "新店" });
  for (const bad of ["", "   ", "あ".repeat(61), "A\u0007B", "A\nB"]) { const r = validateName(bad); if (bad === "A\nB") assert.equal(r.ok, true); else assert.equal(r.ok, false, JSON.stringify(bad)); }
  assert.ok(validateName("あ".repeat(60)).ok);
  assert.equal(validateReason(" ").ok, false); assert.equal(validateReason("あ".repeat(201)).ok, false); assert.ok(validateReason("あ".repeat(200)).ok);
});
test("申請フォーム: 対象は会社または店舗のID付き。名称・理由・申請IDが必須。不正値は拒否", () => {
  const ok = parseRequestForm(form(base)); assert.ok(ok.ok); if (ok.ok) { assert.equal(ok.value.targetType, "store"); assert.equal(ok.value.storeId, U1); assert.equal(ok.value.organizationId, null); assert.equal(ok.value.requestId, U2); }
  const org = parseRequestForm(form({ ...base, target: `organization:${U1}` })); assert.ok(org.ok); if (org.ok) { assert.equal(org.value.organizationId, U1); assert.equal(org.value.storeId, null); }
  for (const bad of [{ target: "store:xyz" }, { target: "salon:" + U1 }, { target: "" }, { requestId: "x" }, { newName: " " }, { newName: "あ".repeat(61) }, { reason: "" }, { reason: "あ".repeat(201) }]) assert.equal(parseRequestForm(form({ ...base, ...bad })).ok, false, JSON.stringify(bad));
});
test("エラー文言: DBの例外を分かりやすい日本語にし、内部の詳細は出さない", () => {
  assert.match(mapNameError("x", "name_request_forbidden"), /権限/); assert.match(mapNameError("x", "listing_forbidden"), /権限/);
  assert.match(mapNameError("a request is already pending", "name_request_pending"), /申請中/);
  assert.match(mapNameError("x", "name_request_stale"), /開き直して/); assert.match(mapNameError("x", "name_duplicate"), /同じ名称/);
  assert.match(mapNameError("x", "store_profile_incomplete"), /未完成/); assert.match(mapNameError("x", "listing_stale"), /何も変更されていません/);
  assert.match(mapNameError("card registration required", null), /停止はできます/);
  assert.equal(mapNameError("relation \"salon_name_changes\" does not exist secret", null), NAME_FAILED);
  assert.doesNotMatch(mapNameError("password authentication failed for user postgres", null), /postgres/);
});
test("DBの返り値の形式確認（想定外の形は失敗として扱う）", () => {
  assert.ok(isSalonRequests([{ id: "a", target_type: "store", requested_name: "x", status: "pending" }])); assert.equal(isSalonRequests([{ id: "a", target_type: "store", requested_name: "x", status: "weird" }]), false); assert.equal(isSalonRequests(null), false);
  assert.ok(isAdminRequests([{ id: "a", target_type: "organization", organization_id: "o", status: "approved" }])); assert.equal(isAdminRequests({}), false);
  assert.ok(isAdminHistory([{ id: "a", target_type: "store", old_name: "x" }])); assert.ok(isListingEvents([{ store_id: "s", action: "unlist" }])); assert.equal(isListingEvents([{ store_id: "s", action: "delete" }]), false);
});

// ---- 画面・サーバー処理の構造（権限・直接変更の経路が無いこと）----
test("アプリのコードから、会社名・店舗名を直接UPDATEする経路が無い（DBも拒否するが、コードにも置かない）", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? (n === "node_modules" || n === ".next" ? [] : walk(p)) : /\.(ts|tsx)$/.test(n) ? [p] : []; });
  const root = new URL("../", import.meta.url).pathname;
  for (const f of [...walk(join(root, "app")), ...walk(join(root, "lib")), ...walk(join(root, "components"))]) {
    const s = readFileSync(f, "utf8");
    assert.doesNotMatch(s, /from\(["']salon_(stores|organizations)["']\)\s*\.\s*(update|upsert|delete)\(/, `${f}: 名称表への直接書き込み`);
    assert.doesNotMatch(s, /from\(["']salon_store_profiles["']\)\s*\.\s*(update|upsert|delete)\(/, `${f}: プロフィール表への直接書き込み`);
  }
});
test("サロン側の名称変更は申請RPCだけ。承認・直接変更は運営側のサーバー処理だけ", () => {
  const sa = src("lib/names/actions.ts");
  assert.match(sa, /salon_name_change_request/); assert.doesNotMatch(sa, /admin_name_change_decide|admin_rename_direct/);
  const aa = src("lib/admin/name-actions.ts");
  assert.match(aa, /admin_name_change_decide/); assert.match(aa, /admin_rename_direct/);
  assert.match(aa.split("directRenameAction")[1], /isPlatformAdmin/); assert.match(aa.split("directRenameAction")[1], /verifyOwnPassword/);   // 直接変更は責任者＋本人のパスワード
});
test("全サーバー処理が機能フラグを最初に確認する（既定オフ）", () => {
  const sa = src("lib/names/actions.ts"); const aa = src("lib/admin/name-actions.ts");
  for (const fn of ["requestNameChangeAction", "withdrawNameChangeAction"]) assert.match(sa.split(`function ${fn}`)[1].slice(0, 200), /nameChangeControlEnabled/, fn);
  for (const fn of ["setStoreListingAction", "stopAllListingsAction"]) assert.match(sa.split(`function ${fn}`)[1].slice(0, 200), /storeListingControlEnabled/, fn);
  for (const fn of ["decideNameChangeAction", "directRenameAction"]) assert.match(aa.split(`function ${fn}`)[1].slice(0, 200), /nameChangeControlEnabled/, fn);
});
test("掲載停止はカード必須化中でも可能・掲載はカード確認あり。一括停止は確認チェックと件数の一致が必要", () => {
  const sa = src("lib/names/actions.ts"); const one = sa.split("function setStoreListingAction")[1].split("export async function")[0];
  assert.match(one, /to === "list"[\s\S]*salonCardBlockMessage/); assert.doesNotMatch(one.split('to === "list"')[0], /salonCardBlockMessage/);
  const all = sa.split("function stopAllListingsAction")[1];
  assert.match(all, /expectedCount/); assert.match(all, /ack/); assert.match(all, /p_expected_count/);
});
test("プロフィール保存: 申請制が有効なときは、画面から送られた店舗名を使わず店舗の登録名を使う", () => {
  const s = src("lib/salon/store-actions.ts"); assert.match(s, /nameChangeControlEnabled\(\)/); assert.match(s, /from\("salon_stores"\)\.select\("store_name"\)/);
  const f = src("components/salon-profile/salon-store-profile-form.tsx"); assert.match(f, /nameLocked/); assert.match(f, /store-name-readonly/);
});
test("掲載の表示: 店舗一覧は店舗ごとのボタン・一括停止の導線をフラグ有効時だけ出す。一括停止は確認画面を経由する", () => {
  const p = src("app/salon/company/page.tsx"); assert.match(p, /storeListingControlEnabled\(\)/); assert.match(p, /\/salon\/company\/stores\/stop-all/);
  const d = src("components/salon-company/store-directory.tsx"); assert.match(d, /listingControl/); assert.match(d, /掲載停止中/);
  const stop = src("app/salon/company/stores/stop-all/page.tsx"); assert.match(stop, /まだ何も変更されていません/); assert.match(stop, /StopAllForm/);
});
test("運営側: 申請の画面は運営の入口ガード、直接変更は責任者の画面（会社詳細）だけ", () => {
  assert.match(src("app/admin/name-changes/page.tsx"), /requireAdminOperator/);
  const c = src("app/admin/companies/[organizationId]/page.tsx"); assert.match(c, /OrgOperations/); assert.match(c, /is_platform_admin/);
  assert.match(src("components/admin/org-operations.tsx"), /DirectRenameForm/); assert.match(src("app/admin/salons/[organizationId]/page.tsx"), /requireAdminPage/);   // 直接変更は責任者の2つの会社詳細だけ（共通パネル）
  assert.match(src("components/admin/admin-nav.tsx"), /nameChangeControlEnabled/);
});
test("DBへの追加は本番適用済みの定義を編集せず、SQLをリポジトリに置かない（0126は承認後に適用）", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? (n === "node_modules" || n === ".next" || n === ".git" ? [] : walk(p)) : [p]; });
  const root = new URL("../", import.meta.url).pathname;
  assert.equal(walk(root).filter((f) => /0126/.test(f) && /\.sql$/.test(f)).length, 0);
});
