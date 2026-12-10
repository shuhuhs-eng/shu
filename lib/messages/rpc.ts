import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isUuid, mapMessageError } from "@/lib/messages/shared";

type Supa = Pick<SupabaseClient, "rpc">;
export type Result<T> = { ok: true; data: T } | { ok: false; reason: "forbidden" | "not_found" | "error"; message: string };

/** RPCを呼び、例外を「権限なし／見つからない／その他」に分けて返す。取得失敗を0件と見せない。 */
export async function rpc<T>(supabase: Supa, fn: string, args: Record<string, unknown>): Promise<Result<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      const m = String(error.message ?? "");
      const reason = m.includes("admin access required") ? "forbidden" : m.includes("thread not found") || m.includes("login required") ? "not_found" : "error";
      if (reason === "error") console.error("[messages] RPC failed", { fn, code: error.code, message: m });
      return { ok: false, reason, message: mapMessageError(m) };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, reason: "error", message: mapMessageError("") };
  }
}
export const guardUuid = (v: string) => isUuid(v);

// ---- 運営側 ----
export type AdminThreadRow = {
  id: string; audience: "salon" | "stylist"; subject: string; status: string; updated_at: string;
  organization_id: string | null; organization_name: string | null; store_id: string | null; store_name: string | null;
  visit_case_id: string | null; visit_request_id: string | null; recipient_user_id: string | null; recipient_access_lost: boolean; delivery_failed: boolean;
};
export type AdminMessage = {
  id: string; kind: "to_recipient" | "from_recipient" | "internal_note" | "offline_log"; author_user_id: string; author_name: string | null; body: string; created_at: string;
  delivery: { status: string; error_code: string | null; attempts: number } | null;
};
export type AdminThreadDetail = {
  thread: { id: string; audience: "salon" | "stylist"; subject: string; status: string; organization_id: string | null; store_id: string | null; recipient_user_id: string | null;
    created_at: string; recipient_access_lost: boolean; salon_reader_count: number | null };
  messages: AdminMessage[];
};
export const adminListThreads = (s: Supa, a: { status?: string | null; organizationId?: string | null; visitRequestId?: string | null; limit: number; offset: number }) =>
  rpc<{ total: number; rows: AdminThreadRow[] }>(s, "admin_list_threads", { p_status: a.status ?? null, p_organization_id: a.organizationId ?? null, p_visit_request_id: a.visitRequestId ?? null, p_limit: a.limit, p_offset: a.offset });
export const adminGetThread = (s: Supa, id: string) =>
  guardUuid(id) ? rpc<AdminThreadDetail>(s, "admin_get_thread", { p_thread_id: id }) : Promise.resolve<Result<AdminThreadDetail>>({ ok: false, reason: "not_found", message: mapMessageError("thread not found") });

// ---- 相手側（サロン・美容師）。返ってくるのは「相手に見せる本文」だけ ----
export type InboxRow = { id: string; subject: string; last_message_at: string; needs_reply: boolean; closed: boolean; organization_name: string | null; store_name: string | null };
export type InboxMessage = { id: string; from_admin: boolean; is_mine: boolean; author_label: string; body: string; created_at: string };
export type InboxThread = { id: string; subject: string; closed: boolean; can_reply: boolean; needs_reply: boolean; organization_name: string | null; store_name: string | null; messages: InboxMessage[] };
export const inboxList = (s: Supa, limit: number, offset: number) => rpc<{ total: number; rows: InboxRow[] }>(s, "inbox_list_threads", { p_limit: limit, p_offset: offset });
export const inboxGet = (s: Supa, id: string) =>
  guardUuid(id) ? rpc<InboxThread>(s, "inbox_get_thread", { p_thread_id: id }) : Promise.resolve<Result<InboxThread>>({ ok: false, reason: "not_found", message: mapMessageError("thread not found") });

// ---- 候補日時への回答（0138、受付案件の三者間調整） ----
export type InboxVisitSlot = { id: string; starts_at: string; note: string | null };
export type InboxVisitSlotsResult = {
  available: boolean;
  slots: InboxVisitSlot[];
  response: { response: "selected" | "none_work"; chosen_slot_id: string | null; created_at: string } | null;
};
export const inboxGetVisitSlots = (s: Supa, threadId: string) =>
  guardUuid(threadId)
    ? rpc<InboxVisitSlotsResult>(s, "inbox_get_visit_slots", { p_thread_id: threadId })
    : Promise.resolve<Result<InboxVisitSlotsResult>>({ ok: false, reason: "not_found", message: mapMessageError("thread not found") });

export type AdminVisitSlotResponse = { id: string; response: "selected" | "none_work"; chosen_slot_id: string | null; chosen_slot_starts_at: string | null; created_at: string };
export const adminGetVisitSlotResponses = (s: Supa, requestId: string) =>
  guardUuid(requestId)
    ? rpc<AdminVisitSlotResponse[]>(s, "admin_get_visit_slot_responses", { p_request_id: requestId })
    : Promise.resolve<Result<AdminVisitSlotResponse[]>>({ ok: false, reason: "not_found", message: mapMessageError("thread not found") });

// ---- 見学・体験勤務の希望日時（0139） ----
/** 運営のみ。受付案件に紐づく本人の希望日時（ISO文字列、無ければ空配列）。 */
export const adminGetVisitPreferences = (s: Supa, requestId: string) =>
  guardUuid(requestId)
    ? rpc<string[] | null>(s, "admin_get_visit_preferences", { p_visit_request_id: requestId }).then((r): Result<string[]> =>
        r.ok ? { ok: true, data: Array.isArray(r.data) ? r.data.filter((v): v is string => typeof v === "string") : [] } : r)
    : Promise.resolve<Result<string[]>>({ ok: false, reason: "not_found", message: mapMessageError("thread not found") });

/** 受信者（ログイン中のサロン担当者）の権限で、運営が取り次いだ見学連絡の美容師の公開プロフィールを取得する。該当なしはnull。 */
export const inboxGetVisitStylistProfile = (s: Supa, threadId: string) =>
  guardUuid(threadId)
    ? rpc<Record<string, unknown> | null>(s, "inbox_get_visit_stylist_profile", { p_thread_id: threadId })
    : Promise.resolve<Result<Record<string, unknown> | null>>({ ok: false, reason: "not_found", message: mapMessageError("thread not found") });

export const adminGetVisitParticipants = (s: Supa, id: string) =>
  rpc<{ store_name: string; organization_name: string; stylist_public_name: string | null; stylist_full_name: string | null } | null>(
    s, "admin_get_visit_participants", { p_id: id },
  );
