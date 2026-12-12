import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 給与オファー（サロン→美容師の給与条件の直接提示・回答・補足文の運営確認）と、
 * 実績オファーのための実績入力・実績資料の提出/確認（evidence）は廃止した。
 * 連絡・条件のやり取りは運営が仲介する。
 *
 * DB側の整理（docs/0142-remove-salary-offers）が終わるまで、DBの値と一致させる必要がある
 * 次の箇所だけは残す（DB適用後に一緒に消す）:
 *   - lib/hiring: 採用進捗の経路 source='salary_offer' の表示名（過去の行が残っているため）
 *   - lib/email/templates.ts: メールの種類（DBの email_template_keys() と一致させる）
 *   - app/admin/email-outbox: 送信記録の種類の表示名（過去の記録が残っているため）
 *   - lib/match-profile/actions.ts: save_stylist_match_profile_v2 がまだ受け取る引数（常に「希望しない・未入力」）
 */
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
const APP_FILES = ["app", "components", "lib"].flatMap(walk);
const read = (f: string) => readFileSync(f, "utf8");
const DB_PENDING_ALLOWLIST = new Set([
  "lib/hiring/analytics.ts",
  "lib/hiring/format.ts",
  "lib/email/templates.ts",
  "app/admin/email-outbox/page.tsx",
  "lib/match-profile/actions.ts",
]);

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
    /rpc\(\s*"(create_salary_offer|create_salary_offer_v2|respond_salary_offer|get_store_salary_offers|admin_list_offer_messages|admin_review_offer_message|register_stylist_evidence_document|delete_stylist_evidence_document|review_stylist_evidence_document|get_admin_evidence_queue)"/,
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

test("画面の文言に「オファー」を出さない（DB適用待ちの許可リストを除く）", () => {
  for (const f of APP_FILES) {
    if (DB_PENDING_ALLOWLIST.has(f) || f === "lib/legal/documents.ts") continue;
    // コメントは除き、表示される文字列だけを見る
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    assert.doesNotMatch(code, /オファー|給与条件を提示|SALARY_OFFER_/, f);
  }
});

test("オーダーメイドマッチの入力は2問（変えたいこと・キャリア段階）。実績・給与相談の質問は無い", () => {
  const w = read("components/match-profile/match-profile-wizard.tsx");
  assert.match(w, /const TOTAL_STEPS = 2;/);
  assert.match(w, /saveStylistMatchProfile\(\{ primaryGoal, secondaryGoals, careerStage \}\)/);
  assert.doesNotMatch(w, /wantsPerformanceOffer|avgMonthly|実績オファー|給与条件/);
  const a = read("lib/match-profile/actions.ts");
  assert.match(a, /p_wants_performance_offer: false,/);
  assert.doesNotMatch(a, /wantsPerformanceOffer/);
});

test("サロン側の受信カードに実績・資料確認・給与条件の表示が無い", () => {
  for (const f of ["components/store-activity/store-interest-card.tsx", "app/salon/mypage/page.tsx"]) {
    const s = read(f);
    assert.doesNotMatch(s, /wants_performance_offer|verification_status|evidence_document_count|avg_monthly_technical_sales|給与条件を提示/, f);
  }
});
