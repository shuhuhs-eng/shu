/**
 * 店舗のサロン診断（文化・タイプ診断）。DB（0132）は、診断が完了していない店舗の「掲載」と「スカウト送信」を止める。
 * 診断前でも、ログイン・プロフィール編集・非公開での途中保存・美容師検索・請求書の確認はできる。
 * 診断の完了判定はDBの store_diagnosis_ready(0132) に一本化する（画面では判定しない）。
 */
export const DIAGNOSIS_LABEL = "サロン診断（文化・タイプ診断）";
export const diagnosisPath = (storeId: string) => `/salon/stores/${storeId}/culture`;
export const STORE_DIAGNOSIS_INCOMPLETE_PUBLISH = `${DIAGNOSIS_LABEL}が未完了のため、公開できません。診断を完了してから公開してください（非公開のままなら、プロフィールの編集と途中保存はできます）。`;
export const STORE_DIAGNOSIS_INCOMPLETE_SCOUT = `${DIAGNOSIS_LABEL}が未完了のため、スカウトを送信できません。診断を完了してください（美容師の検索・確認はできます）。`;

export function isDiagnosisIncompleteError(message: string | null | undefined, hint?: string | null): boolean {
  return /store diagnosis incomplete|store_diagnosis_incomplete/.test(`${hint ?? ""} ${message ?? ""}`);
}

type RpcClient = { rpc: (fn: never, args: never) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

/** true=完了／false=未完了／null=確認できない（DB未適用・通信失敗。画面では止めず、最終判定はDBに任せる）。 */
export async function getStoreDiagnosisReady(supabase: unknown, storeId: string): Promise<boolean | null> {
  try {
    const { data, error } = await (supabase as RpcClient).rpc("store_diagnosis_ready" as never, { p_store_id: storeId } as never);
    if (error || typeof data !== "boolean") return null;
    return data;
  } catch {
    return null;
  }
}

export type DiagnosisState = "ready" | "incomplete";
/** 店舗ごとの診断状況（DB 0132 の salon_store_diagnosis_status）。未適用・失敗は null（画面には出さない）。 */
export async function loadDiagnosisStatus(supabase: unknown, storeIds: string[]): Promise<Record<string, DiagnosisState> | null> {
  if (storeIds.length === 0) return {};
  try {
    const out: Record<string, DiagnosisState> = {};
    for (let i = 0; i < storeIds.length; i += 500) {
      const { data, error } = await (supabase as RpcClient).rpc("salon_store_diagnosis_status" as never, { p_store_ids: storeIds.slice(i, i + 500) } as never);
      if (error || !Array.isArray(data)) return null;
      for (const r of data as Array<{ store_id?: string; state?: string }>) if (typeof r.store_id === "string") out[r.store_id] = r.state === "ready" ? "ready" : "incomplete";
    }
    return out;
  } catch { return null; }
}
/** 会社全体の件数（アクセスできる全店舗）。 */
export async function loadDiagnosisSummary(supabase: unknown): Promise<{ total: number; ready: number; incomplete: number } | null> {
  try {
    const { data, error } = await (supabase as RpcClient).rpc("salon_diagnosis_summary" as never, {} as never);
    const d = data as { total?: unknown; ready?: unknown; incomplete?: unknown } | null;
    if (error || !d || typeof d.total !== "number" || typeof d.ready !== "number" || typeof d.incomplete !== "number") return null;
    return { total: d.total, ready: d.ready, incomplete: d.incomplete };
  } catch { return null; }
}
