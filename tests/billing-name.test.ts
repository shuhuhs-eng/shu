import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isBillingStatus, isMismatchPage, outcomeLabel, renameEffect, stateLabel } from "../lib/names/billing";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const st = (state: "match" | "differs" | "no_profile", bill: string | null) => ({ organization_id: "o", company_name: "A社", billing_legal_name: bill, state, will_follow_rename: state === "match", last_sync: null });

test("形式確認: 状態・一覧の応答", () => {
  assert.ok(isBillingStatus(st("match", "A社"))); assert.ok(!isBillingStatus({ ...st("match", "A社"), state: "x" })); assert.ok(!isBillingStatus(null));
  assert.ok(isMismatchPage({ total: 1, limit: 20, offset: 0, rows: [{ organization_id: "o", company_name: "A", billing_legal_name: null, state: "no_profile", store_count: 2 }] }));
  assert.ok(!isMismatchPage({ total: 1, rows: [{ organization_id: "o", company_name: "A", state: "match" }] }));
});
test("承認前の案内: 一致なら連動・別指定は更新しない・未登録は変わらない／発行済みは変わらない旨", () => {
  assert.match(renameEffect(st("match", "A社")), /更新されます.*発行済みの請求書は変わりません/);
  assert.match(renameEffect(st("differs", "株式会社A")), /更新されません/); assert.match(renameEffect(st("differs", "株式会社A")), /株式会社A/);
  assert.match(renameEffect(st("no_profile", null)), /変わりません/);
  assert.equal(stateLabel.differs, "会社名と不一致"); assert.match(outcomeLabel.kept_separate, /更新しませんでした/);
});
test("画面: 運営専用ガード・フラグ・DBでページ分割・読み取りのみ", () => {
  const p = src("app/admin/billing-names/page.tsx"); assert.match(p, /requireAdminOperator/); assert.match(p, /nameChangeControlEnabled\(\)/);
  const l = src("lib/names/billing.ts"); assert.match(l, /p_limit: MISMATCH_PAGE_SIZE/); assert.match(l, /p_offset/); assert.doesNotMatch(l + p + src("components/admin/billing-name-panel.tsx"), /\.from\(|\.update\(|\.insert\(|organization_billing_profiles/);
  assert.match(src("app/admin/name-changes/page.tsx"), /BillingNamePanel/); assert.match(src("app/admin/companies/[organizationId]/page.tsx"), /BillingNamePanel/);
});
test("請求書: 宛名は法人の請求先名・店舗名は明細のみ（既存のPDF）", () => {
  for (const f of ["lib/invoices/pdf.ts", "lib/invoices/subscription-pdf.ts"]) assert.match(src(f), /recipient\.legal_name\} 御中/);
  const pdf = src("lib/invoices/pdf.ts"); assert.match(pdf, /店舗：\$\{item\.store_name/); assert.doesNotMatch(pdf.replace(/店舗：\$\{item\.store_name[^\n]*/, ""), /store_name/);
});
test("0129のSQLはリポジトリに入れない", () => {
  assert.ok(!readdirSync(new URL("../supabase/migrations", import.meta.url)).some((n) => /^01(2[6-9]|3)/.test(n)));
});
