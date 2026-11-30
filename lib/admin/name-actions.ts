"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { verifyOwnPassword } from "@/lib/admin/reauth";
import { logError } from "@/lib/security/log";
import { nameChangeControlEnabled } from "@/lib/billing/hire-flags";
import { isUuid, mapNameError, NAME_FAILED, NOTE_MAX, validateName, validateReason } from "@/lib/names/names";

export type AdminNameState = { error?: string; success?: string };
type RpcResult = { data: unknown; error: { message: string; hint?: string | null } | null };
type Sb = Awaited<ReturnType<typeof createClient>>;
const callRpc = (sb: Sb, fn: string, args: object) => (sb as unknown as { rpc: (n: string, a: object) => PromiseLike<RpcResult> }).rpc.call(sb, fn, args);
const asObj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const OFF = "この機能はまだ有効になっていません。";

/** 申請の承認／却下（運営責任者・承認済みの運営担当者）。権限はDB（is_admin_operator）。却下は理由が必須。承認時にだけ名称が変わる。 */
export async function decideNameChangeAction(_prev: AdminNameState, formData: FormData): Promise<AdminNameState> {
  if (!nameChangeControlEnabled()) return { error: OFF };
  const id = formData.get("id"), decision = formData.get("decision");
  const note = typeof formData.get("note") === "string" ? (formData.get("note") as string).trim() : "";
  if (!isUuid(id) || (decision !== "approve" && decision !== "reject")) return { error: "入力内容が正しくありません。画面を開き直してください。" };
  if (note.length > NOTE_MAX) return { error: `メモは${NOTE_MAX}文字以内で入力してください。` };
  if (decision === "reject" && note.length < 1) return { error: "却下する場合は、理由を入力してください。" };
  const supabase = await createClient();
  const { data, error } = await callRpc(supabase, "admin_name_change_decide", { p_id: id, p_decision: decision, p_note: note });
  if (error) { logError("decideNameChange.rpc", error); return { error: mapNameError(error.message, error.hint) }; }
  const r = asObj(data);
  if (!r || r.status !== (decision === "approve" ? "approved" : "rejected")) return { error: NAME_FAILED };
  revalidatePath("/admin/name-changes");
  return { success: decision === "approve" ? "承認しました。名称を変更し、履歴に記録しました。" : "却下しました。理由は申請者の画面に表示されます。" };
}

/** 責任者による直接変更。本人のパスワード確認・理由が必須。画面で見せた現在の名称と違えばDBが拒否する。申請中の対象は先に申請を処理する。 */
export async function directRenameAction(_prev: AdminNameState, formData: FormData): Promise<AdminNameState> {
  if (!nameChangeControlEnabled()) return { error: OFF };
  const type = formData.get("targetType"), orgId = formData.get("organizationId"), storeIdRaw = formData.get("storeId");
  const storeId = type === "store" ? storeIdRaw : null;
  const expected = typeof formData.get("expectedName") === "string" ? (formData.get("expectedName") as string) : "";
  const password = typeof formData.get("password") === "string" ? (formData.get("password") as string) : "";
  if ((type !== "organization" && type !== "store") || !isUuid(orgId) || (type === "store" && !isUuid(storeId)) || expected.length < 1) return { error: "入力内容が正しくありません。画面を開き直してください。" };
  const n = validateName(typeof formData.get("newName") === "string" ? (formData.get("newName") as string) : ""); if (!n.ok) return n;
  const r = validateReason(typeof formData.get("reason") === "string" ? (formData.get("reason") as string) : ""); if (!r.ok) return r;
  if (password.length < 1) return { error: "本人確認のため、パスワードを入力してください。" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "ログインし直してください。" };
  if (!(await isPlatformAdmin(supabase))) return { error: "この操作は責任者のみ行えます。" };
  const who = await verifyOwnPassword(user, password, formData);
  if (!who.ok) return { error: who.error };
  const { data, error } = await callRpc(supabase, "admin_rename_direct", { p_target_type: type, p_organization_id: orgId, p_store_id: storeId, p_new_name: n.name, p_reason: r.reason, p_expected_name: expected });
  if (error) { logError("directRename.rpc", error); return { error: mapNameError(error.message, error.hint) }; }
  if (typeof asObj(data)?.history_id !== "string") return { error: NAME_FAILED };
  revalidatePath(`/admin/companies/${orgId}`); revalidatePath(`/admin/salons/${orgId}`);
  return { success: "名称を変更しました。変更前後・理由・実行者が履歴に記録されています。" };
}
