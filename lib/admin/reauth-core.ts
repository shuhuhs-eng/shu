/**
 * 本人確認（パスワード照合）の判定部分。Supabase・ネットワークに依存しない（テストで直接確認できる）。
 * ★ログに出すのは固定の分類（コード・状態）だけ。パスワード・メール・CAPTCHAトークン・Supabaseのメッセージ本文は出さない。
 */
export type ReauthResult = { ok: true } | { ok: false; error: string };
export type ReauthDeps = {
  signIn: (email: string, password: string, captchaToken: string | undefined) => Promise<{ userId: string | null; error: { code?: string; status?: number } | null }>;
  log: (where: string, info: { reason: string; code?: string; status?: number }) => void;
};
export type ReauthFailure = "wrong_password" | "captcha_failed" | "rate_limited" | "unavailable" | "mismatch" | "no_email";

const MESSAGES: Record<ReauthFailure, string> = {
  wrong_password: "パスワードが正しくありません。変更はされていません。",
  captcha_failed: "ロボットでないことの確認に失敗しました。確認の表示が完了してから、もう一度お試しください（変更はされていません）。",
  rate_limited: "本人確認の試行が多すぎます。しばらく待ってからお試しください（変更はされていません）。",
  unavailable: "本人確認ができませんでした。しばらくしてから再度お試しください（変更はされていません）。",
  mismatch: "本人確認ができませんでした。ログインし直してください（変更はされていません）。",
  no_email: "本人確認ができませんでした。ログインし直してください（変更はされていません）。",
};
export const reauthErrorMessage = (k: ReauthFailure) => MESSAGES[k];

/** Supabaseのエラーコードを分類する。CAPTCHAの失敗を「パスワード違い」と誤表示しない。 */
export function classifyReauthError(e: { code?: string; status?: number }): ReauthFailure {
  if (e.code === "captcha_failed") return "captcha_failed";
  if (e.code === "invalid_credentials") return "wrong_password";
  if (e.code === "over_request_rate_limit" || e.status === 429) return "rate_limited";
  return "unavailable";
}

export async function verifyOwnPasswordWith(deps: ReauthDeps, user: { id: string; email?: string | null }, password: string, captchaToken: string | undefined): Promise<ReauthResult> {
  if (!user.email || !password) { deps.log("reauth", { reason: "no_email_or_password" }); return { ok: false, error: MESSAGES.no_email }; }
  try {
    const r = await deps.signIn(user.email, password, captchaToken);
    if (r.error) { const k = classifyReauthError(r.error); deps.log("reauth", { reason: k, code: r.error.code, status: r.error.status }); return { ok: false, error: MESSAGES[k] }; }
    if (!r.userId || r.userId !== user.id) { deps.log("reauth", { reason: "mismatch" }); return { ok: false, error: MESSAGES.mismatch }; }   // 別のアカウントで照合できても通さない
    return { ok: true };
  } catch { deps.log("reauth", { reason: "exception" }); return { ok: false, error: MESSAGES.unavailable }; }
}
