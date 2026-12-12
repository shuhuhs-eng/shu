import { OVERVIEW_MAX_STORES } from "@/lib/salon/overview";
import Link from "next/link";
import { MessageEntry } from "@/components/conversations/message-entry";
import { loadUnreadCount } from "@/lib/conversations/load";
import { formatExperienceInline } from "@/lib/profile/experience-years";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { listMyPartyReports } from "@/lib/party-reports/actions";
import { MyPartyReports } from "@/components/party-reports/my-party-reports";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { CultureRadarSection } from "@/components/salon-culture/culture-radar";
import { SalonAiNarrative } from "@/components/salon-culture/salon-ai-narrative";
import { TypeBasis } from "@/components/salon-culture/type-basis";
import { ANALYSIS_VERSION } from "@/lib/salon-culture/analysis/v1";
import { deriveSalonTypes, SALON_TYPE_CONTENT } from "@/lib/salon-culture/salon-culture-types";
import type { AiOutputType, Database } from "@/types/database";
import { JOB_CHANGE_INTENT_LABELS } from "@/lib/validation/profile-options";
import { CAREER_GOAL_LABELS, type CareerGoalCode } from "@/lib/match-profile/options";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { EmailNotificationSetting } from "@/components/notifications/email-notification-setting";
import { getNotificationsForBell, getUnreadNotificationRefs } from "@/lib/notifications/get-notifications";
import { CardNotificationBadge } from "@/components/notifications/card-notification-badge";
import { logError } from "@/lib/security/log";

type SalonCultureAiOutputRow = Database["public"]["Tables"]["salon_culture_ai_outputs"]["Row"];
type ReceivedInterest = Database["public"]["Functions"]["get_received_salon_interests"]["Returns"][number];

/**
 * サロン専用マイページ（役割別ルーティング分離・複数role対応）。
 *
 * ★複数role対応での変更点: profile.role ではなく user_roles（そのroleの
 * オンボーディング完了記録）で判定する。サロンroleを完了していない
 * ユーザーがアクセスした場合は、美容師側へ決め打ちで飛ばすのではなく、
 * サロンオンボーディングへ誘導する。
 */
