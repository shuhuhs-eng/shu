"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { RECRUITING_PAUSED_MESSAGE, isRecruitingPausedError } from "@/lib/contracts/recruiting-access";
import { logError } from "@/lib/security/log";
import { isInterestKind, isMissingRpcError, type InterestKind } from "@/lib/interests/kinds";
import { isInvalidVisitPreferencesError, parseVisitPreferences, visitPreferencesDbErrorMessage } from "@/lib/interests/visit-preferences";

const GENERIC_ERROR = "送信できませんでした。もう一度お試しください";
const TRIAL_UNAVAILABLE = "体験入店の希望は、現在準備中です。しばらくしてからお試しください";

const storeIdSchema = z.string().uuid();

/**
 * 店舗単位「見学を希望したい」の送信・取消（Phase 6）。set_store_interest()
 * のみを呼ぶ。storeIdは呼び出し元（URLのparams.storeId）が明示的に渡す値で、
 * salon_user_idは一切渡さない。権限検証（stylist role・PUBLIC店舗）はRPC内。
 */
export async function setStoreInterestAction(
  storeId: string,
  kind: InterestKind,
  interested: boolean,
  /** 0139: 見学・体験勤務を新規に送るときの希望日時（datetime-local・日本時間）。この2種類の送信では必須。 */
  preferredSlots?: string[],
): Promise<{ success: true } | { success: false; error: string }> {
  const parsedStoreId = storeIdSchema.safeParse(storeId);
  if (!parsedStoreId.success || !isInterestKind(kind)) {
    return { success: false, error: GENERIC_ERROR };
  }

  const supabase = await createClient();

  // 見学・体験勤務の新規送信は、希望日時と一緒に1つのRPCで保存する。
  // 日時の保存に失敗したときに日時なしの希望だけが成功しないよう、旧RPCへは戻さない。
  if (interested && (kind === "visit" || kind === "trial")) {
    const slots = parseVisitPreferences(Array.isArray(preferredSlots) ? preferredSlots : []);
    if (!slots.ok) return { success: false, error: slots.error };
    const { error: prefError } = await supabase.rpc("send_store_interest_with_visit_preferences", {
      p_store_id: parsedStoreId.data,
      p_kind: kind,
      p_slots: slots.slots,
    });
    if (prefError) {
      logError("setStoreInterestAction:visit_preferences", prefError);
      if (isRecruitingPausedError(prefError.message)) return { success: false, error: RECRUITING_PAUSED_MESSAGE };
      if (isInvalidVisitPreferencesError(prefError)) return { success: false, error: visitPreferencesDbErrorMessage(prefError) };
      return { success: false, error: GENERIC_ERROR };
    }
    revalidatePath(`/stylist/salons/${parsedStoreId.data}`);
    revalidatePath(`/salon/stores/${parsedStoreId.data}/interests`);
    return { success: true };
  }

  let { error } = await supabase.rpc("set_store_interest_v2", {
    p_store_id: parsedStoreId.data,
    p_kind: kind,
    p_interested: interested,
  });

  // DB未適用（0095より前）: 見学の取消は旧RPCで行える（新規送信は上の希望日時つきRPCのみ）。体験入店は見学へ読み替えない。
  if (error && isMissingRpcError(error)) {
    if (kind !== "visit") {
      return { success: false, error: TRIAL_UNAVAILABLE };
    }
    ({ error } = await supabase.rpc("set_store_interest", {
      p_store_id: parsedStoreId.data,
      p_interested: interested,
    }));
  }

  if (error) {
    logError("setStoreInterestAction", error);
    // 新規送信のみ停止中の店舗には送れない（取消は店舗の状態に関係なく可能）。
    if (isRecruitingPausedError(error.message)) {
      return { success: false, error: RECRUITING_PAUSED_MESSAGE };
    }
    return { success: false, error: GENERIC_ERROR };
  }

  revalidatePath(`/stylist/salons/${parsedStoreId.data}`);
  revalidatePath(`/salon/stores/${parsedStoreId.data}/interests`);
  return { success: true };
}
