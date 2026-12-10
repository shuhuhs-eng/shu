import { formatAgeLabel } from "@/lib/profile/birth-date";
import type { StylistPublicViewData } from "@/components/profile/stylist-public-view";
import type { PublicStylistForScout } from "@/lib/scouts/types";
import type { EmploymentType, JobChangeIntent } from "@/types/database";
import { MATCH_AXIS_LABELS, type StylistSalonMatchAxisScores } from "@/lib/matching/types";

/** get_public_stylists_for_scout の1行 → 公開プロフィール表示（StylistPublicView）の入力。店舗画面・店舗共通一覧で同じ見え方にする。 */
export function toStylistPublicViewData(stylist: PublicStylistForScout, avatarUrl: string | null): StylistPublicViewData {
  return {
    publicName: stylist.public_name,
    prefecture: stylist.prefecture,
    currentPosition: stylist.current_position,
    experienceYears: stylist.experience_years,
    shampooStyle: stylist.shampoo_style,
    desiredWorkLocation: stylist.desired_work_location,
    jobChangeIntent: stylist.job_change_intent,
    specialties: stylist.specialties,
    bio: stylist.bio,
    // 0070適用後のRPCだけが返す項目。キーが無い（未適用）ときは従来の項目だけを表示する。
    extended: "employment_type" in stylist,
    avatarUrl,
    employmentType: stylist.employment_type ?? null,
    instagramHandle: stylist.instagram_handle ?? null,
    valuePriorities: stylist.value_priorities ?? null,
    ageLabel: formatAgeLabel(stylist),
  };
}

const JOB_CHANGE_INTENTS: readonly JobChangeIntent[] = ["active", "passive", "not_looking"];
const EMPLOYMENT_TYPES: readonly EmploymentType[] = ["full_time", "part_time", "contract", "freelance", "owner", "other"];
const str = (v: unknown) => (typeof v === "string" ? v : null);

/**
 * inbox_get_visit_stylist_profile（0139）の戻り値 → 公開プロフィール表示の入力。
 * 決まった公開項目だけを取り出す（RPCが将来ほかの項目を返しても、ここで列挙した項目以外は表示しない。連絡先は出さない）。
 * 戻り値がオブジェクトでなければnull（表示しない）。
 */
export function inboxProfileToViewData(raw: unknown): StylistPublicViewData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const intent = str(r.jobChangeIntent);
  const employment = str(r.employmentType);
  const extended = "employmentType" in r;
  return {
    publicName: str(r.publicName),
    prefecture: str(r.prefecture),
    currentPosition: str(r.currentPosition),
    experienceYears: typeof r.experienceYears === "number" ? r.experienceYears : null,
    shampooStyle: str(r.shampooStyle),
    desiredWorkLocation: str(r.desiredWorkLocation),
    jobChangeIntent: intent && (JOB_CHANGE_INTENTS as readonly string[]).includes(intent) ? (intent as JobChangeIntent) : null,
    specialties: Array.isArray(r.specialties) ? r.specialties.filter((s): s is string => typeof s === "string") : [],
    bio: str(r.bio),
    extended,
    avatarUrl: null,
    employmentType: employment && (EMPLOYMENT_TYPES as readonly string[]).includes(employment) ? (employment as EmploymentType) : null,
    // 連絡の画面では、連絡先になり得る項目（Instagram）は返っても表示しない（やり取りは運営を介す）。
    instagramHandle: null,
    valuePriorities: Array.isArray(r.valuePriorities) ? r.valuePriorities.filter((s): s is string => typeof s === "string") : null,
    ageLabel: str(r.ageLabel),
  };
}

/**
 * inbox_get_visit_stylist_profile（0140）の match → 相性の表示。DBが受信者本人の権限で計算した結果だけを使う
 * （美容師・店舗のIDは受け取らない）。8軸がそろった数値でなければ null（「算出されていません」と表示する）。
 */
export function inboxProfileMatch(raw: unknown): { overall_score: number; axis_scores: StylistSalonMatchAxisScores } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  const axes = m.axis_scores;
  if (m.available !== true || typeof m.overall_score !== "number" || !axes || typeof axes !== "object") return null;
  const a = axes as Record<string, unknown>;
  if (!(Object.keys(MATCH_AXIS_LABELS) as string[]).every((k) => typeof a[k] === "number")) return null;
  return { overall_score: m.overall_score, axis_scores: a as unknown as StylistSalonMatchAxisScores };
}
