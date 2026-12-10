"use server";

import { isShampooStyle } from "@/lib/profile/shampoo";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStoreDiagnosisReady } from "@/lib/salon/store-diagnosis";
import { missingForPublish, publishMissingMessage } from "@/lib/salon/store-publish";
import { salonStoreProfileFormSchema } from "@/lib/validation/salon-store-profile";
import type { AuthActionState } from "@/lib/auth/types";
import { logError } from "@/lib/security/log";
import { resolveStoredSpecialties } from "@/lib/salon/preserve-specialties";
import { saveStoreProfile } from "@/lib/salon/store-profile-save";
import { salonCardBlockMessage } from "@/lib/billing/salon-card-gate";
import { nameChangeControlEnabled } from "@/lib/billing/hire-flags";

/**
 * 店舗単位プロフィール保存（法人・複数店舗対応 Phase 3B）。
 * lib/salon/actions.ts の saveSalonProfileAction と対称構造だが、
 * 書き込み先はsave_salon_store_profile() RPC（0030）。
 *
 * ・ 第1引数storeIdはuseActionStateの<form action>にbind()で束縛して渡す
 *   （components/stylist-salons/favorite-salon-button.tsx等と同じ既存パターン）。
 * ・ avatar_path / instagram_handle はsalon_store_profilesに無い列のため
 *   このActionでは扱わない（avatar・写真・外部リンクは引き続きuser_id単位の
 *   既存機能のまま、Phase 3Bの対象外）。
 * ・ RPC側でis_store_accessible(storeId)を確認するため、ここでは所有権の
 *   再チェックを行わない（権限ロジックの複製をしない）。
 */
export async function saveSalonStoreProfileAction(
  storeId: string,
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  // 名称変更の申請制（0126）が有効なときは、画面から送られた店舗名を使わない（店舗の登録名のまま。DBも名称を変更しない）。
  let salonName: FormDataEntryValue | null = formData.get("salonName");
  if (nameChangeControlEnabled()) {
    const sb = await createClient();
    const { data: st, error: stErr } = await sb.from("salon_stores").select("store_name").eq("id", storeId).maybeSingle();
    if (stErr || !st) { logError("saveSalonStoreProfile.storeName", stErr); return { error: "保存に失敗しました。しばらくしてから再度お試しください。" }; }
    salonName = Array.from(st.store_name).slice(0, 60).join("");
  }
  const raw = {
    salonName,
    prefecture: formData.get("prefecture"),
    city: formData.get("city"),
    streetAddress: formData.get("streetAddress"),
    employeeSizeCode: formData.get("employeeSizeCode"),
    targetSpecialties: [], // 得意技術は画面から外した。保存直前にDBの現在値を読み直す（下記）。
    bio: formData.get("bio"),
    visibility: formData.get("visibility"),
    hotpepperUrl: formData.get("hotpepperUrl"),
    expectedRevision: formData.get("expectedRevision") || null,
    introDisplay: formData.get("introDisplay") || "keep",
  };

  const shampooStyle = formData.get("shampooStyle");
  if (!isShampooStyle(shampooStyle)) return { error: "入力内容をご確認ください。", fieldErrors: { shampooStyle: ["シャンプー台を選択してください"] } };
  const parsed = salonStoreProfileFormSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      error: "入力内容をご確認ください。",
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    };
  }

  // 公開で保存するときの必須6項目。足りなければ、具体的な項目名を返す（DBの公開条件と同じ。非公開は途中保存できる）。
  const diagnosisReady = parsed.data.visibility === "PUBLIC" ? await getStoreDiagnosisReady(await createClient(), storeId) : null;
  const missing = missingForPublish({ ...parsed.data, visibility: parsed.data.visibility }, { diagnosisReady });
  if (missing.length > 0) {
    return {
      error: publishMissingMessage(missing),
      fieldErrors: Object.fromEntries(missing.map((m) => [m.key, ["公開には入力が必要です"]])) as Record<string, string[]>,
    };
  }

  const supabase = await createClient();
  const cardBlock = await salonCardBlockMessage(supabase);
  if (cardBlock) return { error: cardBlock };
  const stored = await resolveStoredSpecialties(() =>
    supabase.from("salon_store_profiles").select("target_specialties").eq("store_id", storeId).maybeSingle(),
  );
  if (!stored.ok) return { error: "保存に失敗しました。しばらくしてから再度お試しください。" };
  const result = await saveStoreProfile(
    { rpc: (fn, args) => supabase.rpc(fn as never, args as never) as never, log: (where, error) => logError(where, error) },
    storeId,
    { ...parsed.data, shampooStyle, targetSpecialties: stored.value as typeof parsed.data.targetSpecialties },
  );
  // 保存に失敗した（または結果を確認できない）ときは、成功を表示しない。
  if (!result.success) return { error: result.error };

  revalidatePath(`/salon/stores/${storeId}/profile`);
  revalidatePath(`/salon/stores/${storeId}`);

  return { success: "店舗プロフィールを保存しました。" };
}
