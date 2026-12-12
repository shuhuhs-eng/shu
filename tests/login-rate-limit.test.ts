import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkLoginRateLimit,
  loginRateLimitMessage,
  loginSlotOutcome,
} from "../lib/auth/login-rate-limit";
import { isInvalidCredentialsError } from "../lib/auth/errors";
import { LOGIN_RATE_LIMITS } from "../lib/rate-limit/config";

const allowIp = async () => ({ allowed: true, retryAfterSeconds: 0 });

test("ログイン: IP単位で止まった要求は、メール単位の枠へ到達しない", async () => {
  let reserved = 0;
  const r = await checkLoginRateLimit(
    { ip: "1.2.3.4", email: "a@b.example" },
    {
      checkIp: async () => ({ allowed: false, retryAfterSeconds: 120 }),
      reserve: async () => { reserved++; return { allowed: true, settle: async () => undefined }; },
    },
  );
  assert.deepEqual(r, { allowed: false, scope: "ip", retryAfterSeconds: 120 });
  assert.equal(reserved, 0);
});

test("ログイン: メール単位は予約方式。キーは小文字化し、設定値の上限を渡す", async () => {
  const calls: { key: string; limits: unknown }[] = [];
  const ipKeys: string[] = [];
  const r = await checkLoginRateLimit(
    { ip: "1.2.3.4", email: "Boss@Salon.Example" },
    {
      checkIp: async (key) => { ipKeys.push(key); return { allowed: true, retryAfterSeconds: 0 }; },
      reserve: async (key, limits) => { calls.push({ key, limits }); return { allowed: true, settle: async () => undefined }; },
    },
  );
  assert.equal(r.allowed, true);
  assert.deepEqual(ipKeys, ["login:ip:1.2.3.4"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, "login:email2:boss@salon.example");
  assert.deepEqual(calls[0].limits, {
    confirmedLimit: LOGIN_RATE_LIMITS.perEmail,
    inflightLimit: LOGIN_RATE_LIMITS.perEmailInflight,
    windowMs: LOGIN_RATE_LIMITS.windowMs,
    pendingTtlMs: LOGIN_RATE_LIMITS.pendingTtlMs,
  });
});

test("ログイン: メール単位の上限・同時処理中は、それぞれの理由で拒否する", async () => {
  const limit = await checkLoginRateLimit(
    { ip: "1.2.3.4", email: "a@b.example" },
    { checkIp: allowIp, reserve: async () => ({ allowed: false, reason: "limit", retryAfterSeconds: 300 }) },
  );
  assert.deepEqual(limit, { allowed: false, scope: "email", retryAfterSeconds: 300 });
  const busy = await checkLoginRateLimit(
    { ip: "1.2.3.4", email: "a@b.example" },
    { checkIp: allowIp, reserve: async () => ({ allowed: false, reason: "busy", retryAfterSeconds: 5 }) },
  );
  assert.deepEqual(busy, { allowed: false, scope: "email_busy", retryAfterSeconds: 5 });
});

test("ログイン: 予約を確定（枠を消費）するのは、メール・パスワードが違うと判定されたときだけ", () => {
  // 認証情報の誤り → 消費する（総当たりの抑止）
  assert.equal(loginSlotOutcome({ message: "Invalid login credentials", code: "invalid_credentials", status: 400 }), "confirm");
  assert.equal(loginSlotOutcome({ message: "Invalid login credentials" }), "confirm");
  // 成功・偽のCAPTCHA・その他の失敗 → 消費しない（第三者が本人を締め出せないようにする）
  assert.equal(loginSlotOutcome(null), "release");
  assert.equal(loginSlotOutcome({ message: "captcha protection: request disallowed", code: "captcha_failed", status: 400 }), "release");
  assert.equal(loginSlotOutcome({ message: "Email not confirmed", code: "email_not_confirmed", status: 400 }), "release");
  assert.equal(loginSlotOutcome({ message: "upstream timeout", status: 504, name: "AuthRetryableFetchError" }), "release");
});

test("isInvalidCredentialsError: codeを優先し、codeが無い場合だけ文言で判定する", () => {
  assert.equal(isInvalidCredentialsError({ message: "x", code: "invalid_credentials" }), true);
  assert.equal(isInvalidCredentialsError({ message: "Invalid login credentials" }), true);
  assert.equal(isInvalidCredentialsError({ message: "Invalid login credentials", code: "captcha_failed" }), false);
  assert.equal(isInvalidCredentialsError({ message: "Email not confirmed" }), false);
});

test("ログインの制限メッセージ: 種類ごとに案内し、再試行の目安を分単位で示す", () => {
  assert.match(loginRateLimitMessage({ allowed: false, scope: "email_busy", retryAfterSeconds: 3 }), /数秒後/);
  assert.match(loginRateLimitMessage({ allowed: false, scope: "email", retryAfterSeconds: 290 }), /約5分後/);
  assert.match(loginRateLimitMessage({ allowed: false, scope: "ip", retryAfterSeconds: 30 }), /約1分後/);
});

test("配線: CAPTCHA必須→制限→パスワード照合→結果で予約を確定/返却。旧来のメール単位カウンターは使わない", () => {
  const src = readFileSync(join(process.cwd(), "lib/auth/actions.ts"), "utf8");
  const body = src.slice(src.indexOf("async function authenticateWithPassword("), src.indexOf("async function discardThisSession("));
  const order = ["requireCaptchaToken(formData)", "checkLoginRateLimit(", "signInWithPassword(", "settle(loginSlotOutcome(error))"].map((k) => body.indexOf(k));
  assert.ok(order.every((i) => i >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], String(order));
  assert.ok(!src.includes("login:email:"), "照合前に数える旧来のメール単位カウンターを残さない");
  // パスワード欄を空にする指示は、認証情報の誤りのときだけ返す
  assert.match(body, /credentialsRejected: isInvalidCredentialsError\(error\)/);
});
