import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inviteLinkRedirect, INVITE_NEXT_PATH, parseInviteHash } from "../lib/auth/invite-link";

const AT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig_abc-123", RT = "refreshTokenValue12345";
test("invite-link: 正しいハッシュからトークンを取り出す（recovery / invite）", () => {
  for (const ty of ["recovery", "invite"]) {
    const r = parseInviteHash(`#access_token=${AT}&refresh_token=${RT}&expires_in=3600&token_type=bearer&type=${ty}`);
    assert.ok(r.ok && r.accessToken === AT && r.refreshToken === RT);
  }
});
test("invite-link: 空・エラー・欠落・不正・別種別は拒否", () => {
  assert.deepEqual(parseInviteHash(""), { ok: false, reason: "empty" });
  assert.deepEqual(parseInviteHash("#error=access_denied&error_code=otp_expired"), { ok: false, reason: "error" });
  assert.equal(parseInviteHash(`#access_token=${AT}&type=recovery`).ok, false);
  assert.equal(parseInviteHash(`#access_token=<script>&refresh_token=${RT}&type=recovery`).ok, false);
  assert.deepEqual(parseInviteHash(`#access_token=${AT}&refresh_token=${RT}&type=signup`), { ok: false, reason: "wrong_type" });
});
test("invite-link: 戻り先は自サイトの確認ページ・次はパスワード更新", () => {
  assert.equal(inviteLinkRedirect("https://example.test/"), "https://example.test/auth/set-password");
  assert.equal(INVITE_NEXT_PATH, "/update-password");
});
test("invite-link: 発行メールは管理者のセッション付きクライアントを使わない（配線）", () => {
  const src = readFileSync("lib/admin/salon-issue-actions.ts", "utf8");
  const mailer = src.slice(src.indexOf("mailer:"), src.indexOf("issueSalonAccountAction"));
  assert.ok(/flowType: "implicit"/.test(mailer) && /persistSession: false/.test(mailer));
  assert.ok(!/supabase\.auth\.resetPasswordForEmail/.test(mailer));
  assert.ok(!/\/auth\/callback/.test(mailer));
  const gate = readFileSync("app/auth/set-password/gate.tsx", "utf8");
  assert.ok(/onClick=\{proceed\}/.test(gate) && !/useEffect/.test(gate), "開いただけでは消費しない");
});
