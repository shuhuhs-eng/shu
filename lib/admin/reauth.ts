import { createClient as createStatelessClient, type SupabaseClient } from "@supabase/supabase-js";
import { logError } from "@/lib/security/log";

/**
 * 責任者本人の確認: ログイン中のユーザー本人のパスワードを、その場で照合する（保存しない別クライアントで行い、現在のセッションには触れない）。
 * ★パスワードはログに出さない。照合できたユーザーIDが、ログイン中のユーザーと同じときだけ true。
 */
export async function verifyOwnPassword(user: { id: string; email?: string | null }, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!user.email || !password) return { ok: false, error: "本人確認ができませんでした。変更はされていません。" };
  try {
    const verifier: SupabaseClient = createStatelessClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data, error } = await verifier.auth.signInWithPassword({ email: user.email, password });
    if (error || data.user?.id !== user.id) return { ok: false, error: "パスワードが正しくありません。変更はされていません。" };
    return { ok: true };
  } catch (e) { logError("reauth", e); return { ok: false, error: "本人確認ができませんでした。変更はされていません。" }; }
}
