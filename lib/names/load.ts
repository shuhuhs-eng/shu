import type { SupabaseClient } from "@supabase/supabase-js";
import { isAdminHistory, isAdminRequests, isListingEvents, isSalonHistory, isSalonRequests, type AdminHistoryRow, type AdminRequestRow, type ListingEvent, type SalonHistoryRow, type SalonRequestRow } from "@/lib/names/names";

type Rpc = Pick<SupabaseClient, "rpc">;
export type Loaded<T> = { ok: true; data: T } | { ok: false; reason: "forbidden" | "unavailable" | "error" };
function classify(error: { message?: string; code?: string } | null): "forbidden" | "unavailable" | "error" {
  const m = error?.message ?? "";
  if (/not found|permission denied|insufficient permission|responsible only/.test(m) && error?.code !== "PGRST202") return "forbidden";
  if (error?.code === "PGRST202" || error?.code === "42883" || /could not find the function|does not exist/.test(m)) return "unavailable";
  return "error";
}
async function rpc<T>(supabase: Rpc, fn: string, args: Record<string, unknown>, guard: (v: unknown) => v is T): Promise<Loaded<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { ok: false, reason: classify(error) };
    return guard(data) ? { ok: true, data } : { ok: false, reason: "error" };
  } catch { return { ok: false, reason: "error" }; }
}
// 未適用のDBでは reason="unavailable"（画面は『準備中』を表示し、何も変更しない）。
export const loadSalonRequests = (s: Rpc, org: string) => rpc<SalonRequestRow[]>(s, "salon_name_change_requests_list", { p_organization_id: org }, isSalonRequests);
export const loadSalonHistory = (s: Rpc, org: string) => rpc<SalonHistoryRow[]>(s, "salon_name_change_history", { p_organization_id: org }, isSalonHistory);
export const loadListingEvents = (s: Rpc, org: string) => rpc<ListingEvent[]>(s, "salon_store_listing_events_list", { p_organization_id: org }, isListingEvents);
export const loadAdminRequests = (s: Rpc, status: string | null) => rpc<AdminRequestRow[]>(s, "admin_name_change_requests_list", { p_status: status }, isAdminRequests);
export const loadAdminHistory = (s: Rpc, org: string) => rpc<AdminHistoryRow[]>(s, "admin_name_change_history", { p_organization_id: org }, isAdminHistory);
