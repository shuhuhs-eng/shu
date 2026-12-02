import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { crpc } from "@/lib/conversations/rpc";

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type OpsReportRow = {
  report_id: string; conversation_id: string; store_name: string; stylist_public_name: string; reporter_side: "stylist" | "salon";
  reason: string; detail: string | null; status: "open" | "dismissed" | "actioned"; created_at: string; conversation_status: string; message_count: number;
};
export type OpsMessage = { message_id: string; seq: number; sender_side: "stylist" | "salon"; body: string; hidden: boolean; created_at: string };
export type OpsConversation = { conversation_id: string; status: string; messages: OpsMessage[] };

/** 通報の一覧（メッセージ本文は含まれない）。 */
export const opsListReports = (s: Supabase, status: "open" | "dismissed" | "actioned" | null) => crpc<OpsReportRow[]>(s, "ops_list_conversation_reports", { p_status: status });
/** ★本文の閲覧。未対応の通報がある会話のみ・閲覧のたびに監査へ記録される（DB）。 */
export const opsReadConversation = (s: Supabase, reportId: string) => crpc<OpsConversation>(s, "ops_read_conversation", { p_report_id: reportId });
