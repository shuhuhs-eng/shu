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
