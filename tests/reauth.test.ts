import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyReauthError, reauthErrorMessage, verifyOwnPasswordWith, type ReauthDeps } from "../lib/admin/reauth-core";
import { requireCaptchaToken } from "../lib/security/bot-protection";

const USER = { id: "u1", email: "boss@example.com" };
const mk = (res: Awaited<ReturnType<ReauthDeps["signIn"]>> | Error) => {
  const calls: unknown[][] = []; const logs: unknown[] = [];
  const deps: ReauthDeps = { signIn: async (...a) => { calls.push(a); if (res instanceof Error) throw res; return res; }, log: (w, i) => logs.push([w, i]) };
  return { deps, calls, logs };
};

test("原因の再現: CAPTCHA有効のSupabaseは、トークン無しの照合を captcha_failed で拒否する → 以前は『パスワード違い』と誤表示していた", () => {
  assert.equal(classifyReauthError({ code: "captcha_failed", status: 400 }), "captcha_failed");
  assert.notEqual(reauthErrorMessage("captcha_failed"), reauthErrorMessage("wrong_password"));
  assert.match(reauthErrorMessage("captcha_failed"), /ロボットでないことの確認/);
});
test("修正: 照合にはCAPTCHAトークンを渡す（そのまま signIn へ）", async () => {
  const m = mk({ userId: "u1", error: null });
  const r = await verifyOwnPasswordWith(m.deps, USER, "pw-secret", "tok123");
  assert.deepEqual(r, { ok: true }); assert.deepEqual(m.calls[0], ["boss@example.com", "pw-secret", "tok123"]);
});
test("エラーの分類: 誤パスワード／CAPTCHA失敗／レート制限／その他", async () => {
  const run = async (e: { code?: string; status?: number }) => { const r = await verifyOwnPasswordWith(mk({ userId: null, error: e }).deps, USER, "x", "t"); return r.ok ? "" : r.error; };
  assert.equal(await run({ code: "invalid_credentials", status: 400 }), reauthErrorMessage("wrong_password"));
  assert.equal(await run({ code: "captcha_failed", status: 400 }), reauthErrorMessage("captcha_failed"));
  assert.equal(await run({ code: "over_request_rate_limit", status: 429 }), reauthErrorMessage("rate_limited"));
  assert.equal(await run({ status: 500 }), reauthErrorMessage("unavailable"));
});
test("本人確認の省略は不可: 別のユーザーIDで照合できても通さない・成功の値が無ければ通さない・例外は失敗", async () => {
  assert.equal((await verifyOwnPasswordWith(mk({ userId: "someone-else", error: null }).deps, USER, "x", "t")).ok, false);
  assert.equal((await verifyOwnPasswordWith(mk({ userId: null, error: null }).deps, USER, "x", "t")).ok, false);
  assert.equal((await verifyOwnPasswordWith(mk(new Error("boom")).deps, USER, "x", "t")).ok, false);
  const none = mk({ userId: "u1", error: null });
  assert.equal((await verifyOwnPasswordWith(none.deps, { id: "u1", email: null }, "x", "t")).ok, false);
  assert.equal((await verifyOwnPasswordWith(none.deps, USER, "", "t")).ok, false); assert.equal(none.calls.length, 0, "メール・パスワードが無ければSupabaseを呼ばない");
});
test("ログ: パスワード・メール・トークンを出さない（固定の分類・コード・状態だけ）", async () => {
  const cases = [{ userId: null, error: { code: "invalid_credentials", status: 400 } }, { userId: "other", error: null }, new Error("pw-secret boss@example.com tok123")] as const;
  for (const c of cases) {
    const m = mk(c as never); await verifyOwnPasswordWith(m.deps, USER, "pw-secret", "tok123");
    const dump = JSON.stringify(m.logs); assert.ok(m.logs.length > 0); assert.doesNotMatch(dump, /pw-secret|boss@example|tok123/);
  }
  const src = readFileSync(new URL("../lib/admin/reauth-core.ts", import.meta.url), "utf8") + readFileSync(new URL("../lib/admin/reauth.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /console\./);
  const core = readFileSync(new URL("../lib/admin/reauth-core.ts", import.meta.url), "utf8");
  const logCalls = [...core.matchAll(/deps\.log\("reauth", (\{[^}]*\})\)/g)].map((m) => m[1]);
  assert.ok(logCalls.length >= 4); assert.match(src, /log: \(where, info\) => logError\(where, info\)/);
  for (const c of logCalls) assert.match(c, /^\{ reason: (k|"[a-z_]+")(, code: r\.error\.code, status: r\.error\.status)? \}$/, c);   // 固定の分類・コード・状態だけ
});
test("本番ではCAPTCHAトークンが無い送信をSupabaseへ流さない（fail-closed）。開発の明示bypassだけ省略可", () => {
  const fd = (t?: string) => { const f = new FormData(); if (t) f.set("cf-turnstile-response", t); return f; };
  assert.equal(requireCaptchaToken(fd(), { NODE_ENV: "production" }).ok, false);
  assert.equal(requireCaptchaToken(fd("tok"), { NODE_ENV: "production" }).ok, true);
  assert.equal(requireCaptchaToken(fd(), { NODE_ENV: "production", BOT_PROTECTION_DEV_BYPASS: "true" }).ok, false);   // 本番ではbypassを無視
});
test("配線: 照合関数はCAPTCHAトークン必須→レート制限→照合の順。両方の確認画面にTurnstile。画面の手順は変えていない", () => {
  const re = readFileSync(new URL("../lib/admin/reauth.ts", import.meta.url), "utf8");
  const order = ["requireCaptchaToken(formData)", "checkSharedRateLimit(", "signInWithPassword", "captchaToken"].map((k) => re.indexOf(k));
  assert.ok(order.every((i) => i >= 0) && order[0] < order[1] && order[1] < order[2], String(order));
  assert.match(re, /persistSession: false/);
  for (const f of ["../components/admin/send-mode-form.tsx", "../components/admin/card-required-form.tsx"]) assert.match(readFileSync(new URL(f, import.meta.url), "utf8"), /<TurnstileWidget resetKey=\{state\} \/>/);
  for (const f of ["../lib/admin/send-mode-actions.ts", "../lib/admin/card-required-actions.ts"]) { const a = readFileSync(new URL(f, import.meta.url), "utf8"); assert.match(a, /verifyOwnPassword\(user, v\.password, formData\)/); assert.ok(a.indexOf("verifyOwnPassword(") < a.indexOf("admin_"), "DBの切替より前に照合"); }
});
