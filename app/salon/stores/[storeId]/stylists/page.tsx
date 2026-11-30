import { fetchPublicStylistsForScout } from "@/lib/scouts/public-stylists";
import { resolveCandidateLoad, CANDIDATE_LOAD_FAILED_MESSAGE, CANDIDATE_EMPTY_MESSAGE } from "@/lib/scouts/candidate-load";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { calculateStoreStylistMatch } from "@/lib/matching/actions";
import { getStoreScouts, getStoreScoutQuota } from "@/lib/store-activity/actions";
import { getStoreRecruitingAccess } from "@/lib/contracts/recruiting-access-actions";
import { canManageStoreHiringHint } from "@/lib/hiring/permissions";
import { RECRUITING_PAUSED_MESSAGE } from "@/lib/contracts/recruiting-access";
import { ScoutAllowance } from "@/components/store-activity/scout-allowance";
import { StoreStylistCard } from "@/components/scouts/store-stylist-card";
import type { PublicStylistForScout } from "@/lib/scouts/types";
import { AVATAR_SIGNED_URL_EXPIRES_IN } from "@/lib/storage/avatar";
import { areaSearchV2Enabled } from "@/lib/area/feature-flag";
import { parseCodesParam, parseModeParam } from "@/lib/area/query-params";
import { DiagnosisRequiredNotice } from "@/components/salon/diagnosis-required-notice";
import { getStoreDiagnosisReady } from "@/lib/salon/store-diagnosis";
import { AreaCandidatesBody } from "./area-candidates";

