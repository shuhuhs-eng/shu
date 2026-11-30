import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emailChangeErrorMessage, emailChangeRedirect, emailChangeSchema, readEmailState } from "../lib/auth/email-change";
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("入力: 新しいアドレスは小文字化・形式検証、現在のパスワードは必須", () => {
  assert.equal(emailChangeSchema.parse({ newEmail: " New@Example.COM ", password: "x" }).newEmail, "new@example.com");
  for (const bad of [{ newEmail: "x", password: "p" }, { newEmail: "a@b.co", password: "" }, { newEmail: "a@b.co" }]) assert.equal(emailChangeSchema.safeParse(bad).success, false);
});
test("エラーの日本語: 重複は『使用できない』とだけ伝え、登録有無を推測させない／制限は待ち時間を示す", () => {
  const dup = emailChangeErrorMessage({ code: "email_exists", status: 422, message: "A user with this email address has already been registered" });
  assert.match(dup, /使用できません/); assert.doesNotMatch(dup, /登録されて/);
  assert.match(emailChangeErrorMessage({ code: "over_email_send_rate_limit" }), /1時間/);
  assert.match(emailChangeErrorMessage({ status: 429, message: "you can only request this after 42 seconds" }), /42秒/);
  assert.match(emailChangeErrorMessage({ code: "unknown" }), /始められませんでした/);
});
test("状態: 確認待ちの新アドレスは現在のアドレスと別に扱う（認証完了までは旧アドレスのまま）", () => {
  assert.deepEqual(readEmailState({ email: "old@x.jp", new_email: "new@x.jp" }), { current: "old@x.jp", pending: "new@x.jp" });
  assert.deepEqual(readEmailState({ email: "old@x.jp", new_email: null }), { current: "old@x.jp", pending: null });
  assert.equal(readEmailState({ email: "a@x.jp", new_email: "A@x.jp" }).pending, null);
});
test("確認リンクの戻り先は同一サイトの /auth/callback（nextは同一サイト内の道）", () => {
  assert.equal(emailChangeRedirect("https://beautyreach.jp/"), "https://beautyreach.jp/auth/callback?next=%2Fstylist%2Faccount%2Femail");
});
test("操作の順序: 本人（美容師）→同一アドレス拒否→回数制限→現在のパスワード確認→変更依頼。ログにメール・パスワードを出さない", () => {
  const a = src("lib/auth/email-change-actions.ts");
  const order = ["await supabase.auth.getUser()", "await hasCompletedRole(", "await checkSharedRateLimit(", "await verifyOwnPassword(", "await supabase.auth.updateUser({ email"].map((k) => a.indexOf(k));
  assert.ok(order.every((n) => n > 0) && order.every((n, i) => i === 0 || n > order[i - 1]), JSON.stringify(order));
  assert.doesNotMatch(a, /console\./);
  assert.match(a, /logError\("email-change", \{ code: error\.code \}\)/);
  assert.doesNotMatch(a, /admin\.|createServiceClient/);   // 管理者権限での強制変更はしない（確認の手続きを省略しない）
});
test("画面: 美容師のみ・ログイン必須（ミドルウェアでも保護）、マイページに入口、Turnstile付き", () => {
  const m = src("lib/supabase/middleware.ts");
  assert.ok((m.match(/"\/stylist\/account"/g) ?? []).length >= 2);
  assert.match(src("app/stylist/account/email/page.tsx"), /hasCompletedRole\(supabase as never, user\.id, "stylist"\)/);
  assert.match(src("app/stylist/mypage/page.tsx"), /\/stylist\/account\/email/);
  assert.match(src("components/stylist/email-change-form.tsx"), /TurnstileWidget/);
});
test("データ維持: アプリ・DBともにメールアドレスをキーにしない（変更しても利用者IDは同じ）", () => {
  const a = src("lib/auth/email-change-actions.ts");
  assert.doesNotMatch(a, /\.from\(|\.rpc\(|delete|insert/);   // プロフィール・診断・スカウト・採用の表には触れない
});
