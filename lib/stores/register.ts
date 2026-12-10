import { orgSuspendedMessage } from "@/lib/org/lifecycle";
import type { StoreRowInput } from "./csv";

/** 複数店舗の登録（0122のRPC preview_salon_stores / add_salon_stores の呼び出し）。DB呼び出しは注入し、テストで確認する。権限・重複の最終判断はDB。 */
export type StoreRegisterDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; hint?: string | null } | null }>;
  log: (where: string, error: unknown) => void;
};
export type PreviewRow = { index: number; ok: boolean; error: string | null; key: string };
export const REGISTER_FAILED = "登録に失敗しました。しばらくしてから再度お試しください。";
export const REGISTER_FORBIDDEN = "店舗の登録ができるのは、会社のオーナーと管理者だけです。";
export const REGISTER_ROW_INVALID = "登録できない行があります。プレビューで内容を確認してください。";

function mapError(msg: string): string {
  const suspended = orgSuspendedMessage(msg); if (suspended) return suspended;
  if (/insufficient permission/.test(msg)) return REGISTER_FORBIDDEN;
  if (/row \d+:/.test(msg)) return REGISTER_ROW_INVALID;
  if (/too many rows/.test(msg)) return "一度に登録できるのは500店舗までです。";
  if (/request id reused/.test(msg)) return "同じ操作の内容が変わっています。画面を読み込み直してやり直してください。";
  return REGISTER_FAILED;
}

export async function previewStores(deps: StoreRegisterDeps, orgId: string, rows: StoreRowInput[]): Promise<{ ok: true; rows: PreviewRow[] } | { ok: false; error: string }> {
  const { data, error } = await deps.rpc("preview_salon_stores", { p_org: orgId, p_rows: rows });
  if (error) { deps.log("previewStores", error); return { ok: false, error: mapError(error.message) }; }
  if (!Array.isArray(data) || data.length !== rows.length) { deps.log("previewStores.unconfirmed", new Error("unexpected preview")); return { ok: false, error: REGISTER_FAILED }; }
  return { ok: true, rows: (data as PreviewRow[]).map((r) => ({ index: r.index, ok: r.ok === true, error: r.error ?? null, key: r.key })) };
}

export async function addStores(deps: StoreRegisterDeps, orgId: string, requestId: string, rows: StoreRowInput[]): Promise<{ ok: true; count: number; repeated: boolean; storeIds: string[] } | { ok: false; error: string }> {
  const { data, error } = await deps.rpc(rows.every((row) => row.shampoo_style) ? "add_stores_with_shampoo" : "add_salon_stores", { p_org: orgId, p_request_id: requestId, p_rows: rows });
  if (error) { deps.log("addStores", error); return { ok: false, error: mapError(error.message) }; }
  const d = data as { count?: number; repeated?: boolean; store_ids?: string[] } | null;
  // 件数が送った行数と一致しないときは、成功と表示しない。
  if (!d || d.count !== rows.length || !Array.isArray(d.store_ids) || d.store_ids.length !== rows.length) { deps.log("addStores.unconfirmed", new Error("count mismatch")); return { ok: false, error: "登録の結果を確認できませんでした。店舗一覧で登録済みかご確認ください（同じ操作を再送しても二重には登録されません）。" }; }
  return { ok: true, count: d.count, repeated: d.repeated === true, storeIds: d.store_ids };
}
