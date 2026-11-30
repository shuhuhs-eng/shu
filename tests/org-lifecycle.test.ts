import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { orgLifecycleControlEnabled } from "../lib/billing/hire-flags";
import { isLifecycle, mapLifecycleError, ORG_SUSPENDED_MESSAGE, orgSuspendedMessage, tableLabel } from "../lib/org/lifecycle";
import { mapNameError } from "../lib/names/names";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const lc = { organization_id: "o", name: "A社", suspended: true, suspended_at: null, suspended_reason: null, suspended_by_email: null, stores_total: 2, stores_listed: 0, delete_blockers: [{ table: "manual_invoices", count: 1 }], delete_removable: [], can_delete: false, events: [] };

test("フラグは '1' だけが有効（既定オフ）", () => {
  assert.equal(orgLifecycleControlEnabled({}), false); assert.equal(orgLifecycleControlEnabled({ ORG_LIFECYCLE_CONTROL_ENABLED: "true" }), false); assert.equal(orgLifecycleControlEnabled({ ORG_LIFECYCLE_CONTROL_ENABLED: "1" }), true);
});
test("停止エラーの文言（DBの hint / message から）・他の文言には影響しない", () => {
  assert.equal(orgSuspendedMessage("organization is suspended", "org_suspended"), ORG_SUSPENDED_MESSAGE);
  assert.equal(orgSuspendedMessage("x", "org_suspended"), ORG_SUSPENDED_MESSAGE);
  assert.equal(orgSuspendedMessage("card registration required"), null); assert.equal(orgSuspendedMessage(undefined), null);
  assert.match(ORG_SUSPENDED_MESSAGE, /請求書の確認とお支払いはできます/);
  assert.equal(mapNameError("organization is suspended", "org_suspended"), ORG_SUSPENDED_MESSAGE);
  assert.match(mapNameError("x", "name_unchanged"), /同じです/);
});
test("操作エラーの文言: 内部の詳細を出さない", () => {
  assert.match(mapLifecycleError("x", "org_delete_blocked"), /完全削除できません/); assert.match(mapLifecycleError("x", "org_delete_name_mismatch"), /一致しません/);
  assert.match(mapLifecycleError("x", "org_delete_not_suspended"), /先に利用停止/); assert.match(mapLifecycleError("responsible only"), /責任者のみ/);
  assert.doesNotMatch(mapLifecycleError("pg internal secret detail"), /secret/);
});
test("応答の検証と表示名", () => {
  assert.ok(isLifecycle(lc)); assert.ok(!isLifecycle({ ...lc, suspended: "yes" })); assert.ok(!isLifecycle({ ...lc, delete_blockers: [{ table: 1 }] })); assert.ok(!isLifecycle(null));
  assert.equal(tableLabel("manual_invoices"), "請求書（手動請求）"); assert.equal(tableLabel("unknown_table"), "unknown_table");
});
test("操作: フラグ・責任者・本人確認（パスワード）・理由必須・法人名の再入力。表への直接書き込みなし", () => {
  const a = src("lib/admin/lifecycle-actions.ts");
  for (const fn of ["suspendOrgAction", "resumeOrgAction", "deleteOrgAction"]) assert.match(a, new RegExp(`export async function ${fn}`));
  assert.match(a, /orgLifecycleControlEnabled\(\)/); assert.match(a, /isPlatformAdmin\(supabase\)/); assert.match(a, /verifyOwnPassword/); assert.match(a, /reason\.length < 1/);
  assert.match(a, /confirmName/); assert.match(a, /p_confirm_name: confirmName/); assert.doesNotMatch(a, /\.from\(["']|\.delete\(\)|\.update\(/);
  const ui = src("components/admin/org-lifecycle-panel.tsx"); assert.match(ui, /name="password" type="password" required/); assert.match(ui, /name="confirmName" required/); assert.match(ui, /name="reason" required/);
  assert.match(ui, /店舗は自動では掲載されません/);
});
test("画面: 責任者向けの会社詳細にフラグつきで追加・サロン側は表示のみ（強制はDB）", () => {
  const p = src("components/admin/org-operations.tsx"); assert.match(p, /orgLifecycleControlEnabled\(\)/); assert.match(p, /OrgLifecyclePanel/);
  const s = src("app/salon/company/page.tsx"); assert.match(s, /SuspensionBanner/); assert.match(s, /loadSuspension/);
  assert.match(src("components/salon-company/suspension-banner.tsx"), /請求書の確認・お支払いへ/);
});
test("サロン側の各操作が、停止中のDBエラーを分かりやすい文言にする", () => {
  for (const f of ["lib/salary-offers/actions.ts", "lib/hiring/actions.ts", "lib/stores/register.ts", "lib/scouts/actions.ts", "lib/age-disclosure/actions.ts", "lib/stripe/checkout.ts", "lib/names/names.ts"]) assert.match(src(f), /orgSuspendedMessage/, f);
});
test("0130のSQLはリポジトリに入れない", () => {
  assert.ok(!readdirSync(new URL("../supabase/migrations", import.meta.url)).some((n) => /^01(2[6-9]|[3-9])/.test(n)));
});

test("両方の会社詳細に、共通の操作パネル（停止・再開・削除／名称変更／請求先名称）を組み込む", () => {
  const o = src("components/admin/org-operations.tsx");
  for (const k of ["OrgLifecyclePanel", "DirectRenameForm", "BillingNamePanel", "請求先名称の確認", "名称の変更履歴", "orgLifecycleControlEnabled()", "nameChangeControlEnabled()"]) assert.match(o, new RegExp(k.replace(/[()]/g, "\\$&")));
  assert.doesNotMatch(o, /\.from\(|\.update\(|\.delete\(/);   // 表示と呼び出しだけ。操作はサーバー処理（責任者・本人確認）
  for (const f of ["app/admin/companies/[organizationId]/page.tsx", "app/admin/salons/[organizationId]/page.tsx"]) { const s = src(f); assert.match(s, /<OrgOperations /, f); assert.doesNotMatch(s, /<OrgLifecyclePanel|<DirectRenameForm/, f); }
  assert.match(src("app/admin/companies/[organizationId]/page.tsx"), /is_platform_admin/); assert.match(src("app/admin/salons/[organizationId]/page.tsx"), /requireAdminPage/);
  assert.match(src("lib/admin/guard.ts"), /isPlatformAdmin\(supabase\)/);
});
test("操作後は両方の会社詳細を再読み込みする・本人確認と責任者確認は従来どおり", () => {
  const l = src("lib/admin/lifecycle-actions.ts"), n = src("lib/admin/name-actions.ts");
  assert.match(l, /\/admin\/salons\/\$\{g\.orgId\}/); assert.match(n, /\/admin\/salons\/\$\{orgId\}/);
  assert.match(l, /verifyOwnPassword/); assert.match(l, /isPlatformAdmin\(supabase\)/); assert.match(n, /verifyOwnPassword/); assert.match(n, /isPlatformAdmin\(supabase\)/);
});

import { loadLifecycle, lifecycleFailureText } from "../lib/org/lifecycle";
import { readFileSync as rf } from "node:fs";
test("loadLifecycle: 失敗は理由・コード・メッセージを返し、無言で捨てない", async () => {
  const origErr = console.error; console.error = () => {};
  try {
    const mk = (r: unknown) => ({ rpc: async () => r }) as never;
    const a = await loadLifecycle(mk({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }), "o");
    assert.ok(!a.ok && a.reason === "unavailable" && a.code === "PGRST202" && /スキーマキャッシュ/.test(lifecycleFailureText(a)));
    const b = await loadLifecycle(mk({ data: null, error: { code: "P0001", message: "not found" } }), "o");
    assert.ok(!b.ok && b.reason === "forbidden");
    const c = await loadLifecycle(mk({ data: null, error: { code: "42P01", message: 'relation "x" does not exist' } }), "o");
    assert.ok(!c.ok && c.reason === "unavailable");
    const d = await loadLifecycle(mk({ data: { name: "x" }, error: null }), "o");
    assert.ok(!d.ok && d.reason === "shape" && /name/.test(d.detail));
  } finally { console.error = origErr; }
});
test("OrgOperations: フラグオフ・読み込み失敗でも無言で非表示にしない", () => {
  const src = rf("components/admin/org-operations.tsx", "utf8");
  assert.match(src, /lifecycle === null \?/);
  assert.match(src, /ORG_LIFECYCLE_CONTROL_ENABLED の値が「1」ではありません/);
  assert.match(src, /lifecycleFailureText\(lifecycle\)/);
  assert.doesNotMatch(src, /lifecycle\?\.ok === true && /);
});

test("運営メニューに「カード登録必須化（責任者専用）」→ /admin/card-required（責任者のみ・スタッフには出さない）", () => {
  const nav = rf("components/admin/admin-nav.tsx", "utf8");
  assert.match(nav, /\{ href: "\/admin\/card-required", label: "カード登録必須化（責任者専用）" \}/);
  const staff = rf("lib/admin/staff-menu.ts", "utf8");
  assert.doesNotMatch(staff, /card-required/);
  const page = rf("app/admin/card-required/page.tsx", "utf8");
  assert.match(page, /isPlatformAdmin/); // 既存の権限判定は変更しない
});
