import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FieldError, FormErrorBanner } from "../components/auth/form-messages";
import { PasswordField } from "../components/auth/password-field";
import { TextField } from "../components/auth/text-field";

const loginForm = () => readFileSync(join(process.cwd(), "app/(auth)/login/login-form.tsx"), "utf8");

test("入力欄ごとのエラー: 既定は従来どおり警告。announceErrors=false の欄はバナーと二重に読み上げない", () => {
  const def = renderToStaticMarkup(createElement(FieldError, { messages: ["メールアドレスを入力してください"] }));
  assert.match(def, /role="alert"/); // バナーの無いフォーム（プロフィール等）では唯一の通知
  const quiet = renderToStaticMarkup(createElement(FieldError, { messages: ["メールアドレスを入力してください"], announce: false }));
  assert.ok(quiet.includes("メールアドレスを入力してください"));
  assert.doesNotMatch(quiet, /role="alert"/);
  const field = renderToStaticMarkup(createElement(TextField, { id: "email", name: "email", label: "メール", errors: ["x"], announceErrors: false }));
  assert.doesNotMatch(field, /role="alert"/);
  assert.match(field, /aria-invalid="true"/);
  assert.match(field, /aria-describedby="email-error"/);
  // ログインの2つの欄はどちらもバナー側で通知する
  assert.equal((loginForm().match(/announceErrors=\{false\}/g) ?? []).length, 2);
});

test("フォーム全体のエラーは1つだけの警告。フォーカスを移せる（tabIndex=-1）", () => {
  const html = renderToStaticMarkup(createElement(FormErrorBanner, { message: "エラー" }));
  assert.match(html, /role="alert"/);
  assert.match(html, /tabindex="-1"/);
});

test("パスワード欄: 初期は伏せ字。表示切替ボタンは送信しない（type=button）・状態と対象を読み上げられる", () => {
  const html = renderToStaticMarkup(
    createElement(PasswordField, { id: "password", name: "password", label: "パスワード", autoComplete: "current-password", value: "", onChange: () => undefined }),
  );
  assert.match(html, /<input[^>]*id="password"[^>]*type="password"/);
  assert.match(html, /autoComplete="current-password"|autocomplete="current-password"/);
  assert.match(html, /<button[^>]*type="button"/);
  assert.match(html, /aria-pressed="false"/);
  assert.match(html, /aria-controls="password"/);
  assert.match(html, /aria-label="パスワードを表示"/);
});

test("ログイン: パスワード欄を空にするのは、メール・パスワードが違うと判定されたときだけ", () => {
  const src = loginForm();
  assert.match(src, /if \(state\.credentialsRejected\) \{\s*setPassword\(""\);/);
  assert.ok(!src.includes("state.error && !state.fieldErrors"), "CAPTCHA未完了・試行制限などでパスワードを消さない");
});

test("ログイン: 送信結果が返ったら、直すべき欄（なければエラー表示）へフォーカスを戻す", () => {
  const src = loginForm();
  assert.match(src, /state\.fieldErrors\?\.email[\s\S]*?emailRef\.current\?\.focus\(\)/);
  assert.match(src, /state\.credentialsRejected \|\| state\.fieldErrors\?\.password[\s\S]*?passwordRef\.current\?\.focus\(\)/);
  assert.match(src, /errorRef\.current\?\.focus\(\)/);
  assert.match(src, /<PasswordField[\s\S]*?autoComplete="current-password"/);
});
