"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { visitErrorMessage } from "@/lib/admin/visit-requests-shared";
import { isMissingFunctionError } from "@/lib/admin/operations";

type Result = { success: true; id?: string } | { success: false; error: string };

const uuid = z.string().uuid();

export async function claimVisitRequest(input: { sourceKind: "scout_reply" | "direct_interest"; sourceId: string }): Promise<Result> {
  const p = z.object({ sourceKind: z.enum(["scout_reply", "direct_interest"]), sourceId: uuid }).safeParse(input);
  if (!p.success) return { success: false, error: "不正なリクエストです。" };
  const supabase = (await createClient()) as unknown as Pick<SupabaseClient, "rpc">;   // 0087は未適用のため型定義にまだ無い
  const { data, error } = await supabase.rpc("admin_claim_visit_request", { p_source_kind: p.data.sourceKind, p_source_id: p.data.sourceId });
  if (error) { console.error("[claimVisitRequest]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  revalidatePath("/admin/visit-requests");
  return { success: true, id: typeof data === "string" ? data : undefined };
}

const updateSchema = z.object({
  id: uuid, status: z.enum(["received", "reviewing", "scheduling", "scheduled", "post_visit_check", "attended", "closed"]),
  expectedUpdatedAt: z.string().min(1), scheduledOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  note: z.string().max(2000).nullable(), closedReason: z.enum(["not_held", "declined", "duplicate", "cancelled", "other"]).nullable(), mergedInto: uuid.nullable(),
});
export async function updateVisitRequest(input: z.infer<typeof updateSchema>): Promise<Result> {
  const p = updateSchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const supabase = (await createClient()) as unknown as Pick<SupabaseClient, "rpc">;   // 0087は未適用のため型定義にまだ無い
  const { error } = await supabase.rpc("admin_update_visit_request", {
    p_id: p.data.id, p_status: p.data.status, p_expected_updated_at: p.data.expectedUpdatedAt, p_scheduled_on: p.data.scheduledOn,
    p_internal_note: p.data.note, p_closed_reason: p.data.closedReason, p_merged_into: p.data.mergedInto,
  });
  if (error) { console.error("[updateVisitRequest]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  revalidatePath("/admin/visit-requests"); revalidatePath(`/admin/visit-requests/${p.data.id}`);
  return { success: true };
}

const confirmSchema = z.object({ requestId: uuid, party: z.enum(["salon", "stylist"]), result: z.enum(["held", "not_held"]), channel: z.enum(["message", "phone", "other"]), note: z.string().max(1000).nullable() });
export async function recordVisitConfirmation(input: z.infer<typeof confirmSchema>): Promise<Result> {
  const p = confirmSchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const supabase = (await createClient()) as unknown as Pick<SupabaseClient, "rpc">;   // 0087は未適用のため型定義にまだ無い
  const { error } = await supabase.rpc("admin_record_visit_confirmation", { p_request_id: p.data.requestId, p_party: p.data.party, p_result: p.data.result, p_channel: p.data.channel, p_note: p.data.note });
  if (error) { console.error("[recordVisitConfirmation]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  revalidatePath(`/admin/visit-requests/${p.data.requestId}`); revalidatePath("/admin/visit-requests");
  return { success: true };
}

const assignSchema = z.object({ id: uuid, adminId: uuid.nullable(), expectedUpdatedAt: z.string().min(1) });
export async function assignVisitRequest(input: z.infer<typeof assignSchema>): Promise<Result> {
  const p = assignSchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const supabase = (await createClient()) as unknown as Pick<SupabaseClient, "rpc">;   // 0087は未適用のため型定義にまだ無い
  const { error } = await supabase.rpc("admin_assign_visit_request", { p_id: p.data.id, p_admin: p.data.adminId, p_expected_updated_at: p.data.expectedUpdatedAt });
  if (error) { console.error("[assignVisitRequest]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  revalidatePath("/admin/visit-requests"); revalidatePath(`/admin/visit-requests/${p.data.id}`);
  return { success: true };
}

const threadSchema = z.object({ requestId: uuid, visitRequestId: uuid, audience: z.enum(["stylist", "salon"]), subject: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(4000) });
/** 受付案件から連絡を作る。宛先（美容師・店舗・会社）は案件からDBが確定する。ここでは案件IDと宛先の種類だけを渡し、任意の宛先IDは受け取らない。 */
export async function createVisitThread(input: z.infer<typeof threadSchema>): Promise<Result> {
  const p = threadSchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください（件名120字・本文4000字まで）。" };
  const supabase = (await createClient()) as unknown as Pick<SupabaseClient, "rpc">;
  const { data, error } = await supabase.rpc("admin_create_visit_thread", { p_request_id: p.data.requestId, p_visit_request_id: p.data.visitRequestId, p_audience: p.data.audience, p_subject: p.data.subject, p_body: p.data.body });
  if (error) { console.error("[createVisitThread]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  revalidatePath("/admin/messages"); revalidatePath(`/admin/visit-requests/${p.data.visitRequestId}`);
  return { success: true, id: typeof data === "string" ? data : undefined };
}

// ===== 0135: 運営を介した三者間の調整（サロンへの連絡・回答の記録・日程候補・確定時刻・双方への連絡）=====
const rpcOf = async () => (await createClient()) as unknown as Pick<SupabaseClient, "rpc">;
const done = (id: string) => { revalidatePath("/admin/visit-requests"); revalidatePath(`/admin/visit-requests/${id}`); revalidatePath("/admin"); revalidatePath("/admin/messages"); };

const forwardSchema = z.object({ requestId: uuid, visitRequestId: uuid, subject: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(4000) });
/** 希望の内容を確認したあと、サロンへ連絡する（運営連絡のスレッドが作られ、サロンに表示される。送信IDが同じなら二重に送らない）。 */
export async function forwardVisitToSalon(input: z.infer<typeof forwardSchema>): Promise<Result> {
  const p = forwardSchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください（件名120字・本文4000字まで）。" };
  const { data, error } = await (await rpcOf()).rpc("admin_visit_forward_to_salon", { p_rid: p.data.requestId, p_visit_request_id: p.data.visitRequestId, p_subject: p.data.subject, p_body: p.data.body });
  if (error) { console.error("[forwardVisitToSalon]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  done(p.data.visitRequestId);
  return { success: true, id: typeof data === "string" ? data : undefined };
}

const responseSchema = z.object({ visitRequestId: uuid, response: z.enum(["accepted", "declined", "adjusting"]), note: z.string().trim().max(1000).nullable() });
/** サロンからの回答（運営が受け取った内容）を記録する。 */
export async function recordSalonResponse(input: z.infer<typeof responseSchema>): Promise<Result> {
  const p = responseSchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const { error } = await (await rpcOf()).rpc("admin_visit_record_salon_response", { p_visit_request_id: p.data.visitRequestId, p_response: p.data.response, p_note: p.data.note || null });
  if (error) { console.error("[recordSalonResponse]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  done(p.data.visitRequestId);
  return { success: true };
}

const slotsSchema = z.object({ visitRequestId: uuid, party: z.enum(["stylist", "salon"]), slots: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)).max(5), note: z.string().trim().max(500).nullable() });
/** 相手ごとの日程候補を記録する（入力は日本時間。相手ごとに入れ替え、最大5件）。 */
export async function recordVisitSlots(input: z.infer<typeof slotsSchema>): Promise<Result> {
  const p = slotsSchema.safeParse(input);
  if (!p.success) return { success: false, error: "日程候補を確認してください（最大5件）。" };
  const { error } = await (await rpcOf()).rpc("admin_visit_record_slots", { p_visit_request_id: p.data.visitRequestId, p_party: p.data.party, p_slots: p.data.slots.map((s) => `${s}:00+09:00`), p_note: p.data.note || null });
  if (error) { console.error("[recordVisitSlots]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  done(p.data.visitRequestId);
  return { success: true };
}

// ===== 0138: 候補日時の提示（運営が送信前に選ぶ） =====
type SlotOption = { id: string; starts_at: string; note: string | null };
const partySlotsSchema = z.object({ visitRequestId: uuid, party: z.enum(["stylist", "salon"]) });
/** 受付案件・相手(party)の登録済み候補（id付き）を一覧する（候補選択UIがidを取得するため。0138未適用のDBでは空配列）。 */
export async function listVisitSlotsForParty(input: z.infer<typeof partySlotsSchema>): Promise<{ success: true; slots: SlotOption[] } | { success: false; error: string }> {
  const p = partySlotsSchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const { data, error } = await (await rpcOf()).rpc("admin_list_visit_slots_for_party", { p_visit_request_id: p.data.visitRequestId, p_party: p.data.party });
  if (error) {
    if (isMissingFunctionError(error)) return { success: true, slots: [] };   // 0138未適用
    console.error("[listVisitSlotsForParty]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) };
  }
  return { success: true, slots: Array.isArray(data) ? (data as SlotOption[]) : [] };
}

const setSelectionSchema = z.object({ visitRequestId: uuid, party: z.enum(["stylist", "salon"]), slotIds: z.array(uuid).max(5) });
/** 次にこのparty（相手）へ連絡を送るときに提示する候補を選ぶ（既存の選択を全て入れ替え）。実際の提示は、次の連絡送信時に消費される。 */
export async function setVisitSlotSelection(input: z.infer<typeof setSelectionSchema>): Promise<Result> {
  const p = setSelectionSchema.safeParse(input);
  if (!p.success) return { success: false, error: "候補の選択を確認してください。" };
  const { error } = await (await rpcOf()).rpc("admin_set_visit_slot_selection", { p_visit_request_id: p.data.visitRequestId, p_party: p.data.party, p_slot_ids: p.data.slotIds });
  if (error) { console.error("[setVisitSlotSelection]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  return { success: true };
}

const timeSchema = z.object({ visitRequestId: uuid, time: z.string().regex(/^\d{2}:\d{2}$/) });
/** 確定する時刻（日付は「状態を更新する」で確定する）。 */
export async function setVisitTime(input: z.infer<typeof timeSchema>): Promise<Result> {
  const p = timeSchema.safeParse(input);
  if (!p.success) return { success: false, error: "時刻を入力してください。" };
  const { error } = await (await rpcOf()).rpc("admin_visit_set_time", { p_visit_request_id: p.data.visitRequestId, p_time: p.data.time });
  if (error) { console.error("[setVisitTime]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  done(p.data.visitRequestId);
  return { success: true };
}

const notifySchema = z.object({ visitRequestId: uuid, ridStylist: uuid, ridSalon: uuid, subject: z.string().trim().min(1).max(120), bodyStylist: z.string().trim().min(1).max(4000), bodySalon: z.string().trim().min(1).max(4000) });
/** 日時の確定後、美容師・サロンの双方へ連絡する（送信IDが同じなら二重に送らない）。 */
export async function notifyVisitSchedule(input: z.infer<typeof notifySchema>): Promise<Result> {
  const p = notifySchema.safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください（件名120字・本文4000字まで）。" };
  const { error } = await (await rpcOf()).rpc("admin_visit_notify_schedule", { p_visit_request_id: p.data.visitRequestId, p_rid_stylist: p.data.ridStylist, p_rid_salon: p.data.ridSalon, p_subject: p.data.subject, p_body_stylist: p.data.bodyStylist, p_body_salon: p.data.bodySalon });
  if (error) { console.error("[notifyVisitSchedule]", { code: error.code }); return { success: false, error: visitErrorMessage(error.message) }; }
  done(p.data.visitRequestId);
  return { success: true };
}

const scheduleSchema = z.object({
  visitRequestId: uuid, expectedUpdatedAt: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/),
  ridStylist: uuid, ridSalon: uuid,
});

export async function confirmVisitSchedule(input: z.infer<typeof scheduleSchema>): Promise<Result> {
  const p = scheduleSchema.safeParse(input);
  if (!p.success) return { success: false, error: "確定する日付と時刻を入力してください。" };
  const { error } = await (await rpcOf()).rpc("admin_confirm_visit_schedule", {
    p_id: p.data.visitRequestId,
    p_expected_updated_at: p.data.expectedUpdatedAt,
    p_date: p.data.date, p_time: p.data.time,
    p_rid_stylist: p.data.ridStylist, p_rid_salon: p.data.ridSalon,
  });
  if (error) {
    if (error.message.includes("schedule must be in the future")) return { success: false, error: "将来の日付と時刻を指定してください。" };
    if (error.message.includes("schedule already notified") || error.message.includes("stale visit request")) {
      return { success: false, error: "受付の状態が変わりました。画面を開き直して確認してください。" };
    }
    return { success: false, error: visitErrorMessage(error.message) };
  }
  done(p.data.visitRequestId);
  return { success: true };
}
