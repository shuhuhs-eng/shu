/** 給与オファーの自由記入文（補足メッセージ・成果条件の文）の運営確認（0135）。画面・テストで共有。 */
export type OfferMessageRow = {
  offer_id: string; store_name: string | null; stylist_public_name: string | null; status: "pending" | "approved" | "rejected";
  pending_text: string | null; shown_text: string | null;
  /** 成果条件の文（原文／承認後に表示されている文）と成果加算額。0135の一覧RPCが返す。 */
  pending_condition?: string | null; shown_condition?: string | null; performance_addition?: number; created_at: string; reviewed_at: string | null;
};
export const OFFER_MESSAGE_STATUS_LABELS: Record<string, string> = { pending: "確認待ち", approved: "承認済み", rejected: "差し戻し（非表示）" };
export const OFFER_MESSAGE_MAX = 500;
export function isOfferMessageRows(d: unknown): d is OfferMessageRow[] {
  return Array.isArray(d) && d.every((r) => r && typeof r === "object" && typeof (r as OfferMessageRow).offer_id === "string" && typeof (r as OfferMessageRow).status === "string");
}
