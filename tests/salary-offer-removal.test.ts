import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 給与オファー（サロン→美容師の給与条件の直接提示・回答・補足文の運営確認）と、
 * 実績オファーのための実績入力・実績資料の提出/確認（evidence）は廃止した。
 * 連絡・条件のやり取りは運営が仲介する。
 * DB側は docs/0142-remove-salary-offers/0142_apply.sql で、テーブル・関数・列・通知とメールの種類を削除する。
 */
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
const APP_FILES = ["app", "components", "lib"].flatMap(walk);
const read = (f: string) => readFileSync(f, "utf8");
const APPLY_SQL = read("docs/0142-remove-salary-offers/0142_apply.sql");

test("給与オファー・補足文の確認・実績資料の画面と処理は存在しない", () => {
  for (const p of [
    "app/stylist/offers",
    "app/salon/stores/[storeId]/offers",
    "app/admin/offer-messages",
    "app/admin/evidence",
    "lib/salary-offers",
    "lib/offer-messages",
    "components/salary-offers",
    "components/admin/offer-message-review-form.tsx",
    "components/admin/evidence-review-card.tsx",
    "components/match-profile/evidence-uploader.tsx",
    "lib/match-profile/evidence-actions.ts",
    "lib/admin/evidence-actions.ts",
  ]) assert.ok(!existsSync(p), `${p} が残っている`);
});

test("アプリから給与オファー・実績資料のテーブル/RPCを使わない", () => {
  const forbidden = [
    /from\("salary_offers"\)/,
    /from\("stylist_evidence_documents"\)/,
    /from\("stylist_match_verification_snapshots"\)/,
    /rpc\(\s*"(save_stylist_match_profile|save_stylist_match_profile_v2|create_salary_offer|create_salary_offer_v2|respond_salary_offer|get_store_salary_offers|admin_list_offer_messages|admin_review_offer_message|register_stylist_evidence_document|delete_stylist_evidence_document|review_stylist_evidence_document|get_admin_evidence_queue)"/,
    /storage\.from\("stylist-evidence"\)/,
  ];
  for (const f of APP_FILES) {
    const s = read(f);
    for (const re of forbidden) assert.doesNotMatch(s, re, f);
  }
});

test("画面のリンク・メニューに給与オファー・実績資料の入口が無い", () => {
  for (const f of APP_FILES) {
    const s = read(f);
    assert.doesNotMatch(s, /["`'](\/stylist\/offers|\/admin\/offer-messages|\/admin\/evidence)["`'#?]/, f);
    assert.doesNotMatch(s, /\/salon\/stores\/\$\{[^}]+\}\/offers/, f);
  }
});

test("画面の文言・表示名に「オファー」や給与オファーの種類を出さない", () => {
  for (const f of APP_FILES) {
    // コメントは除き、表示される文字列だけを見る
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    assert.doesNotMatch(code, /オファー|給与条件を提示|SALARY_OFFER_|salary_offer|evidence_verified|evidence_rejected|offer_update|evidence_update|ops_offer/, f);
  }
});

test("オーダーメイドマッチの入力は2問（変えたいこと・キャリア段階）。実績・給与相談の質問は無い", () => {
  const w = read("components/match-profile/match-profile-wizard.tsx");
  assert.match(w, /const TOTAL_STEPS = 2;/);
  assert.match(w, /saveStylistMatchProfile\(\{ primaryGoal, secondaryGoals, careerStage \}\)/);
  assert.doesNotMatch(w, /wantsPerformanceOffer|avgMonthly|実績オファー|給与条件/);
  const a = read("lib/match-profile/actions.ts");
  assert.match(a, /rpc\("save_stylist_match_profile_v3", \{\n    p_primary_goal: v\.primaryGoal,\n    p_secondary_goals: v\.secondaryGoals,\n    p_career_stage: v\.careerStage,\n  \}\)/);
  assert.doesNotMatch(a, /wantsPerformanceOffer|p_wants_performance_offer|p_avg_monthly/);
});

test("サロン側の受信カードに実績・資料確認・給与条件の表示が無い", () => {
  for (const f of ["components/store-activity/store-interest-card.tsx", "app/salon/mypage/page.tsx"]) {
    const s = read(f);
    assert.doesNotMatch(s, /wants_performance_offer|verification_status|evidence_document_count|avg_monthly_technical_sales|給与条件を提示/, f);
  }
});

test("型定義に、削除したテーブル・関数・列が残っていない", () => {
  const t = read("types/database.ts");
  assert.doesNotMatch(t, /salary_offer|stylist_evidence|match_verification|wants_performance_offer|verification_status|evidence_document_count|avg_monthly_/);
  assert.match(t, /save_stylist_match_profile_v3: \{/);
});

test("0142_apply.sql: 前提の確認・1つのトランザクション・CASCADEなし・最後に残りの参照を確認する", () => {
  assert.match(APPLY_SQL, /^begin;$/m);
  assert.match(APPLY_SQL, /^commit;\s*$/m);
  const code = APPLY_SQL.replace(/--.*$/gm, "");
  assert.doesNotMatch(code, /\bcascade\b/i);
  assert.doesNotMatch(code, /\btruncate\b/i);
  // 本番の定義が事前確認のときと違えば止まる
  assert.match(APPLY_SQL, /関数の定義が事前確認のときと違います/);
  assert.match(APPLY_SQL, /notifications_type_check が事前確認のときと違います/);
  // データが残っていれば消さずに止まる（採用進捗は請求とつながるため特に）
  assert.match(APPLY_SQL, /給与オファー経由の採用進捗が % 件あります/);
  assert.match(APPLY_SQL, /実績資料のファイルが % 件残っています/);
  assert.match(APPLY_SQL, /消したものを参照する関数が残っています/);
  // v3 はログイン中の利用者だけが呼べる
  assert.match(APPLY_SQL, /revoke all on function public\.save_stylist_match_profile_v3\(text, text\[\], text\) from public, anon;/);
  assert.match(APPLY_SQL, /grant execute on function public\.save_stylist_match_profile_v3\(text, text\[\], text\) to authenticated;/);
});

test("0142_apply.sql のメールの種類（email_template_keys）が、アプリの文面と固定データに一致する", () => {
  const m = APPLY_SQL.match(/FUNCTION public\.email_template_keys\(\)[\s\S]*?select array\[([\s\S]*?)\] \$function\$/);
  assert.ok(m, "email_template_keys の新しい定義がある");
  const sqlKeys = [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
  const fx = (JSON.parse(read("tests/fixtures/email-template-keys.json")) as { keys: string[] }).keys.slice().sort();
  assert.deepEqual(sqlKeys, fx);
  for (const k of ["offer_update", "evidence_update", "ops_offer"]) assert.ok(!sqlKeys.includes(k), k);
});
