"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isAdminOperator } from "@/lib/admin/operator";
import { rpc } from "@/lib/messages/rpc";
import { REOPEN_STATUSES, isUuid, parseBody, parseSubject } from "@/lib/messages/shared";
import { salonCardBlockMessage } from "@/lib/billing/salon-card-gate";

/**
 * 連絡のサーバー処理。★通知メールは送らない（送信設定・送信先の確認後に別途）。
 * 作成・投稿・返信は「結果」を返す（失敗しても画面は入力と送信IDを保持し、同じ内容で再送できる）。
 * 権限はDB側が再確認する。送信IDはクライアントが保持する（成功を確認するまで変えない）。
 */
export type ActionResult = { ok: true; threadId?: string } | { ok: false; error: string };
const fail = (error: string): ActionResult => ({ ok: false, error });
const s = (fd: FormData, k: string) => { const v = fd.get(k); return typeof v === "string" ? v : ""; };

export async function postAdminMessageAction(fd: FormData): Promise<ActionResult> {
  const rid = s(fd, "rid"), thread = s(fd, "thread_id"), kind = s(fd, "kind");
  if (!isUuid(rid) || !isUuid(thread)) return fail("画面を開き直してください。");
  if (!["to_recipient", "internal_note", "offline_log"].includes(kind)) return fail("種類を確認してください。");
  const body = parseBody(s(fd, "body")); if (!body.ok) return fail(body.error);
  const supabase = await createClient();
  if (!(await isAdminOperator(supabase))) return fail("この操作を行う権限がありません。");
  const res = await rpc<unknown>(supabase, "admin_post_message", { p_request_id: rid, p_thread_id: thread, p_kind: kind, p_body: body.value });
  if (!res.ok) return fail(res.message);
  revalidatePath(`/admin/messages/${thread}`);
  return { ok: true };
}

export async function inboxReplyAction(fd: FormData): Promise<ActionResult> {
  const rid = s(fd, "rid"), thread = s(fd, "thread_id");
  if (!isUuid(rid) || !isUuid(thread)) return fail("画面を開き直してください。");
  const body = parseBody(s(fd, "body")); if (!body.ok) return fail(body.error);
  const supabase = await createClient();
  const cardBlock = await salonCardBlockMessage(supabase);
  if (cardBlock) return fail(cardBlock);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("ログインし直してください。");
  const res = await rpc<unknown>(supabase, "inbox_reply", { p_request_id: rid, p_thread_id: thread, p_body: body.value });
  if (!res.ok) return fail(res.message);
  revalidatePath(`/messages/${thread}`); revalidatePath("/messages");
  return { ok: true };
}

/** 候補日時を選ぶ／「いずれも難しい」と回答する（相手側、0138）。rid（送信ID）は呼び出し元が1回ごとに新しく発行する。 */
export async function inboxRespondVisitSlotsAction(input: { rid: string; threadId: string; response: "selected" | "none_work"; chosenSlotId: string | null }): Promise<ActionResult> {
  const { rid, threadId, response, chosenSlotId } = input;
  if (!isUuid(rid) || !isUuid(threadId)) return fail("画面を開き直してください。");
  if (response !== "selected" && response !== "none_work") return fail("回答を確認してください。");
  if (response === "selected" && (!chosenSlotId || !isUuid(chosenSlotId))) return fail("候補日時を選んでください。");
  const supabase = await createClient();
  const cardBlock = await salonCardBlockMessage(supabase);
  if (cardBlock) return fail(cardBlock);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("ログインし直してください。");
  const res = await rpc<unknown>(supabase, "inbox_respond_visit_slots", {
    p_rid: rid, p_thread_id: threadId, p_response: response, p_chosen_slot_id: response === "selected" ? chosenSlotId : null,
  });
  if (!res.ok) return fail(res.message);
  revalidatePath(`/messages/${threadId}`); revalidatePath("/messages");
  return { ok: true };
}

/** 完了・再開（本文なし・同じ操作を繰り返しても結果は同じ）。失敗は画面上部に表示して同じ画面へ戻る。 */
export async function setThreadStatusAction(fd: FormData) {
  const thread = s(fd, "thread_id"), status = s(fd, "status");
  const path = `/admin/messages/${thread}`;
  if (!isUuid(thread)) redirect("/admin/messages");
  const back = (err: string): never => redirect(`${path}?${new URLSearchParams({ err }).toString()}`);
  if (status !== "done" && !(REOPEN_STATUSES as readonly string[]).includes(status)) return back("状態を確認してください。");
  const supabase = await createClient();
  if (!(await isAdminOperator(supabase))) return back("この操作を行う権限がありません。");
  const res = await rpc<unknown>(supabase, "admin_set_thread_status", { p_thread_id: thread, p_status: status });
  if (!res.ok) return back(res.message);
  revalidatePath(path); revalidatePath("/admin/messages");
  redirect(path);
}
