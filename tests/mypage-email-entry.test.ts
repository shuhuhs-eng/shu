import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("美容師マイページ: メールアドレス変更はコンパクトなリンク（枠・説明文なし）。変更画面への導線は維持", () => {
  const s = readFileSync("app/stylist/mypage/page.tsx", "utf8");
  const i = s.indexOf('data-testid="email-change-entry"');
  const block = s.slice(s.lastIndexOf("<p", i), s.indexOf("</p>", i) + 4);
  assert.ok(block.includes('href="/stylist/account/email"') && block.includes("メールアドレスを変更する"));
  assert.ok(!/<section|rounded-2xl|border /.test(block), "大きな枠にしない");
  assert.ok(block.length < 400);
  assert.ok(!s.includes("パスワードで本人確認。新しいアドレスの確認が済むまで"), "長い説明文はマイページに置かない（変更画面にある）");
});
test("メールアドレスの変更画面・本人確認・メール認証は残っている", () => {
  const f = readFileSync("components/stylist/email-change-form.tsx", "utf8");
  assert.ok(f.length > 500);
  assert.ok(readFileSync("app/stylist/account/email/page.tsx", "utf8").length > 100);
});
