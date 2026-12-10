import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { StylistPublicView } from "@/components/profile/stylist-public-view";
import { fetchPublicStylistsForScout, signPublicStylistAvatars } from "@/lib/scouts/public-stylists";
import { resolveCandidateLoad, CANDIDATE_LOAD_FAILED_MESSAGE, CANDIDATE_EMPTY_MESSAGE } from "@/lib/scouts/candidate-load";
import { toStylistPublicViewData } from "@/lib/scouts/public-view-data";
import type { PublicStylistForScout } from "@/lib/scouts/types";

/**
 * 「美容師を探す」（/salon/stylists、マイページからの入口）。
 *
 * ★0139: 店舗詳細を経由せず、この画面に公開中の美容師を直接一覧する。
 *   - 一覧は get_public_stylists_for_scout(p_store_id: null)（店舗共通）。表示は既存の公開プロフィール部品
 *     （StylistPublicView）をそのまま使う。店舗に承認された実年齢は含まれない（店舗を指定しないため）。
 *   - この画面ではスカウト送信・年齢開示依頼・店舗別の相性計算は行わない（旧send_scoutも呼ばない）。
 *     それらは対象店舗を選んで既存の /salon/stores/[storeId]/stylists（send_scout_v2・店舗単位の枠）で行う。
 *   - 店舗の候補は salon_stores への直接SELECT（RLS salon_stores_select_accessible）の結果だけ。
 *     「たぶんこの店舗」と推測して自動で振り分けない。
 */
export default async function SalonStylistsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/salon/stylists");
  }

  if (!(await hasCompletedRole(supabase, user.id, "salon"))) {
    redirect("/onboarding/salon");
  }

  const [candidates, storesRes] = await Promise.all([
    fetchPublicStylistsForScout(supabase, null),
    supabase.from("salon_stores").select("id, store_name").order("store_name"),
  ]);
  if (candidates.error) {
    console.error("[SalonStylistsPage] get_public_stylists_for_scout failed", { message: candidates.error.message, code: candidates.error.code });
  }
  // 取得失敗は「0件」と区別する。
  const candidateLoad = resolveCandidateLoad({ data: candidates.data, error: candidates.error });
  const stylists: PublicStylistForScout[] = candidateLoad.ok ? candidateLoad.stylists : [];
  const avatarUrlByStylist = await signPublicStylistAvatars(supabase, stylists);
  const stores = storesRes.error ? null : (storesRes.data ?? []);

  return (
    <main className="mx-auto max-w-[640px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5">
        <span className="eyebrow">Beauty Reach</span>
        <hr className="h-px flex-1 border-0 bg-line" />
      </div>

      <Link href="/salon/mypage" className="text-[13px] font-semibold text-sub underline">
        ← マイページに戻る
      </Link>

      <p className="eyebrow mb-2 mt-5">美容師を探す</p>
      <h1 className="font-serif text-2xl font-bold text-ink">公開中の美容師</h1>
      <p className="mt-3 text-[13px] leading-relaxed text-charcoal">
        公開している美容師のプロフィールを、店舗を選ばずに確認できます。店舗ごとの相性の確認やスカウトの送信は、下で対象の店舗を選んでください。
      </p>

      <section aria-labelledby="pick-store-h" className="mt-6 rounded-2xl border border-line bg-surface p-4" data-testid="store-picker">
        <h2 id="pick-store-h" className="text-[13px] font-bold text-ink">店舗を選んで相性確認・スカウト</h2>
        {stores === null ? (
          <p role="alert" className="mt-2 text-[12.5px] text-[#8A2E2E]">店舗を取得できませんでした。時間をおいて、もう一度お試しください。</p>
        ) : stores.length === 0 ? (
          <p className="mt-2 text-[12.5px] text-sub">
            利用できる店舗がありません。<Link href="/salon/company" className="font-semibold text-ink underline">会社・店舗管理</Link>から店舗を確認してください。
          </p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-2">
            {stores.map((store) => (
              <li key={store.id}>
                <Link
                  href={`/salon/stores/${store.id}/stylists`}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-surface2 px-4 text-[13px] font-semibold text-ink"
                >
                  {store.store_name} で相性を見る・スカウト ›
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!candidateLoad.ok ? (
        <p role="alert" className="mt-8 rounded-lg bg-surface2 px-4 py-3 text-center text-[13px] text-charcoal">{CANDIDATE_LOAD_FAILED_MESSAGE}</p>
      ) : stylists.length === 0 ? (
        <p className="mt-8 text-center text-[13px] text-sub">{CANDIDATE_EMPTY_MESSAGE}</p>
      ) : (
        <>
          <p className="mt-8 text-[12px] text-sub">{stylists.length}人の美容師が公開中です。</p>
          <ul className="mt-3 space-y-4" data-testid="public-stylist-list">
            {stylists.map((stylist) => (
              <li key={stylist.stylist_user_id} className="rounded-2xl border border-line bg-surface p-5">
                <StylistPublicView data={toStylistPublicViewData(stylist, avatarUrlByStylist.get(stylist.stylist_user_id) ?? null)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
