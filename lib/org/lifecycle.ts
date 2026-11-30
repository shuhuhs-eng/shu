import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 法人の利用停止・再開／完全削除（DB: 0130・提案・未適用）。
 * ★停止の強制・権限・削除の可否はすべてDB。ここは形式確認・文言・読み取りだけ。
 */
export const REASON_MAX = 200;
export const ORG_SUSPENDED_MESSAGE = "この会社は現在、利用停止中です。店舗の追加・再掲載・スカウト送信・新規購入・新規の採用活動はできません（請求書の確認とお支払いはできます）。運営までお問い合わせください。";
/** DBの停止エラー（hint = org_suspended）を利用者向けの文言に。該当しなければ null。 */
export function orgSuspendedMessage(message: string | null | undefined, hint?: string | null): string | null {
  return /org_suspended|organization is suspended/.test(`${hint ?? ""} ${message ?? ""}`) ? ORG_SUSPENDED_MESSAGE : null;
}

export const LIFECYCLE_FAILED = "処理できませんでした。しばらくしてから再度お試しください。";
export function mapLifecycleError(message: string, hint?: string | null): string {
  const m = `${hint ?? ""} ${message}`;
  if (/org_already_suspended/.test(m)) return "すでに利用停止中です。画面を開き直してください。";
  if (/org_not_suspended/.test(m)) return "利用停止中ではありません。画面を開き直してください。";
  if (/org_reason/.test(m)) return `理由を入力してください（${REASON_MAX}文字以内）。`;
  if (/org_delete_name_mismatch/.test(m)) return "入力された法人名が、削除する法人の名前と一致しません。";
  if (/org_delete_not_suspended/.test(m)) return "完全削除は、利用停止中の法人だけが対象です。先に利用停止してください。";
  if (/org_delete_blocked/.test(m)) return "請求・決済・採用・スカウトなど、保存すべき履歴があるため、完全削除できません。利用停止のままにしてください。";
  if (/org_not_found/.test(m)) return "対象の法人が見つかりません。";
  if (/responsible only|admin access required|permission denied/.test(m)) return "この操作は運営責任者のみ行えます。";
  return LIFECYCLE_FAILED;
}

