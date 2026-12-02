"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isAdminPartyReports, isMyPartyReports, partyReportErrorMessage, type AdminPartyReport, type MyPartyReport } from "@/lib/party-reports/shared";

type Result = { success: true; detail?: unknown } | { success: false; error: string };
const uuid = z.string().uuid();
type Rpc = Pick<SupabaseClient, "rpc">;
const client = async () => (await createClient()) as unknown as Rpc;   // 0137は適用前のため型定義にまだ無い

/** 自分（美容師／サロン担当者）の確認一覧。取得に失敗したときは null（「0件」と区別する）。 */
export async function listMyPartyReports(): Promise<MyPartyReport[] | null> {
  const { data, error } = await (await client()).rpc("get_my_party_reports");
  if (error || !isMyPartyReports(data)) return null;
  return data;
}

export async function submitPartyReport(input: { caseId: string; result: string }): Promise<Result> {
  const p = z.object({ caseId: uuid, result: z.string().min(1).max(20) }).safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const { error } = await (await client()).rpc("submit_party_report", { p_case_id: p.data.caseId, p_result: p.data.result });
  if (error) { console.error("[submitPartyReport]", { code: error.code }); return { success: false, error: partyReportErrorMessage(error.message) }; }
  revalidatePath("/stylist/mypage"); revalidatePath("/salon/mypage");
  return { success: true };
}

export async function listPartyReports(filter: "open" | "attention" | "all"): Promise<{ ok: true; rows: AdminPartyReport[] } | { ok: false }> {
  const { data, error } = await (await client()).rpc("admin_party_report_list", { p_filter: filter });
  if (error || !isAdminPartyReports(data)) return { ok: false };
  return { ok: true, rows: data };
}

export async function resendPartyReport(input: { caseId: string; party: "salon" | "stylist" | null }): Promise<Result> {
  const p = z.object({ caseId: uuid, party: z.enum(["salon", "stylist"]).nullable() }).safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const { data, error } = await (await client()).rpc("admin_party_report_resend", { p_case_id: p.data.caseId, p_party: p.data.party });
  if (error) { console.error("[resendPartyReport]", { code: error.code }); return { success: false, error: partyReportErrorMessage(error.message) }; }
  revalidatePath("/admin/party-reports");
  return { success: true, detail: data };
}

export async function resolvePartyReport(input: { caseId: string; note: string }): Promise<Result> {
  const p = z.object({ caseId: uuid, note: z.string().trim().min(1).max(1000) }).safeParse(input);
  if (!p.success) return { success: false, error: "メモを入力してください。" };
  const { error } = await (await client()).rpc("admin_party_report_resolve", { p_case_id: p.data.caseId, p_note: p.data.note });
  if (error) { console.error("[resolvePartyReport]", { code: error.code }); return { success: false, error: partyReportErrorMessage(error.message) }; }
  revalidatePath("/admin/party-reports");
  return { success: true };
}

export async function finalizePartyReport(input: { caseId: string; outcome: "confirmed" | "not_billable"; note: string | null }): Promise<Result> {
  const p = z.object({ caseId: uuid, outcome: z.enum(["confirmed", "not_billable"]), note: z.string().trim().max(1000).nullable() }).safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const { error } = await (await client()).rpc("admin_party_report_finalize", { p_case_id: p.data.caseId, p_outcome: p.data.outcome, p_note: p.data.note });
  if (error) { console.error("[finalizePartyReport]", { code: error.code }); return { success: false, error: partyReportErrorMessage(error.message) }; }
  revalidatePath("/admin/party-reports");
  return { success: true };
}

/** 双方「実施済み」で一致した回答を、既存の確認記録へ反映する。反映後、運営が従来どおり「実施済み」へ進めると請求候補が作られる。 */
export async function applyVisitReports(input: { requestId: string }): Promise<Result> {
  const p = z.object({ requestId: uuid }).safeParse(input);
  if (!p.success) return { success: false, error: "入力を確認してください。" };
  const { error } = await (await client()).rpc("admin_visit_apply_reports", { p_request_id: p.data.requestId });
  if (error) { console.error("[applyVisitReports]", { code: error.code }); return { success: false, error: partyReportErrorMessage(error.message) }; }
  revalidatePath(`/admin/visit-requests/${p.data.requestId}`); revalidatePath("/admin/party-reports");
  return { success: true };
}
