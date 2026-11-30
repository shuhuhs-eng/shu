import { STORE_DIAGNOSIS_INCOMPLETE_PUBLISH } from "@/lib/salon/store-diagnosis";
import { orgSuspendedMessage } from "@/lib/org/lifecycle";
/**
 * 会社名・店舗名の変更（申請→運営承認）と、店舗ごとの掲載管理。DB: 0126（提案・未適用）。
 * ★権限・名称の更新・履歴・請求書の固定はすべてDB（SECURITY DEFINER関数と、名称列のガードトリガー）。ここは入力の形式確認・表示・エラー文言だけ。
 */
export const NAME_MAX = 60;
export const REASON_MAX = 200;
export const NOTE_MAX = 200;
export type TargetType = "organization" | "store";
export type RequestStatus = "pending" | "approved" | "rejected" | "withdrawn";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** DBの _name_norm と同じ整形（連続する空白・全角空白を1つに、前後を削除）。 */
export function normalizeName(s: string): string { return s.replace(/[\s　]+/g, " ").trim(); }
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u001f\u007f]/;
export function validateName(raw: string): { ok: true; name: string } | { ok: false; error: string } {
  const name = normalizeName(raw);
  if (name.length < 1) return { ok: false, error: "変更後の名称を入力してください。" };
  if (Array.from(name).length > NAME_MAX) return { ok: false, error: `名称は${NAME_MAX}文字以内で入力してください。` };
  if (CTRL.test(name)) return { ok: false, error: "名称に使えない文字が含まれています。" };
  return { ok: true, name };
}
export function validateReason(raw: string): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = raw.trim();
  if (reason.length < 1) return { ok: false, error: "変更の理由を入力してください。" };
  if (reason.length > REASON_MAX) return { ok: false, error: `理由は${REASON_MAX}文字以内で入力してください。` };
  return { ok: true, reason };
}

/** 申請フォーム: target は "organization:<会社ID>" または "store:<店舗ID>"。 */
export type RequestForm = { targetType: TargetType; organizationId: string | null; storeId: string | null; name: string; reason: string; requestId: string };
export function parseRequestForm(f: { get(k: string): unknown }): { ok: true; value: RequestForm } | { ok: false; error: string } {
  const target = typeof f.get("target") === "string" ? (f.get("target") as string) : "";
  const [kind, id] = target.split(":");
  const requestId = f.get("requestId");
  if ((kind !== "organization" && kind !== "store") || !isUuid(id) || !isUuid(requestId)) return { ok: false, error: "入力内容が正しくありません。画面を開き直してください。" };
  const n = validateName(typeof f.get("newName") === "string" ? (f.get("newName") as string) : "");
  if (!n.ok) return n;
  const r = validateReason(typeof f.get("reason") === "string" ? (f.get("reason") as string) : "");
  if (!r.ok) return r;
  return { ok: true, value: { targetType: kind, organizationId: kind === "organization" ? id : null, storeId: kind === "store" ? id : null, name: n.name, reason: r.reason, requestId } };
}

