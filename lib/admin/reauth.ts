import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { requireCaptchaToken, CAPTCHA_REQUIRED_MESSAGE } from "@/lib/security/bot-protection";
import { checkSharedRateLimit } from "@/lib/rate-limit/shared-rate-limiter";
import { logError } from "@/lib/security/log";
import { reauthErrorMessage, type ReauthDeps, type ReauthResult, verifyOwnPasswordWith } from "@/lib/admin/reauth-core";

/**
 * 責任者本人の確認: ログイン中のユーザー本人のパスワードを、その場で照合する。
 * ★本番のSupabaseはAuth CAPTCHAが有効（通常ログインと同じ）。照合も同じTurnstileのトークンを captchaToken として渡す（省略しない・迂回しない）。
 * ★保存しない別クライアントで行い、現在のセッションには触れない。パスワード・トークンはログに出さない。
 * ★総当たりの抑止: ユーザー単位（10分10回）の共有レート制限。
 */
export async function verifyOwnPassword(user: { id: string; email?: string | null }, password: string, formData: FormData): Promise<ReauthResult> {
  const captcha = requireCaptchaToken(formData);
  if (!captcha.ok) return { ok: false, error: CAPTCHA_REQUIRED_MESSAGE };
  const limit = await checkSharedRateLimit(`reauth:user:${user.id}`, 10, 10 * 60 * 1000);
  if (!limit.allowed) return { ok: false, error: reauthErrorMessage("rate_limited") };
  const deps: ReauthDeps = {
    signIn: async (email, pw, captchaToken) => {
      const verifier = createStatelessClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const { data, error } = await verifier.auth.signInWithPassword({ email, password: pw, options: { captchaToken } });
      return { userId: data?.user?.id ?? null, error: error ? { code: error.code, status: error.status } : null };
    },
    log: (where, info) => logError(where, info),
  };
  return verifyOwnPasswordWith(deps, user, password, captcha.captchaToken);
}
