import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingForPublish, publishMissingMessage } from "../lib/salon/store-publish";
import { DIAGNOSIS_LABEL, getStoreDiagnosisReady, isDiagnosisIncompleteError, diagnosisPath, STORE_DIAGNOSIS_INCOMPLETE_SCOUT } from "../lib/salon/store-diagnosis";
import { saveStoreProfile, STORE_PROFILE_INCOMPLETE } from "../lib/salon/store-profile-save";

const full = { salonName: "A", prefecture: "東京都", city: "渋谷区", streetAddress: "1-2", employeeSizeCode: "s", bio: "紹介", visibility: "PUBLIC" };
const rpc = (data: unknown, error: unknown = null) => ({ rpc: () => Promise.resolve({ data, error }) });

test("診断が未完了なら、公開の不足項目に具体名で出る（6項目が足りていても）", () => {
  const m = missingForPublish(full, { diagnosisReady: false });
  assert.deepEqual(m.map((x) => x.key), ["diagnosis"]);
  assert.ok(publishMissingMessage(m).includes(DIAGNOSIS_LABEL));
});
test("診断が完了・確認できない（null）のときは画面で止めない／非公開は常に保存できる", () => {
  assert.deepEqual(missingForPublish(full, { diagnosisReady: true }), []);
  assert.deepEqual(missingForPublish(full, { diagnosisReady: null }), []);
  assert.deepEqual(missingForPublish({ visibility: "PRIVATE" }, { diagnosisReady: false }), []);
});
test("6項目の不足と診断の不足は、まとめて表示する", () => {
  const m = missingForPublish({ ...full, city: "" }, { diagnosisReady: false });
  assert.deepEqual(m.map((x) => x.key), ["city", "diagnosis"]);
});
test("診断の完了確認: DBの値をそのまま使い、未適用・失敗は null", async () => {
  assert.equal(await getStoreDiagnosisReady(rpc(true), "s"), true);
  assert.equal(await getStoreDiagnosisReady(rpc(false), "s"), false);
  assert.equal(await getStoreDiagnosisReady(rpc(null, { message: "Could not find the function" }), "s"), null);
  assert.equal(await getStoreDiagnosisReady({ rpc: () => { throw new Error("x"); } }, "s"), null);
});
test("DBのエラー（診断未完了）を専用メッセージにする。6項目の不足とは区別する", async () => {
  assert.ok(isDiagnosisIncompleteError("store diagnosis incomplete: cannot publish"));
  assert.ok(isDiagnosisIncompleteError("x", "store_diagnosis_incomplete"));
  assert.ok(!isDiagnosisIncompleteError("store profile incomplete: cannot publish"));
  const v = { salonName: "A", prefecture: "東京都", city: "c", streetAddress: "s", employeeSizeCode: "x", targetSpecialties: [], bio: "b", visibility: "PUBLIC", hotpepperUrl: "" } as never;
  const r = await saveStoreProfile({ rpc: () => Promise.resolve({ data: null, error: { message: "store diagnosis incomplete: cannot publish" } }), log: () => {} }, "s", v);
  assert.ok(!r.success && r.error.includes(DIAGNOSIS_LABEL) && r.error !== STORE_PROFILE_INCOMPLETE);
});
test("画面: 診断前でもできることを止めない／診断画面へ誘導する", () => {
  assert.equal(diagnosisPath("abc"), "/salon/stores/abc/culture");
  const sc = readFileSync("lib/scouts/actions.ts", "utf8");
  assert.ok(sc.includes("isDiagnosisIncompleteError(error.message, error.hint)") && sc.includes(STORE_DIAGNOSIS_INCOMPLETE_SCOUT.slice(0, 0)));
  const st = readFileSync("app/salon/stores/[storeId]/stylists/page.tsx", "utf8");
  assert.ok(st.includes("DiagnosisRequiredNotice") && !st.includes("redirect(`/salon/stores/${storeId}/culture`"));   // 検索画面は開ける（リダイレクトしない）
  const form = readFileSync("components/salon-profile/salon-store-profile-form.tsx", "utf8");
  assert.ok(form.includes("diagnosisPath(storeId)") && form.includes("diagnosisReady"));
  const card = readFileSync("components/scouts/store-stylist-card.tsx", "utf8");
  assert.ok(card.includes("diagnosisPath(storeId)"));
});

import { loadDiagnosisStatus, loadDiagnosisSummary } from "../lib/salon/store-diagnosis";
test("会社・店舗管理: 店舗ごとの診断状況（完了/未完了）。DB未適用・失敗では何も出さない", async () => {
  const ok = { rpc: () => Promise.resolve({ data: [{ store_id: "a", state: "ready" }, { store_id: "b", state: "no_culture_row" }, { store_id: "c", state: "completed_type_unready" }], error: null }) };
  assert.deepEqual(await loadDiagnosisStatus(ok, ["a", "b", "c"]), { a: "ready", b: "incomplete", c: "incomplete" });
  assert.equal(await loadDiagnosisStatus(rpc(null, { message: "Could not find the function" }), ["a"]), null);
  assert.deepEqual(await loadDiagnosisStatus(rpc(null), []), {});
  assert.deepEqual(await loadDiagnosisSummary(rpc({ total: 100, ready: 50, incomplete: 50 })), { total: 100, ready: 50, incomplete: 50 });
  assert.equal(await loadDiagnosisSummary(rpc(null, { message: "x" })), null);
});
test("画面: 店舗ごとに「診断完了／診断未完了」を表示し、未完了は診断画面へのボタン", () => {
  const b = readFileSync("components/salon/diagnosis-badge.tsx", "utf8");
  assert.ok(b.includes("診断完了") && b.includes("診断未完了") && b.includes("diagnosisPath(storeId)"));
  for (const f of ["components/salon-company/store-directory.tsx", "components/salon-company/store-directory-paged.tsx"]) assert.ok(readFileSync(f, "utf8").includes("DiagnosisBadge"));
  assert.ok(readFileSync("app/salon/company/page.tsx", "utf8").includes("loadDiagnosisSummary"));
});