export const NAME_FAILED = "処理できませんでした。しばらくしてから再度お試しください。";
/** DBの例外（message / hint）→ 利用者向けの文言。内部の詳細は出さない。 */
export function mapNameError(message: string, hint?: string | null): string {
  const m = `${hint ?? ""} ${message}`;
  const suspended = orgSuspendedMessage(message, hint); if (suspended) return suspended;
  if (/name_request_forbidden|listing_forbidden|insufficient permission|not permitted|permission denied|42501|responsible only/.test(m)) return "この操作を行う権限がありません。";
  if (/name_request_pending/.test(m)) return "この対象には、すでに申請中の変更があります。結果が出るまでお待ちください（取り下げることもできます）。";
  if (/name_request_stale/.test(m)) return "申請後に現在の名称が変わっています。画面を開き直して、内容をご確認ください。何も変更されていません。";
  if (/name_request_decided/.test(m)) return "この申請はすでに処理されています。画面を開き直してください。";
  if (/name_request_conflict/.test(m)) return "申請を受け付けられませんでした。画面を開き直してください。";
  if (/name_request_not_found|name_target_not_found/.test(m)) return "対象が見つかりません。画面を開き直してください。";
  if (/name_duplicate/.test(m)) return "同じ会社に、同じ名称の店舗があります。別の名称にしてください。";
  if (/name_unchanged/.test(m)) return "現在の名称と同じです。";
  if (/name_invalid/.test(m)) return `名称は1〜${NAME_MAX}文字で、使えない文字を含めないでください。`;
  if (/name_reason/.test(m)) return `変更の理由を入力してください（${REASON_MAX}文字以内）。`;
  if (/name_reject_reason/.test(m)) return "却下する場合は、理由を入力してください。";
  if (/store_profile_incomplete/.test(m)) return "店舗プロフィールが未完成のため、掲載できません。プロフィールを完成させてください。";
  if (/store_diagnosis_incomplete|store diagnosis incomplete/.test(m)) return STORE_DIAGNOSIS_INCOMPLETE_PUBLISH;
  if (/store_profile_missing/.test(m)) return "店舗プロフィールが未作成のため、掲載の操作はできません。";
  if (/listing_stale/.test(m)) return "確認後に掲載中の店舗が変わりました。画面を開き直して、もう一度ご確認ください。何も変更されていません。";
  if (/card registration required|salon_card_required/.test(m)) return "カード登録が完了するまで、掲載はできません（停止はできます）。";
  return NAME_FAILED;
}

export const requestStatusLabel: Record<RequestStatus, string> = { pending: "申請中", approved: "承認済み", rejected: "却下", withdrawn: "取り下げ" };
export const targetLabel = (t: TargetType) => (t === "organization" ? "会社名" : "店舗名");

export type SalonRequestRow = { id: string; target_type: TargetType; store_id: string | null; store_name: string | null; current_name: string; requested_name: string; reason: string; status: RequestStatus; requested_at: string; decided_at: string | null; decision_note: string | null; mine: boolean };
export type SalonHistoryRow = { target_type: TargetType; store_id: string | null; old_name: string; new_name: string; reason: string; source: "request_approved" | "direct"; changed_at: string };
export type AdminRequestRow = { id: string; target_type: TargetType; organization_id: string; organization_name: string | null; store_id: string | null; store_name: string | null; current_name: string; requested_name: string; reason: string; status: RequestStatus; requested_at: string; requested_by_email: string | null; decided_at: string | null; decided_by_email: string | null; decision_note: string | null; stale: boolean };
export type AdminHistoryRow = SalonHistoryRow & { id: string; changed_by_email: string | null; requested_by_email: string | null };
export type ListingEvent = { store_id: string; store_name: string | null; action: "list" | "unlist"; bulk: boolean; occurred_at: string };

const isStatus = (v: unknown): v is RequestStatus => v === "pending" || v === "approved" || v === "rejected" || v === "withdrawn";
const isTarget = (v: unknown): v is TargetType => v === "organization" || v === "store";
const arrOf = <T,>(v: unknown, f: (x: Record<string, unknown>) => boolean): v is T[] => Array.isArray(v) && v.every((x) => isObj(x) && f(x));
export const isSalonRequests = (v: unknown): v is SalonRequestRow[] => arrOf<SalonRequestRow>(v, (x) => typeof x.id === "string" && isTarget(x.target_type) && typeof x.requested_name === "string" && isStatus(x.status));
export const isSalonHistory = (v: unknown): v is SalonHistoryRow[] => arrOf<SalonHistoryRow>(v, (x) => isTarget(x.target_type) && typeof x.old_name === "string" && typeof x.new_name === "string");
export const isAdminRequests = (v: unknown): v is AdminRequestRow[] => arrOf<AdminRequestRow>(v, (x) => typeof x.id === "string" && isTarget(x.target_type) && typeof x.organization_id === "string" && isStatus(x.status));
export const isAdminHistory = (v: unknown): v is AdminHistoryRow[] => arrOf<AdminHistoryRow>(v, (x) => typeof x.id === "string" && isTarget(x.target_type) && typeof x.old_name === "string");
export const isListingEvents = (v: unknown): v is ListingEvent[] => arrOf<ListingEvent>(v, (x) => typeof x.store_id === "string" && (x.action === "list" || x.action === "unlist"));