type Props = {
  params: Promise<{ storeId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * 店舗単位「美容師を探す」画面（/salon/stores/[storeId]/stylists、
 * 法人・複数店舗対応 Phase 5）。
 *
 * ★アクセス権: layout.tsxと同じく、salon_storesへの直接SELECT
 * （RLS salon_stores_select_accessible = is_store_accessible(id)）の
 * 結果だけで判定する。独自の権限ロジックは実装しない。
 *
 * ★候補美容師データ: get_public_stylists_for_scout()（0025、単純なSELECT
 * RPC・副作用なし）を再利用する。ただしこのRPCが返すmatch（旧salon_user_id
 * 基準の相性）は破棄し、代わりにcalculate_store_stylist_match(storeId,
 * stylistUserId)で店舗単位の相性を1候補ごとに計算し直す。
 *
 * ★直近の回答状況の表示はget_store_scouts(storeId)（0036）を使う。同じ
 * 店舗にアクセスできる別の担当者が送ったScoutも店舗単位で反映される
 * （scoutsテーブルの直接SELECTは送った本人の分しか見えないため使わない）。
 *
 * ★送信はsendStoreScout（send_scout_v2）のみ。storeIdは常にURL
 * params.storeIdを使い、salon_user_id・salon_onboarding_assignmentsから
 * 推測しない（2店舗目でも同じ仕組みで成立する）。
 */
export default async function StoreStylistsPage({ params, searchParams }: Props) {
  const { storeId } = await params;
  const sp = (await searchParams) ?? {};
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=/salon/stores/${storeId}/stylists`);
  }

  if (!(await hasCompletedRole(supabase, user.id, "salon"))) {
    redirect("/onboarding/salon");
  }

  const { data: store, error: storeError } = await supabase
    .from("salon_stores")
    .select("*")
    .eq("id", storeId)
    .maybeSingle();

  if (storeError || !store) {
    redirect("/salon/company");
  }

  const diagnosisReady = await getStoreDiagnosisReady(supabase, storeId);   // false=未完了（スカウトは送れない。検索・確認はできる）

  if (areaSearchV2Enabled()) {
    // 地域検索 v2（フラグ既定オフ）。候補の取得・並び・相性はDBのget_scout_candidates_v2が決める。
    const { paused } = await getStoreRecruitingAccess(storeId);
    const manage = await canManageStoreHiringHint(supabase, user.id, storeId, store.organization_id);
    const quotaV2 = await getStoreScoutQuota(storeId);
    return (
      <main className="mx-auto max-w-[640px] px-5 py-12">
        <div className="mb-7 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach</span><hr className="h-px flex-1 border-0 bg-line" /></div>
        <Link href={`/salon/stores/${storeId}`} className="text-[13px] font-semibold text-sub underline">← {store.store_name} に戻る</Link>
        <p className="eyebrow mb-2 mt-5">美容師を探す</p>
        <h1 className="font-serif text-2xl font-bold text-ink">{store.store_name}</h1>
        <p className="mt-3 text-[13px] leading-relaxed text-charcoal">公開している美容師の中から、この店舗との相性を確認してスカウトを送れます。</p>
        {paused && <p role="status" className="mt-6 rounded-lg bg-surface2 px-4 py-3 text-[12.5px] leading-relaxed text-charcoal">{RECRUITING_PAUSED_MESSAGE}。スカウトの送信はできません。</p>}
        {diagnosisReady === false && <DiagnosisRequiredNotice storeId={storeId} purpose="scout" />}
        <div className="mt-6"><ScoutAllowance storeId={storeId} quota={quotaV2} /></div>
        <AreaCandidatesBody supabase={supabase} storeId={storeId} mode={parseModeParam(sp.mode)} codes={parseCodesParam(sp.codes, 10)} canManage={manage} recruitingPaused={paused} />
      </main>
    );
  }

  const { data: stylistsData, error } = await fetchPublicStylistsForScout(supabase, storeId);
  if (error) {
    console.error("[StoreStylistsPage] get_public_stylists_for_scout failed", { message: error.message, code: error.code });
  }
  // 取得失敗は「0件」と区別する（失敗時は候補の相性取得・並べ替えを行わず、失敗の文言だけを出す）。
  const candidateLoad = resolveCandidateLoad({ data: stylistsData, error });
  const stylists: PublicStylistForScout[] = candidateLoad.ok ? candidateLoad.stylists : [];

  // プロフィール画像の署名付きURL（0070適用後のみavatar_pathが返る。公開美容師の「現在の画像1枚」だけ読める権限をDB側で付与）。
  const avatarUrlByStylist = new Map<string, string>();
  const avatarEntries = stylists.filter((s) => s.avatar_path).map((s) => ({ id: s.stylist_user_id, path: s.avatar_path as string }));
  if (avatarEntries.length > 0) {
    const { data: signed } = await supabase.storage.from("avatars").createSignedUrls(avatarEntries.map((e) => e.path), AVATAR_SIGNED_URL_EXPIRES_IN);
    for (const row of signed ?? []) {
      const entry = avatarEntries.find((e) => e.path === row.path);
      if (entry && row.signedUrl && !row.error) avatarUrlByStylist.set(entry.id, row.signedUrl);
    }
  }

  // ★直近の回答状況表示用。get_store_scoutsは新しい順（sent_at desc）で返す。
  const sentScouts = (await getStoreScouts(storeId)) ?? [];
  const latestScoutByStylist = new Map<string, (typeof sentScouts)[number]>();
  for (const s of sentScouts) {
    if (!latestScoutByStylist.has(s.stylist_user_id)) latestScoutByStylist.set(s.stylist_user_id, s);
  }

  // 店舗単位の相性を候補ごとに計算する（既存/stylist/salons・/salon/stylists
  // と同じ、Promise.allによる並列RPC呼び出しパターン）。
  const matches = await Promise.all(
    stylists.map((s) => calculateStoreStylistMatch(storeId, s.stylist_user_id)),
  );

  // 今月のスカウト残数（get_store_scout_quota、読み取り専用）。
  const quota = await getStoreScoutQuota(storeId);

  // 新しい採用活動を受け付けていない店舗では、新規Scoutの送信を事前に止める（最終防衛はDB）。
  const { paused: recruitingPaused } = await getStoreRecruitingAccess(storeId);
  // 閲覧のみの担当者には、スカウト送信・年齢開示依頼の操作を出さない（表示上のヒント。最終防衛はDB）。
  const canManage = await canManageStoreHiringHint(supabase, user.id, storeId, store.organization_id);

  const rankedStylists = stylists
    .map((stylist, index) => ({ stylist, match: matches[index], originalIndex: index }))
    .sort((a, b) => {
      const aScore = a.match?.available ? a.match.overall_score : -1;
      const bScore = b.match?.available ? b.match.overall_score : -1;
      return bScore - aScore || a.originalIndex - b.originalIndex;
    });

  return (
    <main className="mx-auto max-w-[640px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5">
        <span className="eyebrow">Beauty Reach</span>
        <hr className="h-px flex-1 border-0 bg-line" />
      </div>

      <Link href={`/salon/stores/${storeId}`} className="text-[13px] font-semibold text-sub underline">
        ← {store.store_name} に戻る
      </Link>

      <p className="eyebrow mb-2 mt-5">美容師を探す</p>
      <h1 className="font-serif text-2xl font-bold text-ink">{store.store_name}</h1>
      <p className="mt-3 text-[13px] leading-relaxed text-charcoal">
        公開している美容師の中から、この店舗との相性を確認してスカウトを送れます。
      </p>

      {recruitingPaused && (
        <p role="status" className="mt-6 rounded-lg bg-surface2 px-4 py-3 text-[12.5px] leading-relaxed text-charcoal">
          {RECRUITING_PAUSED_MESSAGE}。スカウトの送信はできません。
        </p>
      )}

      {diagnosisReady === false && <DiagnosisRequiredNotice storeId={storeId} purpose="scout" />}

      <div className="mt-6">
        <ScoutAllowance storeId={storeId} quota={quota} />
      </div>

      {!candidateLoad.ok ? (
        <p role="alert" className="mt-8 rounded-lg bg-surface2 px-4 py-3 text-center text-[13px] text-charcoal">{CANDIDATE_LOAD_FAILED_MESSAGE}</p>
      ) : rankedStylists.length === 0 ? (
        <p className="mt-8 text-center text-[13px] text-sub">{CANDIDATE_EMPTY_MESSAGE}</p>
      ) : (
        <div className="mt-8 space-y-4">
          {rankedStylists.map(({ stylist, match }) => (
            <StoreStylistCard
              key={stylist.stylist_user_id}
              storeId={storeId}
              recruitingPaused={recruitingPaused}
              canManage={canManage}
              stylist={stylist}
              avatarUrl={avatarUrlByStylist.get(stylist.stylist_user_id) ?? null}
              match={match}
              latestScout={latestScoutByStylist.get(stylist.stylist_user_id) ?? null}
            />
          ))}
        </div>
      )}
    </main>
  );
}
