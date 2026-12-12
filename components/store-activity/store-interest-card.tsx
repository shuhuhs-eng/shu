import { salonSideMatchUnavailableMessage } from "@/lib/matching/readiness";
import { formatExperienceInline } from "@/lib/profile/experience-years";
import { JOB_CHANGE_INTENT_LABELS } from "@/lib/validation/profile-options";
import { CAREER_GOAL_LABELS, type CareerGoalCode } from "@/lib/match-profile/options";
import { INTEREST_KIND_SHORT, normalizeInterestKind, type InterestKind } from "@/lib/interests/kinds";
import { formatJstDateTime } from "@/lib/store-activity/format";
import type { StoreReceivedInterest } from "@/lib/store-activity/types";
import type { StoreAgeInfo } from "@/lib/age-disclosure/actions";
import { AgeRequestControl } from "@/components/age-disclosure/age-request-control";
import { formatAgeLabel } from "@/lib/profile/birth-date";

type Props = {
  storeId: string;
  interest: StoreReceivedInterest;
  /** 新しい採用活動を受け付けていない店舗か（年齢開示の依頼を止める）。 */
  recruitingPaused?: boolean;
  /** 年齢開示の依頼ができる権限か（閲覧のみの担当者は false。表示上のヒント。最終防衛はDBの can_manage_store_hiring）。 */
  canManage?: boolean;
  /** 年齢情報（get_store_stylist_age_infos）。無い（未対応・取得失敗）ときは年齢を表示しない。 */
  ageInfo?: StoreAgeInfo | null;
  /** 同じ美容師が送った希望の種別ごとの送信日時（無ければ interest 自身の種別・日時）。 */
  kinds?: Array<{ kind: InterestKind; created_at: string }>;
};

/**
 * 見学・体験入店の希望を送ってくれた美容師のカード（店舗側、store単位）。
 * 表示内容は旧マイページの受信カードと同じ考え方で、店舗単位の相性を加える。
 * サロンから美容師へ給与条件を直接提示する機能（給与オファー）は廃止した（連絡は運営が仲介する）。
 */
export function StoreInterestCard({ storeId, interest, recruitingPaused = false, canManage = true, ageInfo = null, kinds }: Props) {
  const ageLabel = ageInfo && ageInfo.age_request_status !== "unavailable" ? formatAgeLabel(ageInfo) : null;
  const mp = interest.match_profile;
  const match = interest.match;

  return (
    <article className="rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-serif text-[16px] font-bold text-ink">{interest.public_name ?? "美容師"}</h3>
          <p className="mt-1 text-[12px] text-sub">
            {[interest.prefecture, interest.current_position].filter(Boolean).join(" / ") ||
              "プロフィール情報未設定"}
          </p>
          {ageLabel && <p className="mt-1 text-[12px] text-charcoal">年齢: {ageLabel}</p>}
          <div className="mt-1 space-y-0.5 text-[10.5px] text-sub">
            {(kinds && kinds.length > 0 ? kinds : [{ kind: normalizeInterestKind(interest.kind), created_at: interest.created_at }]).map((k) => (
              <p key={k.kind}>
                <span data-testid="interest-kind" className="mr-1.5 rounded-full bg-surface2 px-2 py-0.5 text-[10.5px] font-semibold text-charcoal">{INTEREST_KIND_SHORT[k.kind]}の希望</span>
                {formatJstDateTime(k.created_at)} に送信
              </p>
            ))}
          </div>
        </div>
        <div className="shrink-0 text-right">
          {match.available && match.overall_score != null ? (
            <div className="rounded-full px-3 py-1.5 text-center" style={{ backgroundColor: "#EAF3EC" }}>
              <p className="text-[10px] font-semibold text-sub">相性</p>
              <p className="text-[18px] font-bold leading-none" style={{ color: "#2E8B7F" }}>
                {match.overall_score}%
              </p>
            </div>
          ) : (
            <p className="text-[11px] text-sub">{salonSideMatchUnavailableMessage(match.available ? null : match.reason)}</p>
          )}
          <p className="mt-1 text-[12px] text-sub">{formatExperienceInline(interest.experience_years)}</p>
        </div>
      </div>

      {ageInfo && <AgeRequestControl storeId={storeId} stylistUserId={interest.stylist_user_id} status={ageInfo.age_request_status} recruitingPaused={recruitingPaused} canManage={canManage} />}

      {interest.desired_work_location && (
        <p className="mt-3 text-[12.5px] text-charcoal">希望勤務地: {interest.desired_work_location}</p>
      )}
      <p className="mt-1 text-[12.5px] text-charcoal">{JOB_CHANGE_INTENT_LABELS[interest.job_change_intent]}</p>

      {mp && (
        <div className="mt-4 rounded-xl border border-line bg-surface2 p-4">
          <p className="eyebrow mb-1">一番変えたいこと</p>
          <p className="text-[13px] font-bold text-ink">
            {CAREER_GOAL_LABELS[mp.primary_goal as CareerGoalCode] ?? mp.primary_goal}
          </p>
          {mp.secondary_goals.length > 0 && (
            <p className="mt-2 text-[11.5px] leading-relaxed text-sub">
              ほかに重視:{" "}
              {mp.secondary_goals.map((goal) => CAREER_GOAL_LABELS[goal as CareerGoalCode] ?? goal).join(" / ")}
            </p>
          )}
        </div>
      )}

      {interest.specialties.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {interest.specialties.map((specialty) => (
            <span
              key={specialty}
              className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-charcoal"
            >
              {specialty}
            </span>
          ))}
        </div>
      )}

      {interest.bio && <p className="mt-3 text-[12.5px] leading-relaxed text-charcoal">{interest.bio}</p>}
    </article>
  );
}
