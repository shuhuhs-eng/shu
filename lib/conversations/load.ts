import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { crpc } from "@/lib/conversations/rpc";
import { isUuid, type ConversationHeader, type ConversationMessage, type ConversationRow } from "@/lib/conversations/shared";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const loadStylistConversations = (s: Supabase) => crpc<ConversationRow[]>(s, "list_stylist_conversations", { p_limit: 100 });
export const loadSalonConversations = (s: Supabase) => crpc<ConversationRow[]>(s, "list_my_salon_conversations", { p_limit: 200 });
export const loadStoreConversations = (s: Supabase, storeId: string) => crpc<ConversationRow[]>(s, "list_store_conversations", { p_store_id: storeId, p_limit: 200 });
export const loadUnreadCount = async (s: Supabase): Promise<number | null> => {
  const r = await crpc<number>(s, "my_conversation_unread_count");
  return r.ok && typeof r.data === "number" ? r.data : null; // 取得できないときは件数を出さない（0と見せない）
};

export async function loadConversation(s: Supabase, id: string) {
  if (!isUuid(id)) return { ok: false as const, reason: "not_found" as const, message: "会話が見つかりません。" };
  const [head, msgs] = await Promise.all([
    crpc<ConversationHeader>(s, "get_conversation", { p_conversation_id: id }),
    crpc<ConversationMessage[]>(s, "get_conversation_messages", { p_conversation_id: id, p_after_seq: 0, p_limit: 500 }),
  ]);
  if (!head.ok) return head;
  if (!msgs.ok) return msgs;
  return { ok: true as const, data: { header: head.data, messages: msgs.data } };
}

export type StartableSource = { origin: "scout" | "interest"; sourceId: string; storeId: string; label: string; kindLabel: string };

/**
 * 美容師が「過去の前向きなスカウト返信・興味表示」から会話を始められる相手（まだ会話がない店舗のみ）。
 * ★自動では会話を作らない。ここに並ぶのは開始操作の候補だけ。本人の行のみ（RLS）。
 * 店舗名は公開中の店舗のみ解決でき、非公開の店舗は「店舗（現在は非公開）」と表示する。
 */
export async function loadStylistStartable(s: Supabase, userId: string, existingStoreIds: string[]): Promise<StartableSource[]> {
  const have = new Set(existingStoreIds);
  const [scouts, interests, pub] = await Promise.all([
    s.from("scouts").select("id,store_id,response_status,responded_at").eq("stylist_user_id", userId).in("response_status", ["visit_requested", "trial_requested", "interested", "question"]).not("store_id", "is", null).order("responded_at", { ascending: false }).limit(200),
    s.from("stylist_salon_interests").select("id,store_id,kind,created_at").eq("stylist_user_id", userId).not("store_id", "is", null).order("created_at", { ascending: false }).limit(200),
    s.rpc("get_public_salon_stores"),
  ]);
  const names = new Map<string, string>();
  for (const st of pub.data ?? []) names.set(st.store_id, st.store_name);
  const out = new Map<string, StartableSource>();
  const add = (o: StartableSource) => { if (!have.has(o.storeId) && !out.has(o.storeId)) out.set(o.storeId, o); };
  for (const r of scouts.data ?? []) if (r.store_id) add({ origin: "scout", sourceId: r.id, storeId: r.store_id, label: names.get(r.store_id) ?? "店舗（現在は非公開）", kindLabel: "スカウトへの前向きな返信" });
  for (const r of interests.data ?? []) if (r.store_id) add({ origin: "interest", sourceId: r.id, storeId: r.store_id, label: names.get(r.store_id) ?? "店舗（現在は非公開）", kindLabel: r.kind === "trial" ? "体験入店の希望" : "見学の希望" });
  return [...out.values()];
}
