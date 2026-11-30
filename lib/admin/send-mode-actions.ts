"use server";

import { revalidatePath } from "next/cache";
import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { scoutLedgerEnabled } from "@/lib/billing/hire-flags";
import { logError } from "@/lib/security/log";
import { mapSetError, parseSetForm, SET_FAILED } from "@/lib/scouts/send-mode";

export type SendModeState = { error?: string; success?: string };

/**
 * スカウト送信方式の切替（責任者のみ）。★本人認証: ログイン中の責任者本人のパスワードを、その場で確認する（セッションを作らない別クライアントで照合）。
 * 手順: フラグ → 責任者か → 入力の形式 → パスワード照合 → DBの切替（DBが責任者・状態の一致・理由を再確認。確認画面で見せた状態と違えば拒否）。
 * ★パスワードは保存・ログ出力しない。DBのエラー文はそのまま画面に出さない。
 */
export async function setSendModeAction(_prev: SendModeState, formData: FormData): Promise<SendModeState> {
  if (!scoutLedgerEnabled()) return { error: "この機能はまだ有効になっていません。" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return { error: "ログインし直してください。" };
  if (!(await isPlatformAdmin(supabase))) return { error: "この操作は責任者のみ行えます。" };
  const parsed = parseSetForm(formData);
  if (!parsed.ok) return { error: parsed.error };
  const v = parsed.value;
  try {
    const verifier = createStatelessClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { data, error } = await verifier.auth.signInWithPassword({ email: user.email, password: v.password });
    if (error || data.user?.id !== user.id) return { error: "パスワードが正しくありません。方式は変更されていません。" };
  } catch (e) { logError("setSendMode.reauth", e); return { error: "本人確認ができませんでした。方式は変更されていません。" }; }
  const rpc = (supabase as unknown as { rpc: (n: string, a: object) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc;
  const { data, error } = await rpc.call(supabase, "admin_scout_set_send_mode_v2", { p_mode: v.to, p_expected_mode: v.expectedMode, p_expected_epoch: v.expectedEpoch, p_reason: v.reason });
  if (error) { logError("setSendMode.rpc", error); return { error: mapSetError(error.message) }; }
  const r = data as { changed?: boolean; mode?: string } | null;
  // DBが変更したと返し、返ってきた方式が指定と一致したときだけ成功と表示する。
  if (!r || r.mode !== v.to) return { error: SET_FAILED };
  revalidatePath("/admin/scout-ledger");
  return { success: r.changed === false ? "すでにその方式です（変更はありません）。" : "送信方式を変更しました。変更履歴に記録されています。" };
}
