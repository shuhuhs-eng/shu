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
  const p = src("app/admin/companies/[organizationId]/page.tsx"); assert.match(p, /orgLifecycleControlEnabled\(\)/); assert.match(p, /OrgLifecyclePanel/);
  const s = src("app/salon/company/page.tsx"); assert.match(s, /SuspensionBanner/); assert.match(s, /loadSuspension/);
  assert.match(src("components/salon-company/suspension-banner.tsx"), /請求書の確認・お支払いへ/);
});
test("サロン側の各操作が、停止中のDBエラーを分かりやすい文言にする", () => {
  for (const f of ["lib/salary-offers/actions.ts", "lib/hiring/actions.ts", "lib/stores/register.ts", "lib/scouts/actions.ts", "lib/age-disclosure/actions.ts", "lib/stripe/checkout.ts", "lib/names/names.ts"]) assert.match(src(f), /orgSuspendedMessage/, f);
});
test("0130のSQLはリポジトリに入れない", () => {
  assert.ok(!readdirSync(new URL("../supabase/migrations", import.meta.url)).some((n) => /^01(2[6-9]|[3-9])/.test(n)));
});
