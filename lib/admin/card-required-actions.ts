"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { verifyOwnPassword } from "@/lib/admin/reauth";
import { cardRequiredControlEnabled } from "@/lib/billing/hire-flags";
import { CARD_SET_FAILED, mapCardError, parseCardForm } from "@/lib/billing/card-required";
import { logError } from "@/lib/security/log";

export type CardRequiredState = { error?: string; success?: string };

/**
 * サロンのカード必須化 ON/OFF（責任者のみ）。手順: フラグ → 責任者か → 入力の形式 → 本人のパスワード照合 → DBの切替（DBが責任者・現在値の一致・影響の数の一致・理由を再確認）。
 * ★変更するのは salon_card_required だけ。採用料の自動請求は触らない（DB側でも、前後で値が変わっていれば全体を取り消す）。
 */
export async function setCardRequiredAction(_prev: CardRequiredState, formData: FormData): Promise<CardRequiredState> {
  if (!cardRequiredControlEnabled()) return { error: "この機能はまだ有効になっていません。" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "ログインし直してください。" };
  if (!(await isPlatformAdmin(supabase))) return { error: "この操作は責任者のみ行えます。" };
  const parsed = parseCardForm(formData);
  if (!parsed.ok) return { error: parsed.error };
  const v = parsed.value;
  const who = await verifyOwnPassword(user, v.password, formData);
  if (!who.ok) return { error: who.error };
  const rpc = (supabase as unknown as { rpc: (n: string, a: object) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc;
  const { data, error } = await rpc.call(supabase, "admin_salon_card_required_set", { p_value: v.to, p_expected: v.expectedRequired, p_expected_missing: v.to ? v.expectedMissing : 0, p_reason: v.reason });
  if (error) { logError("setCardRequired.rpc", error); return { error: mapCardError(error.message) }; }
  const r = data as { changed?: boolean; required?: boolean } | null;
  if (!r || r.required !== v.to) return { error: CARD_SET_FAILED };   // DBが返した値が指定と一致したときだけ成功と表示する
  revalidatePath("/admin/card-required");
  return { success: r.changed === false ? "すでにその設定です（変更はありません）。" : `カード必須化を${v.to ? "ONにしました" : "OFFにしました"}。変更履歴に記録されています。` };
}
