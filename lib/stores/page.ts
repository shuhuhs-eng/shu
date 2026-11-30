import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 会社・店舗管理の店舗一覧（DBでページ分割。0128・提案・未適用）。1ページ20件。絞り込み・件数・並びはすべてDB。
 * 権限は既存のRLS（関数は SECURITY INVOKER）。未適用のDBでは reason="unavailable" を返し、画面は従来の一覧に戻る。
 */
export const STORE_PAGE_SIZE = 20;
export type ListingFilter = "all" | "listed" | "stopped" | "none";
export const LISTING_FILTERS: { value: ListingFilter; label: string }[] = [
  { value: "all", label: "すべて" }, { value: "listed", label: "掲載中" }, { value: "stopped", label: "掲載停止中" }, { value: "none", label: "プロフィール未作成" },
];
export type StoreQuery = { q: string; region: string; listing: ListingFilter; page: number };
export type StorePageRow = { id: string; store_name: string; organization_id: string; organization_name: string | null; prefecture: string | null; city: string | null; usage_status: string; listing: "public" | "private" | "none" };
export type StorePage = { total: number; all_total: number; listed_total: number; stopped_total: number; limit: number; offset: number; rows: StorePageRow[] };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
export function parseStoreQuery(sp: Record<string, string | string[] | undefined>): StoreQuery {
  const listing = one(sp.status);
  const page = Number.parseInt(one(sp.page), 10);
  return {
    q: one(sp.q).trim().slice(0, 100), region: one(sp.region).trim().slice(0, 100),
    listing: (LISTING_FILTERS.some((f) => f.value === listing) ? listing : "all") as ListingFilter,
    page: Number.isInteger(page) && page >= 1 && page <= 100000 ? page : 1,
  };
}
export function storeHref(q: StoreQuery, page: number): string {
  const p = new URLSearchParams();
  if (q.q) p.set("q", q.q); if (q.region) p.set("region", q.region); if (q.listing !== "all") p.set("status", q.listing); if (page > 1) p.set("page", String(page));
  const s = p.toString(); return s ? `/salon/company?${s}` : "/salon/company";
}
export const totalPages = (total: number) => Math.max(1, Math.ceil(total / STORE_PAGE_SIZE));

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export function isStorePage(v: unknown): v is StorePage {
  return isObj(v) && typeof v.total === "number" && typeof v.all_total === "number" && Array.isArray(v.rows)
    && v.rows.every((r) => isObj(r) && typeof r.id === "string" && typeof r.store_name === "string" && (r.listing === "public" || r.listing === "private" || r.listing === "none"));
}
export type LoadedStores = { ok: true; data: StorePage } | { ok: false; reason: "unavailable" | "error" };
export async function loadStoresPage(supabase: Pick<SupabaseClient, "rpc">, q: StoreQuery): Promise<LoadedStores> {
  try {
    const { data, error } = await supabase.rpc("salon_company_stores_page", { p_q: q.q || null, p_region: q.region || null, p_listing: q.listing, p_limit: STORE_PAGE_SIZE, p_offset: (q.page - 1) * STORE_PAGE_SIZE });
    if (error) return { ok: false, reason: error.code === "PGRST202" || error.code === "42883" || /could not find the function|does not exist/.test(error.message ?? "") ? "unavailable" : "error" };
    return isStorePage(data) ? { ok: true, data } : { ok: false, reason: "error" };
  } catch { return { ok: false, reason: "error" }; }
}
