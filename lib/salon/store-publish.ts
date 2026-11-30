import { DIAGNOSIS_LABEL } from "@/lib/salon/store-diagnosis";

/**
 * 店舗プロフィールを「公開」にするために必要な6項目（DB の _store_profile_complete（0122）と同じ条件）:
 * サロン名・都道府県・市区町村・住所・規模（従業員数）・店舗紹介。いずれも、前後の空白を除いて空でないこと。
 * 非公開のままの保存には、この条件は適用しない。
 */
export const PUBLISH_REQUIRED_FIELDS = [
  { key: "salonName", label: "店舗名（サロン名）" },
  { key: "prefecture", label: "都道府県" },
  { key: "city", label: "市区町村" },
  { key: "streetAddress", label: "番地・建物名（住所）" },
  { key: "employeeSizeCode", label: "従業員数（規模）" },
  { key: "bio", label: "店舗紹介" },
] as const;

export type PublishFieldKey = (typeof PUBLISH_REQUIRED_FIELDS)[number]["key"];
export type PublishMissingKey = PublishFieldKey | "diagnosis";

type Values = Partial<Record<PublishFieldKey, string | null | undefined>> & { visibility?: string | null };

/** 公開に足りない項目（画面の項目名）。公開以外（非公開）を保存するときは常に空。 */
export function missingForPublish(v: Values, opts?: { diagnosisReady?: boolean | null }): Array<{ key: PublishMissingKey; label: string }> {
  if (v.visibility !== "PUBLIC") return [];
  const out: Array<{ key: PublishMissingKey; label: string }> = PUBLISH_REQUIRED_FIELDS.filter((f) => (v[f.key] ?? "").toString().trim() === "").map((f) => ({ key: f.key, label: f.label }));
  // サロン診断（DB 0132）。null（確認できない）のときは画面では止めない（最終判定はDB）。
  if (opts?.diagnosisReady === false) out.push({ key: "diagnosis", label: DIAGNOSIS_LABEL });
  return out;
}

export function publishMissingMessage(missing: Array<{ label: string }>): string {
  return `公開するには、次の項目の入力が必要です：${missing.map((m) => m.label).join("、")}。入力するか、公開範囲を「非公開」にして保存してください（非公開なら途中までの保存ができます）。`;
}
