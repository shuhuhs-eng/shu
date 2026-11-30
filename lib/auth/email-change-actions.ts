"use server";

import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { verifyOwnPassword } from "@/lib/admin/reauth";
import { checkSharedRateLimit } from "@/lib/rate-limit/shared-rate-limiter";
import { getSiteUrl } from "@/lib/site-url";
import { logError } from "@/lib/security/log";
import type { AuthActionState } from "@/lib/auth/types";
import { emailChangeErrorMessage, emailChangeRedirect, emailChangeSchema } from "@/lib/auth/email-change";

/**
 * 美容師のメールアドレス変更の開始。
 *  ① ログイン中の本人であること（美容師のアカウント）→ ② 現在のパスワードで本人確認（Turnstile付き・総当たりの制限あり）
 *  → ③ 変更の依頼（確認メールが送られる。認証が済むまで現在のアドレスのまま）。
 * ★パスワード・メールアドレス・トークンはログに出さない。変更は ID を変えないので、プロフィール・診断・スカウト・採用履歴はそのまま。
 */
export async function requestEmailChangeAction(_prev: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const parsed = emailChangeSchema.safeParse({ newEmail: formData.get("newEmail"), password: formData.get("password") });
  if (!parsed.success) return { error: "新しいメールアドレスと現在のパスワードを入力してください。" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "ログインの有効期限が切れています。ログインし直してください。" };
  if (!(await hasCompletedRole(supabase as never, user.id, "stylist"))) return { error: "この操作は美容師のアカウントのみ行えます。" };
  if ((user.email ?? "").toLowerCase() === parsed.data.newEmail) return { error: "現在と同じメールアドレスです。" };

  // 変更の依頼そのものの回数制限（確認メールの連続送信・他人宛ての乱発を防ぐ）。パスワードの総当たりは verifyOwnPassword 側でも制限。
  const limit = await checkSharedRateLimit(`email-change:user:${user.id}`, 5, 60 * 60 * 1000);
  if (!limit.allowed) return { error: "変更の依頼が多すぎます。1時間ほどおいてから、もう一度お試しください。" };

  const who = await verifyOwnPassword(user, parsed.data.password, formData);
  if (!who.ok) return { error: who.error };

  const { error } = await supabase.auth.updateUser({ email: parsed.data.newEmail }, { emailRedirectTo: emailChangeRedirect(getSiteUrl()) });
  if (error) {
    logError("email-change", { code: error.code });   // 本文（メールを含み得る）は出さない
    return { error: emailChangeErrorMessage(error) };
  }
  return { success: "確認メールを送りました。新しいメールアドレス（および現在のメールアドレス）に届くリンクを開いて、確認を完了してください。確認が完了するまで、ログインは現在のメールアドレスのままです。" };
}
