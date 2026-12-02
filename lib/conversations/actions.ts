"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAdminOperator } from "@/lib/admin/operator";
import { crpc } from "@/lib/conversations/rpc";
import {
  REPORT_DETAIL_MAX, isUuid, parseConversationBody, salonConversationPath, stylistConversationPath,
  type ConversationHeader,
} from "@/lib/conversations/shared";

/**
 * 双方向メッセージのサーバー処理（0134）。★無料: スカウト残高・台帳・請求は一切呼ばない。
 * 権限・制限・二重送信防止はすべてDB側が確認する（ここは入力の形を整えて結果を返すだけ）。
 */
export type SendResult =
  | { ok: true; sent: true; duplicate: boolean }
  | { ok: true; sent: false; contactWarning: true }
  | { ok: false; error: string };
export type SimpleResult = { ok: true } | { ok: false; error: string };
export type StartResult = { ok: true; path: string } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });
const str = (fd: FormData, k: string) => { const v = fd.get(k); return typeof v === "string" ? v : ""; };

/** 会話を開始（既にあれば既存を開く）。美容師の意思（前向きなスカウト返信／興味表示）がある場合だけDBが許可する。 */
export async function startConversationAction(origin: "scout" | "interest", sourceId: string): Promise<StartResult> {
  if ((origin !== "scout" && origin !== "interest") || !isUuid(sourceId)) return fail("画面を開き直してください。");
  const supabase = await createClient();
  const started = await crpc<string>(supabase, "start_conversation", { p_origin: origin, p_source_id: sourceId });
  if (!started.ok) return fail(started.message);
  const head = await crpc<ConversationHeader>(supabase, "get_conversation", { p_conversation_id: started.data });
  if (!head.ok) return fail(head.message);
  revalidatePath("/stylist/conversations"); revalidatePath("/salon/conversations");
  return { ok: true, path: head.data.side === "stylist" ? stylistConversationPath(started.data) : salonConversationPath(head.data.store_id, started.data) };
}

export async function sendConversationMessageAction(fd: FormData): Promise<SendResult> {
  const rid = str(fd, "rid"), conv = str(fd, "conversation_id");
  if (!isUuid(rid) || !isUuid(conv)) return fail("画面を開き直してください。");
  const body = parseConversationBody(str(fd, "body")); if (!body.ok) return fail(body.error);
  const confirm = str(fd, "confirm_contact") === "1";
  const supabase = await createClient();
  const res = await crpc<{ sent: boolean; duplicate?: boolean; contact_warning?: boolean }>(supabase, "send_conversation_message", {
    p_conversation_id: conv, p_body: body.value, p_request_id: rid, p_confirm_contact: confirm,
  });
  if (!res.ok) return fail(res.message);
  if (!res.data.sent) return { ok: true, sent: false, contactWarning: true };
  return { ok: true, sent: true, duplicate: !!res.data.duplicate };
}

export async function markConversationReadAction(conversationId: string): Promise<SimpleResult> {
  if (!isUuid(conversationId)) return fail("会話が見つかりません。");
  const supabase = await createClient();
  const res = await crpc<unknown>(supabase, "mark_conversation_read", { p_conversation_id: conversationId });
  return res.ok ? { ok: true } : fail(res.message);
}

export async function setConversationClosedAction(conversationId: string, closed: boolean): Promise<SimpleResult> {
  if (!isUuid(conversationId)) return fail("会話が見つかりません。");
  const supabase = await createClient();
  const res = await crpc<unknown>(supabase, "set_conversation_closed", { p_conversation_id: conversationId, p_closed: closed });
  if (!res.ok) return fail(res.message);
  revalidatePath("/stylist/conversations");
  return { ok: true };
}

export async function setConversationBlockAction(storeId: string, scope: "store" | "organization", blocked: boolean): Promise<SimpleResult> {
  if (!isUuid(storeId) || (scope !== "store" && scope !== "organization")) return fail("画面を開き直してください。");
  const supabase = await createClient();
  const res = await crpc<unknown>(supabase, "set_conversation_block", { p_store_id: storeId, p_scope: scope, p_blocked: blocked });
  return res.ok ? { ok: true } : fail(res.message);
}

export async function reportConversationAction(conversationId: string, reason: string, detail: string): Promise<SimpleResult> {
  if (!isUuid(conversationId)) return fail("会話が見つかりません。");
  const d = detail.trim();
  if (d.length > REPORT_DETAIL_MAX) return fail(`内容は${REPORT_DETAIL_MAX}文字以内で入力してください。`);
  const supabase = await createClient();
  const res = await crpc<unknown>(supabase, "report_conversation", { p_conversation_id: conversationId, p_reason: reason, p_detail: d || null });
  return res.ok ? { ok: true } : fail(res.message);
}

/** 運営: 通報への対応（非表示・停止・却下）。運営アカウントだけがDBでも許可される。 */
export async function resolveConversationReportAction(fd: FormData): Promise<SimpleResult> {
  const report = str(fd, "report_id"), decision = str(fd, "decision"), message = str(fd, "message_id");
  if (!isUuid(report) || !["dismiss", "hide_message", "stop_conversation"].includes(decision)) return fail("入力を確認してください。");
  if (decision === "hide_message" && !isUuid(message)) return fail("非表示にするメッセージを選んでください。");
  const note = str(fd, "note").trim();
  const supabase = await createClient();
  if (!(await isAdminOperator(supabase))) return fail("この操作を行う権限がありません。");
  const res = await crpc<unknown>(supabase, "ops_resolve_conversation_report", {
    p_report_id: report, p_decision: decision, p_message_id: decision === "hide_message" ? message : null, p_note: note || null,
  });
  if (!res.ok) return fail(res.message);
  revalidatePath("/admin/conversation-reports");
  return { ok: true };
}
