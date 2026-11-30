import { z } from "zod";

/**
 * 美容師のメールアドレス変更（純粋関数）。
 * 方針: Supabase Auth の標準の変更手続き（updateUser({ email })）に任せる。
 *  ・変更が完了するまで、ログインに使うメールアドレスは変わらない（確認待ちの新しいアドレスは new_email として別に保持される）。
 *  ・利用者のID（auth.users.id）は変わらないので、プロフィール・診断結果・スカウト・採用履歴はすべてそのまま（これらは ID で結び付いている）。
 *  ・「Secure email change」（Supabase Auth の既定）が有効なら、現在のアドレスと新しいアドレスの両方の確認が済んで初めて切り替わる（第三者による乗っ取り対策）。
 */
export const emailChangeSchema = z.object({
  newEmail: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});
export const EMAIL_CHANGE_NEXT = "/stylist/account/email";
/** 確認リンクの戻り先（/auth/callback が next を同一サイト内の道だけ許可して使う）。 */
export const emailChangeRedirect = (siteUrl: string) => `${siteUrl.replace(/\/$/, "")}/auth/callback?next=${encodeURIComponent(EMAIL_CHANGE_NEXT)}`;

export type EmailChangeError = { code?: string | null; status?: number | null; message?: string | null };
/** 利用者向けの日本語。重複は、他人のアドレスの登録有無を推測させないよう「使用できない」とだけ伝える。 */
export function emailChangeErrorMessage(e: EmailChangeError): string {
  const code = e.code ?? "", msg = e.message ?? "";
  if (code === "email_exists" || code === "user_already_exists" || /already (been )?registered|already exists/i.test(msg)) return "このメールアドレスは使用できません。別のメールアドレスを入力してください。";
  if (code === "over_email_send_rate_limit" || /email rate limit/i.test(msg)) return "確認メールの送信回数の上限に達しました。しばらく（1時間ほど）おいてから、もう一度お試しください。";
  const m = /after\s+(\d+)\s+seconds?/i.exec(msg);
  if (m || code === "over_request_rate_limit" || e.status === 429) return `短時間に続けて操作されたため、制限されています。${m ? `約${m[1]}秒後に` : "しばらくしてから"}もう一度お試しください。`;
  if (code === "email_address_invalid" || code === "validation_failed") return "メールアドレスの形式が正しくありません。";
  if (code === "same_email" || /same.*email|email.*same/i.test(msg)) return "現在と同じメールアドレスです。";
  if (code === "reauthentication_needed" || code === "session_not_found" || code === "bad_jwt") return "ログインの有効期限が切れています。ログインし直してから、もう一度お試しください。";
  return "メールアドレスの変更手続きを始められませんでした。時間をおいて、もう一度お試しください。";
}
export type PendingEmail = { current: string | null; pending: string | null };
export function readEmailState(u: { email?: string | null; new_email?: string | null }): PendingEmail {
  const cur = u.email ?? null, p = u.new_email ?? null;
  return { current: cur, pending: p && p.toLowerCase() !== (cur ?? "").toLowerCase() ? p : null };
}
