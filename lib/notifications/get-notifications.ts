import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

type NotificationRow = Database["public"]["Tables"]["notifications"]["Row"];

const visitRequestNoticeTitles = '("サロン見学の希望が届きました","体験入店の希望が届きました","面接の希望が届きました")';
const salonNoticeFilter = `and(type.neq.stylist_interest_received,type.neq.scout_responded),title.not.in.${visitRequestNoticeTitles}`;

/**
 * マイページ上部の通知ベル用に、直近の通知一覧と未読件数を取得する。
 * 未読件数は一覧の件数上限（30件）に依存せず、常にDBの現在値を別クエリで
 * 正確に数える（一覧だけから数えると、31件目以降の未読を見落とすため）。
 */
export async function getNotificationsForBell(
  supabase: SupabaseClient<Database>,
  userId: string,
  role?: "stylist" | "salon" | "admin",
): Promise<{ notifications: NotificationRow[]; unreadCount: number }> {
  const list = supabase.from("notifications").select("*").eq("user_id", userId);
  const unread = supabase.from("notifications").select("*", { count: "exact", head: true }).eq("user_id", userId).eq("is_read", false);
  const [{ data: notifications }, { count }] = await Promise.all([
    (role === "salon" ? list.or(salonNoticeFilter) : list).order("created_at", { ascending: false }).limit(30),
    role === "salon" ? unread.or(salonNoticeFilter) : unread,
  ]);
  return { notifications: notifications ?? [], unreadCount: count ?? 0 };
}

export type UnreadNotificationRef = Pick<NotificationRow, "related_entity_type" | "related_entity_id">;

/**
 * サロン別/美容師別のカード単位バッジ用。未読通知の(related_entity_type,
 * related_entity_id)だけを、件数上限なしで全件取得する。バッジの計算は
 * 30件キャップの一覧に依存すると取りこぼすため、専用に分けている。
 */
export async function getUnreadNotificationRefs(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<UnreadNotificationRef[]> {
  const { data } = await supabase
    .from("notifications")
    .select("related_entity_type, related_entity_id")
    .eq("user_id", userId)
    .eq("is_read", false);
  return data ?? [];
}

/**
 * トップ画面の通知ベル用の未読件数。マイページの通知ベルと同じ数え方（DBの現在値・notifications の本人分・is_read=false）。
 * 取得できなかったときは null（0件と区別する。呼び出し側はバッジを出さないだけで、画面は止めない）。
 */
export async function getUnreadNotificationCount(
  supabase: SupabaseClient<Database>,
  userId: string,
  role?: "stylist" | "salon",
): Promise<number | null> {
  const query = supabase
    .from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_read", false);
  const { count, error } = await (role === "salon" ? query.or(salonNoticeFilter) : query);
  return error ? null : (count ?? 0);
}
