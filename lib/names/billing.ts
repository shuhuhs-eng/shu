import type { SupabaseClient } from "@supabase/supabase-js";
import type { Loaded } from "./load";

/**
 * 会社名と請求先（法人の正式名称）の突き合わせ（運営用・読み取りのみ。DB: 0129・提案・未適用）。
 * 請求書の宛名は法人の請求先名。会社名を変更したとき、請求先名が『変更前の会社名と同じ』場合だけDBが自動で連動する。
 * 別に指定された正式名称は、確認なしに上書きしない。ここは表示用の形式確認だけ。
 */
export type BillingState = "match" | "differs" | "no_profile";
export type LastSync = { outcome: "synced" | "kept_separate" | "no_profile"; at: string; company_name_before: string; company_name_after: string; billing_name_before: string | null; billing_name_after: string | null };
export type BillingNameStatus = { organization_id: string; company_name: string; billing_legal_name: string | null; state: BillingState; will_follow_rename: boolean; last_sync: LastSync | null };
export type MismatchRow = { organization_id: string; company_name: string; billing_legal_name: string | null; state: "differs" | "no_profile"; store_count: number };
export type MismatchPage = { total: number; limit: number; offset: number; rows: MismatchRow[] };
export const MISMATCH_PAGE_SIZE = 20;
export type MismatchFilter = "all" | "differs" | "no_profile";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const states = ["match", "differs", "no_profile"];
export function isBillingStatus(v: unknown): v is BillingNameStatus {
  return isObj(v) && typeof v.organization_id === "string" && typeof v.company_name === "string" && states.includes(String(v.state)) && typeof v.will_follow_rename === "boolean"
    && (v.billing_legal_name === null || typeof v.billing_legal_name === "string") && (v.last_sync === null || (isObj(v.last_sync) && typeof v.last_sync.outcome === "string"));
}
export function isMismatchPage(v: unknown): v is MismatchPage {
  return isObj(v) && typeof v.total === "number" && Array.isArray(v.rows) && v.rows.every((r) => isObj(r) && typeof r.organization_id === "string" && typeof r.company_name === "string" && (r.state === "differs" || r.state === "no_profile"));
}
export const stateLabel: Record<BillingState, string> = { match: "会社名と一致", differs: "会社名と不一致", no_profile: "請求先未登録" };
export const outcomeLabel: Record<LastSync["outcome"], string> = { synced: "会社名に合わせて更新しました", kept_separate: "別に指定された正式名称のため、更新しませんでした", no_profile: "請求先が未登録のため、更新はありませんでした" };
/** 会社名を変更したとき、請求先名がどうなるか（運営の承認前の案内）。 */
export function renameEffect(s: BillingNameStatus): string {
  if (s.state === "match") return "請求先の正式名称も、新しい会社名に更新されます（これから発行する請求書の宛名に反映。発行済みの請求書は変わりません）。";
  if (s.state === "differs") return `請求先の正式名称は別に指定されている（${s.billing_legal_name ?? ""}）ため、更新されません。必要なら請求先情報で確認してください。`;
  return "請求先が未登録のため、請求先名は変わりません。";
}

type Rpc = Pick<SupabaseClient, "rpc">;
function classify(error: { message?: string; code?: string } | null): "forbidden" | "unavailable" | "error" {
  const m = error?.message ?? "";
  if (error?.code === "PGRST202" || error?.code === "42883" || /could not find the function|does not exist/.test(m)) return "unavailable";
  if (/not found|permission denied/.test(m)) return "forbidden";
  return "error";
}
async function call<T>(s: Rpc, fn: string, args: Record<string, unknown>, guard: (v: unknown) => v is T): Promise<Loaded<T>> {
  try { const { data, error } = await s.rpc(fn, args); if (error) return { ok: false, reason: classify(error) }; return guard(data) ? { ok: true, data } : { ok: false, reason: "error" }; } catch { return { ok: false, reason: "error" }; }
}
export const loadBillingNameStatus = (s: Rpc, org: string) => call<BillingNameStatus>(s, "admin_billing_name_status", { p_organization_id: org }, isBillingStatus);
export const loadBillingMismatches = (s: Rpc, state: MismatchFilter, page: number) => call<MismatchPage>(s, "admin_billing_name_mismatches", { p_state: state, p_limit: MISMATCH_PAGE_SIZE, p_offset: (Math.max(1, page) - 1) * MISMATCH_PAGE_SIZE }, isMismatchPage);
