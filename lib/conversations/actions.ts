"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAdminOperator } from "@/lib/admin/operator";
import { crpc } from "@/lib/conversations/rpc";
import { DIRECT_MESSAGING_STOPPED_MESSAGE, REPORT_DETAIL_MAX, isUuid } from "@/lib/conversations/shared";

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

/**
 * 0135: 美容師×サロンの直接メッセージは停止（DBの実行権限も取り消し済み）。新規の開始・送信は行わず、案内だけ返す。
 * 過去の履歴の閲覧・既読・通報は引き続き使える。
 */
export async function startConversationAction(_origin: "scout" | "interest", _sourceId: string): Promise<StartResult> {
  return fail(DIRECT_MESSAGING_STOPPED_MESSAGE);
}

export async function sendConversationMessageAction(_fd: FormData): Promise<SendResult> {
  return fail(DIRECT_MESSAGING_STOPPED_MESSAGE);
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
