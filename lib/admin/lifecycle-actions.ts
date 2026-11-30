"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { verifyOwnPassword } from "@/lib/admin/reauth";
import { logError } from "@/lib/security/log";
import { orgLifecycleControlEnabled } from "@/lib/billing/hire-flags";
import { LIFECYCLE_FAILED, mapLifecycleError, REASON_MAX } from "@/lib/org/lifecycle";

export type LifecycleState = { error?: string; success?: string };
type RpcResult = { data: unknown; error: { message: string; hint?: string | null } | null };
type Sb = Awaited<ReturnType<typeof createClient>>;
const callRpc = (sb: Sb, fn: string, args: object) => (sb as unknown as { rpc: (n: string, a: object) => PromiseLike<RpcResult> }).rpc.call(sb, fn, args);
const asObj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const OFF = "この機能はまだ有効になっていません。";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const str = (f: FormData, k: string) => (typeof f.get(k) === "string" ? (f.get(k) as string) : "");

/** 共通の入口: フラグ・入力の形式・責任者・本人確認（パスワード）。権限・理由・状態の確認はDBでも行う。 */
async function guard(formData: FormData): Promise<{ error: string } | { supabase: Sb; orgId: string; reason: string }> {
  if (!orgLifecycleControlEnabled()) return { error: OFF };
  const orgId = str(formData, "organizationId"), reason = str(formData, "reason").trim(), password = str(formData, "password");
  if (!UUID.test(orgId)) return { error: "入力内容が正しくありません。画面を開き直してください。" };
  if (reason.length < 1 || reason.length > REASON_MAX) return { error: `理由を入力してください（${REASON_MAX}文字以内）。` };
  if (password.length < 1) return { error: "本人確認のため、パスワードを入力してください。" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "ログインし直してください。" };
  if (!(await isPlatformAdmin(supabase))) return { error: "この操作は運営責任者のみ行えます。" };
  const who = await verifyOwnPassword(user, password, formData);
  if (!who.ok) return { error: who.error };
  return { supabase, orgId, reason };
}

export async function suspendOrgAction(_prev: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const g = await guard(formData); if ("error" in g) return g;
  const { data, error } = await callRpc(g.supabase, "admin_org_suspend", { p_org: g.orgId, p_reason: g.reason });
  if (error) { logError("orgSuspend.rpc", error); return { error: mapLifecycleError(error.message, error.hint) }; }
  const n = asObj(data)?.unlisted; if (typeof n !== "number") return { error: LIFECYCLE_FAILED };
  revalidatePath(`/admin/companies/${g.orgId}`); revalidatePath(`/admin/salons/${g.orgId}`);
  return { success: `利用停止しました。${n}店舗を非掲載にしました。理由・実行者は履歴に記録されています。` };
}

export async function resumeOrgAction(_prev: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const g = await guard(formData); if ("error" in g) return g;
  const { data, error } = await callRpc(g.supabase, "admin_org_resume", { p_org: g.orgId, p_reason: g.reason });
  if (error) { logError("orgResume.rpc", error); return { error: mapLifecycleError(error.message, error.hint) }; }
  if (asObj(data)?.suspended !== false) return { error: LIFECYCLE_FAILED };
  revalidatePath(`/admin/companies/${g.orgId}`); revalidatePath(`/admin/salons/${g.orgId}`);
  return { success: "利用を再開しました。店舗は自動では掲載されません。サロン側で店舗ごとに再掲載してください。" };
}

/** 完全削除。停止中・履歴なし・法人名の再入力の一致が条件（DBが最終判断）。成功したら会社一覧へ戻る。 */
export async function deleteOrgAction(_prev: LifecycleState, formData: FormData): Promise<LifecycleState> {
  const g = await guard(formData); if ("error" in g) return g;
  const confirmName = str(formData, "confirmName");
  if (confirmName.trim().length < 1) return { error: "削除する法人の名前を入力してください。" };
  const { data, error } = await callRpc(g.supabase, "admin_org_delete", { p_org: g.orgId, p_reason: g.reason, p_confirm_name: confirmName });
  if (error) { logError("orgDelete.rpc", error); return { error: mapLifecycleError(error.message, error.hint) }; }
  if (asObj(data)?.deleted !== true) return { error: LIFECYCLE_FAILED };
  revalidatePath("/admin/companies"); revalidatePath("/admin/salons");
  redirect("/admin/companies");
}
