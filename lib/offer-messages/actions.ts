"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { visitErrorMessage } from "@/lib/admin/visit-requests-shared";
import { OFFER_MESSAGE_MAX, isOfferMessageRows, type OfferMessageRow } from "@/lib/offer-messages/shared";

type Supa = Pick<SupabaseClient, "rpc">;
const uuid = z.string().uuid();

/** 運営: オファーの補足メッセージの一覧（確認待ち／承認済み／差し戻し）。権限はDBが確認する。 */
export async function listOfferMessages(status: "pending" | "approved" | "rejected"): Promise<{ ok: true; rows: OfferMessageRow[] } | { ok: false }> {
  const supabase = (await createClient()) as unknown as Supa;
  const { data, error } = await supabase.rpc("admin_list_offer_messages", { p_status: status });
  if (error || !isOfferMessageRows(data)) return { ok: false };
  return { ok: true, rows: data };
}

const reviewSchema = z.object({ offerId: uuid, decision: z.enum(["approve", "reject"]), text: z.string().trim().max(OFFER_MESSAGE_MAX).nullable(), conditionText: z.string().trim().max(OFFER_MESSAGE_MAX).nullable().optional(), note: z.string().trim().max(500).nullable() });
/** 運営: 承認（必要なら補足・成果条件の文面を直して表示）または差し戻し（美容師には表示しない）。確認は監査に記録される。 */
export async function reviewOfferMessage(input: z.infer<typeof reviewSchema>): Promise<{ success: true } | { success: false; error: string }> {
  const p = reviewSchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください（500字まで）。" };
  const supabase = (await createClient()) as unknown as Supa;
  const { error } = await supabase.rpc("admin_review_offer_message", { p_offer_id: p.data.offerId, p_decision: p.data.decision, p_text: p.data.decision === "approve" ? p.data.text || null : null, p_note: p.data.note || null, p_condition_text: p.data.decision === "approve" ? p.data.conditionText || null : null });
  if (error) { console.error("[reviewOfferMessage]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  revalidatePath("/admin/offer-messages");
  return { success: true };
}