export default async function SalonMyPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const emailPref = (await searchParams)?.email_pref;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/salon/mypage");
  }

  if (!(await hasCompletedRole(supabase, user.id, "salon"))) {
    redirect("/onboarding/salon");
  }
  // メッセージの未読会話数（取得できなければ数を出さない）。
  const conversationUnread = await loadUnreadCount(supabase);
  // 実施結果のご確認（0137）。取得できないときは何も出さない。
  const partyReports = await listMyPartyReports();

  // ★サロン専用AI（salon_culture_ai_outputs、0012_salon_culture_ai_outputs.sql）
  // を取得する。diagnosis_ai_outputs（美容師向けAI・旧サロン向け誤生成AI）
  // からは一切探さない。このページは14問診断（diagnosis_results）を読まない
  // （サロンらしさ salon_culture_profiles だけに依存する）。
  const { data: cultureProfile, error: cultureError } = await supabase
    .from("salon_culture_profiles")
    .select("*")
    .eq("salon_user_id", user.id)
    .maybeSingle();
  // 取得エラーを「未回答」と表示しない（読み込み失敗として別に表示する）。
  if (cultureError) logError("salonMypage.cultureProfile", cultureError);

  // 本人の追加回答（salon-analysis-v1）。店舗の回答とは混ぜない。
  const { data: analysisRow, error: analysisError } = await supabase
    .from("salon_culture_analysis_answers")
    .select("answers, base_snapshot")
    .eq("salon_user_id", user.id)
    .eq("analysis_version", ANALYSIS_VERSION)
    .maybeSingle();
  if (analysisError) logError("salonMypage.cultureAnalysis", analysisError);

  const salonAiByType: Partial<Record<AiOutputType, unknown>> = {};
  let salonAiLoadFailed = false;
  if (cultureProfile) {
    const { data: salonAiOutputs, error: salonAiError } = await supabase
      .from("salon_culture_ai_outputs")
      .select("*")
      .eq("salon_culture_profile_id", cultureProfile.id)
      .eq("prompt_version", "salon-culture-v1")
      .eq("is_current", true);

    if (salonAiError) {
      logError("salonMypage.aiOutputs", salonAiError);
      salonAiLoadFailed = true;
    }
    for (const row of (salonAiOutputs ?? []) as SalonCultureAiOutputRow[]) {
      salonAiByType[row.output_type] = row.response;
    }
  }

  // サロン8タイプはDBへ追加保存せず、保存済みの12軸から表示時にだけ算出する。
  // 既存の判定ロジック・マッチング・RPCには影響を与えない。
  const salonTypeClassification =
    cultureProfile?.status === "completed" ? deriveSalonTypes(cultureProfile.culture_axes ?? {}) : null;

  const { data: salon, error: salonError } = await supabase
    .from("salon_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  if (salonError) logError("salonMypage.salonProfile", salonError);

  // 「プレビュー」の対象店舗。既存RLS（is_store_accessible）で見える店舗だけが返る。
  // 取得失敗は「店舗なし」とも「未作成」とも別に扱う（旧プロフィールへ黙って切り替えない）。
  // ★店舗が何百あっても重くならないよう、概要には先頭5店舗だけを取得する（総数は件数だけを数える）。残りは「すべての店舗を見る」（会社・店舗管理）。
  const { data: previewStores, count: storeTotalCount, error: previewStoresError } = await supabase
    .from("salon_stores")
    .select("id, store_name", { count: "exact" })
    .order("store_name", { ascending: true })
    .order("id", { ascending: true })
    .range(0, OVERVIEW_MAX_STORES - 1);
  if (previewStoresError) logError("salonMypage.previewStores", previewStoresError);

  const storeList = previewStoresError ? [] : (previewStores ?? []);
  const totalStores = previewStoresError ? 0 : (storeTotalCount ?? storeList.length);
  type StoreProfileSummary = {
    store_id: string;
    salon_name: string | null;
    prefecture: string | null;
    city: string | null;
    employee_size_code: string | null;
  };
  // 店舗プロフィール（美容師に表示される内容）。店舗ごとの有無をここで判定する。
  let storeProfiles: StoreProfileSummary[] = [];
  let storeProfilesError = false;
  if (storeList.length > 0) {
    const { data: sps, error: spError } = await supabase
      .from("salon_store_profiles")
      .select("store_id, salon_name, prefecture, city, employee_size_code")
      .in(
        "store_id",
        storeList.map((st) => st.id),
      );
    if (spError) {
      logError("salonMypage.storeProfiles", spError);
      storeProfilesError = true;
    } else {
      storeProfiles = sps ?? [];
    }
  }
  const profileByStore = new Map(storeProfiles.map((sp) => [sp.store_id, sp]));
  const hasStores = totalStores > 0;
  // 概要欄の表示元:
  //   店舗なし → 旧プロフィール（従来どおり） / 店舗1つ → その店舗プロフィール（未作成なら未作成と表示）
  //   店舗複数 → 概要は店舗ごとの一覧（旧プロフィールの内容は出さない）
  const overviewLoadError = Boolean(previewStoresError) || storeProfilesError || (!hasStores && Boolean(salonError));
  const singleStore = totalStores === 1 ? storeList[0] : null;
  const singleStoreProfile = singleStore ? (profileByStore.get(singleStore.id) ?? null) : null;
  const overview = hasStores ? singleStoreProfile : salon;

  let employeeSizeLabel: string | null = null;
  if (overview?.employee_size_code) {
    const { data: sizeRow } = await supabase
      .from("employee_size_master")
      .select("*")
      .eq("code", overview.employee_size_code)
      .maybeSingle();
    employeeSizeLabel = sizeRow?.label ?? null;
  }

  const { data: receivedInterests, error: interestsError } = await supabase.rpc(
    "get_received_salon_interests",
  );
  if (interestsError) {
    logError("SalonMyPage", interestsError);
  }
  const interests: ReceivedInterest[] = receivedInterests ?? [];

  const { notifications, unreadCount } = await getNotificationsForBell(supabase, user.id, "salon");
  const unreadRefs = await getUnreadNotificationRefs(supabase, user.id);

  // ★カード単位バッジ(美容師ごと): 意思表示そのもの
  // (related_entity_type='stylist_interest', related_entity_id=stylist_user_id)の未読を数える。
  function unreadEntitiesForStylist(stylistUserId: string) {
    const entities = [{ type: "stylist_interest", id: stylistUserId }];
    const count = unreadRefs.filter(
      (r) => r.related_entity_type === "stylist_interest" && r.related_entity_id === stylistUserId,
    ).length;
    return { count, entities };
  }

  return (
    <main className="mx-auto max-w-[560px] px-5 py-12">
      <div className="mb-2 flex items-center gap-2.5">
        <span className="eyebrow">Beauty Reach</span>
        <hr className="h-px flex-1 border-0 bg-line" />
        <NotificationBell notifications={notifications} unreadCount={unreadCount} role="salon" />
        <Link href="/" className="text-[12px] font-semibold text-sub underline shrink-0">
          ← HOME
        </Link>
      </div>

      <h1 className="mt-5 font-serif text-2xl font-bold text-ink">マイページ</h1>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-col items-start gap-3 min-[400px]:flex-row min-[400px]:justify-between">
          <div className="min-w-0">
            <p className="eyebrow mb-1">サロン概要</p>
            {overviewLoadError ? (
              <p className="text-[13px] leading-relaxed text-sub">
                サロン情報を読み込めませんでした。画面を更新してもう一度お試しください。
              </p>
            ) : totalStores > 1 ? (
              <p className="text-[13px] leading-relaxed text-sub">
                店舗が複数あります。美容師に表示される内容は、店舗ごとに下で確認・編集できます。
              </p>
            ) : singleStore && !singleStoreProfile ? (
              <>
                <h2 className="font-serif text-xl font-bold text-ink">{singleStore.store_name}</h2>
                <p className="mt-1 text-[13px] text-sub">公開用の店舗プロフィールは、まだ作成されていません。</p>
              </>
            ) : (
              <>
                <h2 className="font-serif text-xl font-bold text-ink">{overview?.salon_name ?? "（サロン名未設定）"}</h2>
                <p className="mt-1 text-[13px] text-sub">
                  {[overview?.prefecture, overview?.city].filter(Boolean).join(" ") || "所在地未設定"}
                </p>
                {employeeSizeLabel && <p className="mt-1 text-[13px] text-sub">従業員数: {employeeSizeLabel}</p>}
              </>
            )}
          </div>
          {!hasStores && (
            <Link href="/salon/profile" className="text-[13px] font-semibold underline shrink-0">
              サロンプロフィールを編集
            </Link>
          )}
        </div>

        {/* 美容師からの見え方（プレビュー）への入口。店舗ごとに別のページで、別店舗の内容は混ぜない。 */}
        <div className="mt-4 border-t border-line pt-4">
          {previewStoresError || storeProfilesError ? (
            <p className="text-[12.5px] leading-relaxed text-sub">
              店舗情報を読み込めませんでした。画面を更新してもう一度お試しください。
            </p>
          ) : storeList.length === 0 ? null : (
            <div className="space-y-4">
              {storeList.map((st) => {
                const many = totalStores > 1;
                const sp = profileByStore.get(st.id) ?? null;
                return (
                  <div key={st.id} className="space-y-2">
                    {many && (
                      <p className="text-[13px] font-bold text-ink">
                        {st.store_name}
                        <span className="ml-2 text-[12px] font-normal text-sub">
                          {sp ? [sp.prefecture, sp.city].filter(Boolean).join(" ") || "所在地未設定" : "店舗プロフィール未作成"}
                        </span>
                      </p>
                    )}
                    {sp ? (
                      <>
                        <Link
                          href={`/salon/stores/${st.id}/preview`}
                          className="flex w-full items-center justify-center rounded-full border border-line bg-surface2 px-5 py-3 text-[13.5px] font-semibold text-ink"
                        >
                          プレビュー
                        </Link>
                        <Link
                          href={`/salon/stores/${st.id}/profile`}
                          className="flex w-full items-center justify-center rounded-full border border-line bg-surface px-5 py-3 text-[13.5px] font-semibold text-ink"
                        >
                          店舗プロフィールを編集
                        </Link>
                      </>
                    ) : (
                      <>
                        <p className="text-[12.5px] leading-relaxed text-sub">
                          この店舗の公開用プロフィールは未作成のため、美容師には表示されません。作成して保存すると、選んだ公開範囲で表示されます。
                        </p>
                        <Link
                          href={`/salon/stores/${st.id}/profile`}
                          className="flex w-full items-center justify-center rounded-full bg-ink px-5 py-3 text-[13.5px] font-semibold text-surface"
                        >
                          店舗プロフィールを作成して保存
                        </Link>
                      </>
                    )}
                  </div>
                );
              })}
              {totalStores > OVERVIEW_MAX_STORES && (
                <div className="rounded-xl border border-line bg-surface2 p-4 text-center" data-testid="overview-more-stores">
                  <p className="text-[13px] font-bold text-ink">登録店舗数：{totalStores}店舗</p>
                  <p className="mt-1 text-[11.5px] text-sub">ここには先頭の{OVERVIEW_MAX_STORES}店舗のみ表示しています。</p>
                  <Link href="/salon/company" className="mt-3 flex w-full items-center justify-center rounded-full border-2 border-ink bg-surface px-5 py-3 text-[13.5px] font-semibold text-ink">
                    すべての店舗を見る
                  </Link>
                </div>
              )}
              <p className="text-[11.5px] leading-relaxed text-sub">
                美容師に表示される店舗の基本情報・ロゴ・写真・リンクは「店舗プロフィールを編集」でまとめて編集します。保存後は「プレビュー」で美容師からの見え方を確認できます。
              </p>
            </div>
          )}
        </div>
      </section>

      {/* ★スカウト機能Ver.1への導線。/stylist/salonsの「サロンを探す」導線に
          対称する形で追加。既存セクション（サロン概要・興味を持ってくれた
          美容師）の間には一切変更を加えていない。 */}
      <div className="mt-4">
        <MessageEntry href="/salon/conversations" unread={conversationUnread} description="美容師とのメッセージ（無料）" />
      </div>
      <Link
        href="/messages"
        className="mt-4 flex w-full items-center justify-center rounded-full border border-line bg-surface px-6 py-3.5 text-[14px] font-semibold text-ink"
      >
        運営からの連絡
      </Link>

      <Link
        href="/salon/stylists"
        className="mt-4 flex min-h-[64px] w-full items-center justify-center rounded-full bg-ink px-6 py-5 text-center text-[17px] font-bold leading-snug text-surface shadow-sm"
      >
        美容師を探す
      </Link>

      {/* ★法人・複数店舗対応Phase 1への導線を1個追加するだけ。既存の
          コンテンツ・DB取得・表示は一切移動・削除していない。 */}
      <Link
        href="/salon/company"
        className="mt-3 flex min-h-[56px] w-full items-center justify-center rounded-full border-2 border-ink bg-surface px-6 py-4 text-center text-[16px] font-bold leading-snug text-ink"
      >
        会社・店舗管理
      </Link>

      {partyReports && partyReports.length > 0 && <MyPartyReports reports={partyReports} />}

      <section id="interests" className="mt-6 rounded-2xl border border-line bg-surface p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="eyebrow mb-1">見学・体験入店の希望</p>
            <h2 className="font-serif text-lg font-bold text-ink">見学を希望してくれた美容師</h2>
          </div>
          <span className="rounded-full bg-surface2 px-3 py-1.5 text-[13px] font-bold text-ink">
            {interests.length}名
          </span>
        </div>

        {interests.length === 0 ? (
          <p className="mt-4 text-[13px] leading-relaxed text-sub">
            現在、届いている意思表示はありません。
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {interests.map((interest) => (
              <article
                key={interest.stylist_user_id}
                className="rounded-xl border border-line bg-surface2 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-serif text-[16px] font-bold text-ink">
                        {interest.public_name ?? "美容師"}
                      </h3>
                      {(() => {
                        const { count, entities } = unreadEntitiesForStylist(interest.stylist_user_id);
                        return <CardNotificationBadge count={count} entities={entities} />;
                      })()}
                    </div>
                    <p className="mt-1 text-[12px] text-sub">
                      {[interest.prefecture, interest.current_position].filter(Boolean).join(" / ") ||
                        "プロフィール情報未設定"}
                    </p>
                  </div>
                  <span className="shrink-0 text-[12px] text-sub">
                    {formatExperienceInline(interest.experience_years)}
                  </span>
                </div>

                {interest.desired_work_location && (
                  <p className="mt-3 text-[12.5px] text-charcoal">
                    希望勤務地: {interest.desired_work_location}
                  </p>
                )}
                <p className="mt-1 text-[12.5px] text-charcoal">
                  {JOB_CHANGE_INTENT_LABELS[interest.job_change_intent]}
                </p>

                {interest.match_profile && (
                  <div className="mt-4 rounded-xl border border-line bg-surface p-4">
                    <p className="eyebrow mb-1">一番変えたいこと</p>
                    <p className="text-[13px] font-bold text-ink">
                      {CAREER_GOAL_LABELS[interest.match_profile.primary_goal as CareerGoalCode] ??
                        interest.match_profile.primary_goal}
                    </p>
                    {interest.match_profile.secondary_goals.length > 0 && (
                      <p className="mt-2 text-[11.5px] leading-relaxed text-sub">
                        ほかに重視: {interest.match_profile.secondary_goals.map((goal) =>
                          CAREER_GOAL_LABELS[goal as CareerGoalCode] ?? goal
                        ).join(" / ")}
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

                {interest.bio && (
                  <p className="mt-3 text-[12.5px] leading-relaxed text-charcoal">{interest.bio}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 「サロンらしさ」ブロック（1つに整理）。
          ・サロンタイプ（既存の12軸から表示時に算出。タイプが出せる場合のみ）
          ・見出し「サロンらしさ」＋5軸レーダー＋回答/更新ボタン（CultureRadarSection）
          ・AI紹介文（SalonAiNarrative）
          旧「サロン診断（6つの才能軸）」（14問診断・/diagnosis/salon）の表示と受診ボタンは、
          数値が能力の点数に見えるため外した（14問の保存データ・計算・DBは残している）。
          回答・更新ボタンは、表示している対象と同じ「サロンらしさ」（/salon/culture）へつなぐ。
          表示は salon_culture_profiles（本人の行）だけに依存し、店舗単位の結果とは混ぜない。 */}
      {salonTypeClassification && (
        <section className="mt-6 rounded-2xl border border-line bg-surface p-6 text-center">
          <p className="eyebrow mb-2">あなたのサロンタイプ</p>
          <div className="mx-auto h-48 w-full max-w-[240px] overflow-hidden rounded-[30px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={SALON_TYPE_CONTENT[salonTypeClassification.mainType].characterImagePath}
              alt={SALON_TYPE_CONTENT[salonTypeClassification.mainType].name}
              className="h-full w-full object-contain"
            />
          </div>
          <h2 className="mt-3 font-serif text-xl font-bold text-ink">
            {SALON_TYPE_CONTENT[salonTypeClassification.mainType].name}
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-charcoal">
            {SALON_TYPE_CONTENT[salonTypeClassification.mainType].description}
          </p>

          <div className="mt-5 border-t border-line pt-4">
            <p className="eyebrow mb-2">サブタイプ</p>
            <p className="text-[14px] font-semibold text-ink">
              <span aria-hidden="true">{SALON_TYPE_CONTENT[salonTypeClassification.subType].icon}</span>{" "}
              {SALON_TYPE_CONTENT[salonTypeClassification.subType].name}
            </p>
          </div>

          <TypeBasis axes={cultureProfile?.culture_axes} />

          <Link
            href="/salon/culture/result"
            className="mt-5 flex w-full items-center justify-center rounded-full bg-ink px-6 py-3 text-[14px] font-semibold text-surface"
          >
            詳しい結果を見る
          </Link>
        </section>
      )}

      <div className="mt-4">
        <CultureRadarSection
          status={cultureProfile?.status ?? null}
          baseAnswers={cultureProfile?.answers}
          supplement={analysisError ? null : (analysisRow ?? null)}
          loadFailed={!!cultureError}
          answerPath="/salon/culture"
          analysisPath="/salon/culture/analysis"
          targetName={salon?.salon_name ?? null}
          targetKind="personal"
        />
      </div>

      {/* サロン専用AI解説。表示は salon_culture_profiles（回答状態）と
          salon_culture_ai_outputs（AI紹介文）だけに依存する（0012）。
          未回答・回答済みで未作成・取得失敗を SalonAiNarrative が区別して表示する。 */}
      <div className="mt-4">
        <SalonAiNarrative
          aiByType={salonAiByType}
          cultureStatus={cultureProfile?.status ?? null}
          loadFailed={salonAiLoadFailed}
        />
      </div>
      <EmailNotificationSetting back="/salon/mypage" result={typeof emailPref === "string" ? emailPref : undefined} />
    </main>
  );
}
