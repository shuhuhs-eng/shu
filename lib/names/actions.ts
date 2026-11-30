"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/security/log";
import { nameChangeControlEnabled, storeListingControlEnabled } from "@/lib/billing/hire-flags";
import { salonCardBlockMessage } from "@/lib/billing/salon-card-gate";
import { isUuid, mapNameError, parseRequestForm, NAME_FAILED } from "@/lib/names/names";

export type NameState = { error?: string; success?: string };
type RpcResult = { data: unknown; error: { message: string; hint?: string | null } | null };
type Sb = Awaited<ReturnType<typeof createClient>>;
const callRpc = (sb: Sb, fn: string, args: object) => (sb as unknown as { rpc: (n: string, a: object) => PromiseLike<RpcResult> }).rpc.call(sb, fn, args);
const OFF = "この機能はまだ有効になっていません。";
const asObj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** 名称変更の申請（サロン側）。申請しただけでは名称は変わらない。権限・重複・現在名との照合はDB。 */
export async function requestNameChangeAction(_prev: NameState, formData: FormData): Promise<NameState> {
  if (!nameChangeControlEnabled()) return { error: OFF };
  const parsed = parseRequestForm(formData);
  if (!parsed.ok) return { error: parsed.error };
  const v = parsed.value;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "ログインし直してください。" };
  const cardBlock = await salonCardBlockMessage(supabase);
  if (cardBlock) return { error: cardBlock };
  const { data, error } = await callRpc(supabase, "salon_name_change_request", { p_target_type: v.targetType, p_organization_id: v.organizationId, p_store_id: v.storeId, p_requested_name: v.name, p_reason: v.reason, p_request_id: v.requestId });
  if (error) { logError("requestNameChange.rpc", error); return { error: mapNameError(error.message, error.hint) }; }
  const r = asObj(data);
  if (!r || r.status !== "pending") return { error: NAME_FAILED };   // DBが『申請中』を返したときだけ成功と表示する
  revalidatePath("/salon/company/names");
  return { success: r.duplicate === true ? "この申請はすでに受け付けています。" : "名称変更を申請しました。運営の確認が済むまで、名称は変わりません。結果はこの画面で確認できます。" };
}

export async function withdrawNameChangeAction(_prev: NameState, formData: FormData): Promise<NameState> {
  if (!nameChangeControlEnabled()) return { error: OFF };
  const id = formData.get("id");
  if (!isUuid(id)) return { error: "入力内容が正しくありません。画面を開き直してください。" };
  const supabase = await createClient();
  const { data, error } = await callRpc(supabase, "salon_name_change_withdraw", { p_id: id });
  if (error) { logError("withdrawNameChange.rpc", error); return { error: mapNameError(error.message, error.hint) }; }
  if (asObj(data)?.status !== "withdrawn") return { error: NAME_FAILED };
  revalidatePath("/salon/company/names");
  return { success: "申請を取り下げました。" };
}

/** 店舗ごとの掲載／掲載停止。停止はカード必須化中でも可能（DBも同じ）。掲載はカード登録・プロフィール完成が条件（DBが判定）。 */
export async function setStoreListingAction(_prev: NameState, formData: FormData): Promise<NameState> {
  if (!storeListingControlEnabled()) return { error: OFF };
  const storeId = formData.get("storeId"), to = formData.get("to");
  if (!isUuid(storeId) || (to !== "list" && to !== "unlist")) return { error: "入力内容が正しくありません。画面を開き直してください。" };
  const supabase = await createClient();
  if (to === "list") { const cardBlock = await salonCardBlockMessage(supabase); if (cardBlock) return { error: cardBlock }; }
  const { data, error } = await callRpc(supabase, "salon_store_listing_set", { p_store_id: storeId, p_listed: to === "list" });
  if (error) { logError("setStoreListing.rpc", error); return { error: mapNameError(error.message, error.hint) }; }
  const r = asObj(data);
  if (!r || r.listed !== (to === "list")) return { error: NAME_FAILED };
  revalidatePath("/salon/company");
  return { success: r.changed === false ? "すでにその状態です。" : to === "list" ? "掲載しました。" : "掲載を停止しました（プロフィールは残っています）。" };
}

/** すべての店舗の掲載を停止（法人オーナー／管理者のみ・確認画面で見せた件数と一致したときだけ）。 */
export async function stopAllListingsAction(_prev: NameState, formData: FormData): Promise<NameState> {
  if (!storeListingControlEnabled()) return { error: OFF };
  const orgId = formData.get("organizationId"), expected = Number(formData.get("expectedCount"));
  if (!isUuid(orgId) || !Number.isInteger(expected) || expected < 0) return { error: "入力内容が正しくありません。画面を開き直してください。" };
  if (formData.get("ack") !== "yes") return { error: "確認のチェックを入れてください。" };
  const supabase = await createClient();
  const { data, error } = await callRpc(supabase, "salon_stores_stop_all", { p_organization_id: orgId, p_expected_count: expected });
  if (error) { logError("stopAllListings.rpc", error); return { error: mapNameError(error.message, error.hint) }; }
  const r = asObj(data);
  if (!r || typeof r.stopped !== "number") return { error: NAME_FAILED };
  revalidatePath("/salon/company");
  return { success: r.stopped === 0 ? "掲載中の店舗はありませんでした。" : `${r.stopped}店舗の掲載を停止しました。プロフィール・履歴は残っています。店舗ごとに再掲載できます。` };
}