export type Counted = { table: string; count: number };
export type LifecycleEvent = { action: "suspend" | "resume" | "delete"; reason: string; at: string; unlisted_count: number | null; actor_email: string | null };
export type Lifecycle = { organization_id: string; name: string; suspended: boolean; suspended_at: string | null; suspended_reason: string | null; suspended_by_email: string | null; stores_total: number; stores_listed: number; delete_blockers: Counted[]; delete_removable: Counted[]; can_delete: boolean; events: LifecycleEvent[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCounted = (v: unknown): v is Counted => isObj(v) && typeof v.table === "string" && typeof v.count === "number";
export function isLifecycle(v: unknown): v is Lifecycle {
  return isObj(v) && typeof v.organization_id === "string" && typeof v.name === "string" && typeof v.suspended === "boolean" && typeof v.stores_total === "number" && typeof v.stores_listed === "number"
    && Array.isArray(v.delete_blockers) && v.delete_blockers.every(isCounted) && Array.isArray(v.delete_removable) && v.delete_removable.every(isCounted) && typeof v.can_delete === "boolean"
    && Array.isArray(v.events) && v.events.every((e) => isObj(e) && (e.action === "suspend" || e.action === "resume" || e.action === "delete") && typeof e.reason === "string");
}
/** 削除を妨げる／一緒に消える データの表示名（表名 → 日本語）。未知の表は表名のまま。 */
const LABELS: Record<string, string> = {
  manual_invoices: "請求書（手動請求）", manual_invoice_documents: "請求書PDF", admin_invoices: "請求書", admin_invoice_lines: "請求書の明細", invoice_documents: "請求書PDF", subscription_invoice_documents: "月額の請求書PDF", subscription_invoice_payments: "月額の入金",
  stripe_checkout_records: "決済（Stripe）の記録", success_fee_payments: "採用料の入金", hiring_success_fees: "採用料", hire_agreements: "採用契約", visit_fee_charges: "見学・体験入店料", store_hiring_processes: "採用の進捗", salary_offers: "給与オファー",
  scouts: "送信したスカウト", scout_ledger_entries: "スカウト残高の履歴", scout_credit_purchases: "スカウトの購入履歴", scout_send_requests: "スカウト送信の記録", organization_billing_profiles: "請求先情報", organization_billing_profile_events: "請求先情報の変更履歴",
  organization_contract_settings: "契約設定", organization_contract_events: "契約設定の履歴", organization_billing_regime: "請求方式の設定", organization_payment_accounts: "決済アカウント", organization_subscriptions: "月額プラン", billing_name_syncs: "請求先名の連動記録",
  admin_threads: "運営とのやり取り", admin_quotes: "見積", admin_unresolved_billing_cases: "未解決の請求案件", stripe_integrity_issues: "決済の要確認事項", admin_visit_requests: "見学・体験入店の依頼", admin_visit_cases: "見学・体験入店の案件", admin_visit_occurrences: "見学・体験入店の実施", stylist_salon_interests: "美容師からの関心", age_disclosure_requests: "年齢開示依頼",
  salon_onboarding_assignments: "登録時の所属情報", account_invitations: "アカウントの招待", salon_account_issuances: "アカウント発行の記録", organization_scout_registration: "登録区分の設定", salon_store_profile_text_history: "店舗プロフィールの編集履歴",
  salon_stores: "店舗", organization_members: "会社の所属者", store_members: "店舗の所属者", salon_store_profiles: "店舗プロフィール",
};
export const tableLabel = (t: string) => LABELS[t] ?? t;

type Rpc = Pick<SupabaseClient, "rpc">;
export type LifecycleFailure = { ok: false; reason: "forbidden" | "unavailable" | "error" | "shape"; code: string | null; detail: string };
export type LoadedLifecycle = { ok: true; data: Lifecycle } | LifecycleFailure;
const clip = (v: unknown) => String(v ?? "").slice(0, 300);
export async function loadLifecycle(s: Rpc, orgId: string): Promise<LoadedLifecycle> {
  try {
    const { data, error } = await s.rpc("admin_org_lifecycle_get", { p_org: orgId });
    if (error) {
      const reason = error.code === "PGRST202" || error.code === "42883" || /could not find the function|does not exist/.test(error.message) ? "unavailable" : /not found|permission denied/.test(error.message) ? "forbidden" : "error";
      console.error("[org-lifecycle] admin_org_lifecycle_get failed", { reason, code: error.code, message: error.message });
      return { ok: false, reason, code: error.code ?? null, detail: clip(error.message) };
    }
    if (!isLifecycle(data)) {
      const keys = isObj(data) ? Object.keys(data).join(",") : typeof data;
      console.error("[org-lifecycle] unexpected response shape", { keys });
      return { ok: false, reason: "shape", code: null, detail: `想定外の形式の応答（項目: ${clip(keys)}）` };
    }
    return { ok: true, data };
  } catch (e) {
    console.error("[org-lifecycle] exception", e);
    return { ok: false, reason: "error", code: null, detail: clip(e instanceof Error ? e.message : e) };
  }
}
/** 画面に出す原因の説明（責任者向け。秘密情報は含めない）。 */
export function lifecycleFailureText(f: LifecycleFailure): string {
  const head = f.reason === "unavailable" ? "DB側の関数 admin_org_lifecycle_get が見つかりません（0130が未適用、またはAPIのスキーマキャッシュが古い可能性）。"
    : f.reason === "forbidden" ? "DBが権限なしと判断しました（運営担当者・責任者として認識されていない、または対象の法人が見つかりません）。"
    : f.reason === "shape" ? "DBの応答が画面の想定と一致しません。"
    : "DBの読み取りでエラーが発生しました。";
  return `${head}${f.code ? `［コード ${f.code}］` : ""}${f.detail ? ` ${f.detail}` : ""}`;
}
/** サロン側: 停止中かどうか（0130未適用・失敗時は null＝表示しない。強制はDB側で行われる）。 */
export async function loadSuspension(s: Rpc, orgId: string): Promise<{ suspended: boolean; since: string | null } | null> {
  try {
    const { data, error } = await s.rpc("org_suspension_status", { p_org: orgId });
    if (error || !isObj(data) || typeof data.suspended !== "boolean") return null;
    return { suspended: data.suspended, since: typeof data.since === "string" ? data.since : null };
  } catch { return null; }
}
