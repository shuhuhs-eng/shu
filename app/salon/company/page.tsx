import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { hasCompanyLevelRole } from "@/lib/hiring/permissions";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { getNotificationsForBell } from "@/lib/notifications/get-notifications";
import { activeCount, countByStatus, getCompanyHiringScope, loadCompanyHiring } from "@/lib/hiring/company";
import { canViewCompanyBilling } from "@/lib/billing/permissions";
import { getCompanySuccessFees } from "@/lib/billing/actions";
import { summarizeFees } from "@/lib/billing/summary";
import { StoreDirectory, type StoreDirectoryItem } from "@/components/salon-company/store-directory";
import { multiStoreRegistrationEnabled, nameChangeControlEnabled, storeListingControlEnabled } from "@/lib/billing/hire-flags";
import { logError } from "@/lib/security/log";
import { loadSuspension } from "@/lib/org/lifecycle";
import { SuspensionBanner } from "@/components/salon-company/suspension-banner";
import { loadStoresPage, parseStoreQuery, STORE_PAGE_SIZE } from "@/lib/stores/page";
import { loadDiagnosisStatus, loadDiagnosisSummary } from "@/lib/salon/store-diagnosis";
import { StoreDirectoryPaged } from "@/components/salon-company/store-directory-paged";

/**
 * 会社ダッシュボード（法人・複数店舗対応 Phase 1）。
 *
 * ★role guard: 既存の/salon/mypage等と同じ多重防御パターン
 * （middlewareには今回追加していないが、ページ自体でsalon roleの完了を
 * 確認する。lib/supabase/middleware.tsは今回変更していない）。
 *
 * ★店舗一覧の取得方法（重要）: ここでは権限ロジックを一切複製していない。
 * salon_stores・salon_organizationsのSELECTは、0026で定義済みのRLS
 * （salon_stores_select_accessible・salon_organizations_select_member、
 * いずれもis_store_accessible()/is_organization_member()を内部で使う）が
 * 「このユーザーがアクセスできる行だけ」を自動的に絞り込むため、素直に
 * SELECTするだけでよい。company_owner/company_admin/recruiting_adminは
 * 所属会社の全店舗、area_manager/store_manager/recruiter/viewerは
 * store_membersで割り当てられた店舗のみが、この時点で既に正しく
 * 絞り込まれた状態で返ってくる。
 *
 * ★既存機能への影響: scouts/salary_offers/stylist_salon_interests/
 * salon_scout_quotas/matching RPC/salon_profiles/salon_culture_profiles/
 * notificationsはいずれも参照していない。salon_organizations/salon_stores
 * は既存のどの機能からも参照されていない独立したテーブルのため、
 * このページの追加が既存動作に影響することはない。
 *
 * ★検索機能について: 今回は実装しないが、storeListは単純な配列のため、
 * 将来クライアント側フィルタ（店舗名でのインクリメンタル検索等）や
 * サーバー側検索パラメータを追加する際も、この配列をそのまま絞り込む
 * だけで拡張できる構造にしてある。
 */
export default async function SalonCompanyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/salon/company");
  }

  if (!(await hasCompletedRole(supabase, user.id, "salon"))) {
    redirect("/onboarding/salon");
  }

  // 店舗一覧はDBでページ分割（0128）。DBが未対応の間（unavailable）だけ、従来どおり全店舗を取得して表示する。
  const storeQuery = parseStoreQuery(sp);
  const paged = await loadStoresPage(supabase, storeQuery);
  if (!paged.ok && paged.reason === "error") logError("salonCompany.storesPage", new Error("stores page failed"));
  const usePaged = paged.ok;
  if (paged.ok && paged.data.rows.length === 0 && paged.data.total > 0 && storeQuery.page > 1) {
    // 範囲外のページ（絞り込み後に件数が減った等）は最終ページへ寄せる。
    const last = Math.max(1, Math.ceil(paged.data.total / STORE_PAGE_SIZE));
    redirect(`/salon/company?${new URLSearchParams({ ...(storeQuery.q ? { q: storeQuery.q } : {}), ...(storeQuery.region ? { region: storeQuery.region } : {}), ...(storeQuery.listing !== "all" ? { status: storeQuery.listing } : {}), page: String(last) }).toString()}`);
  }
  const { data: stores } = usePaged || !paged.ok && paged.reason === "error"
    ? { data: [] as { id: string; organization_id: string; store_name: string; usage_status: string }[] }
    : await supabase.from("salon_stores").select("*").order("store_name", { ascending: true });
  const storeList = stores ?? [];

  // 会社横断の採用ダッシュボードへの導線は、会社レベルの役割がある人にだけ出す。
  // 通知（採用進捗の辞退など）もここから確認できるようにする。
  const [showHiringDashboard, { notifications, unreadCount }] = await Promise.all([
    hasCompanyLevelRole(supabase, user.id),
    getNotificationsForBell(supabase, user.id),
  ]);

  // 採用KPI（会社レベルの役割のみ）と請求KPI（company_owner / company_admin のみ）。
  // 取得できなかった場合は数字を出さず、リンクだけ残す（0件と誤表示しない）。
  const showBilling = showHiringDashboard ? await canViewCompanyBilling(supabase, user.id) : false;
  const [hiringKpis, billingKpis] = await Promise.all([
    showHiringDashboard
      ? (async () => {
          const scope = await getCompanyHiringScope(supabase, user.id);
          if (!scope || scope.length === 0) return null;
          const { rows, failedStores } = await loadCompanyHiring(scope);
          if (failedStores.length > 0) return null;
          const counts = countByStatus(rows);
          return [
            { label: "選考中", value: activeCount(counts) },
            { label: "面談予定", value: counts.interview_scheduled ?? 0 },
            { label: "採用", value: counts.hired ?? 0 },
          ];
        })()
      : Promise.resolve(null),
    showBilling
      ? (async () => {
          const fees = await getCompanySuccessFees();
          if (!fees) return null;
          const summary = summarizeFees(fees);
          return [
            { label: "請求確認中", value: summary.counts.pending_confirmation },
            { label: "請求額確定", value: summary.counts.confirmed },
            { label: "請求済み", value: summary.counts.invoiced },
            { label: "入金済み", value: summary.counts.paid },
          ];
        })()
      : Promise.resolve(null),
  ]);

  const orgIds = [...new Set(storeList.map((s) => s.organization_id))];
  const { data: orgs } = orgIds.length > 0
    ? await supabase.from("salon_organizations").select("*").in("id", orgIds)
    : { data: [] };
  const orgNameById = new Map((orgs ?? []).map((o) => [o.id, o.name]));
  // 利用停止中の会社があれば案内（表示のみ。停止の強制はDB。0130が未適用・失敗のときは何も出さない）。
  const suspensions = await Promise.all(orgIds.slice(0, 10).map((id) => loadSuspension(supabase, id)));
  const anySuspended = suspensions.some((s) => s?.suspended === true);

  // 店舗ごとの所在地・プロフィールの状態（既存の店舗プロフィールから。RLSで見られる店舗の分だけ返る）。
  // 取得に失敗したときは所在地・状態を出さない（「未作成」と誤表示しない）。
  let profileByStore: Map<string, { prefecture: string | null; city: string | null; visibility: string }> | null = null;
  if (storeList.length > 0) {
    const { data: sps, error: spError } = await supabase
      .from("salon_store_profiles")
      .select("store_id, prefecture, city, visibility")
      .in(
        "store_id",
        storeList.map((s) => s.id),
      );
    if (spError) logError("salonCompany.storeProfiles", spError);
    else profileByStore = new Map((sps ?? []).map((sp) => [sp.store_id, sp]));
  }
  // 店舗ごとのサロン診断の状況（DB 0132。未適用・失敗のときは出さない）と、全店舗の件数。
  const diagIds = paged.ok ? paged.data.rows.map((r) => r.id) : storeList.map((st) => st.id);
  const [diagStatus, diagSummary] = await Promise.all([loadDiagnosisStatus(supabase, diagIds), loadDiagnosisSummary(supabase)]);
  const directoryItems: StoreDirectoryItem[] = storeList.map((store) => {
    const sp = profileByStore?.get(store.id) ?? null;
    return {
      id: store.id,
      name: store.store_name,
      organizationName: orgNameById.get(store.organization_id) ?? "会社情報なし",
      location: sp ? [sp.prefecture, sp.city].filter(Boolean).join(" ") || null : null,
      usageActive: store.usage_status === "active",
      diagnosis: diagStatus?.[store.id] ?? null,
      profileState: profileByStore === null ? null : !sp ? "none" : sp.visibility === "PUBLIC" ? "public" : "private",
    };
  });

  return (
    <main className="mx-auto max-w-[560px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5">
        <span className="eyebrow">Beauty Reach</span>
        <hr className="h-px flex-1 border-0 bg-line" />
        <NotificationBell notifications={notifications} unreadCount={unreadCount} role="salon" />
      </div>

      {anySuspended && <SuspensionBanner canViewBilling={showBilling} />}
      <p className="eyebrow mb-2">会社・店舗管理</p>
      <h1 className="font-serif text-2xl font-bold text-ink">会社ダッシュボード</h1>
      <p className="mt-3 text-[13px] leading-relaxed text-charcoal">
        所属している店舗の一覧です。店舗を選ぶと、その店舗専用のダッシュボードへ移動します。
      </p>

      <section className="mt-6" aria-labelledby="store-list-heading">
        <h2 id="store-list-heading" className="mb-3 font-serif text-[17px] font-bold text-ink">
          店舗一覧
        </h2>
        {diagSummary && diagSummary.total > 0 && (
          <p data-testid="diagnosis-summary" className="mb-3 rounded-xl bg-surface2 px-4 py-3 text-[12.5px] leading-relaxed text-charcoal">
            サロン診断: 完了 {diagSummary.ready}店舗／未完了 {diagSummary.incomplete}店舗（全{diagSummary.total}店舗）。診断は店舗ごとに行い、未完了の店舗は掲載とスカウト送信ができません。診断前でも、プロフィール編集・美容師検索・請求書の確認はできます。
          </p>
        )}
        {showBilling && multiStoreRegistrationEnabled() && (
          <p className="mb-3"><Link href="/salon/company/stores/new" className="text-[13px] underline">＋ 店舗を追加する（1件ずつ／CSV一括）</Link></p>
        )}
        {nameChangeControlEnabled() && (
          <p className="mb-3"><Link href="/salon/company/names" className="text-[13px] underline">会社名・店舗名の変更を申請する／申請状況を見る</Link></p>
        )}
        {showBilling && storeListingControlEnabled() && (paged.ok ? paged.data.all_total : storeList.length) > 0 && (
          <p className="mb-3"><Link href="/salon/company/stores/stop-all" className="text-[13px] font-semibold text-[#8A2E2E] underline">すべての店舗の掲載を停止する（確認画面へ）</Link></p>
        )}
        {paged.ok ? (
          <StoreDirectoryPaged page={paged.data} query={storeQuery} listingControl={storeListingControlEnabled()} diagnosis={diagStatus} />
        ) : paged.reason === "error" ? (
          <p role="alert" className="py-6 text-center text-[13px] text-[#8A2E2E]">店舗の一覧を読み込めませんでした。画面を更新してもう一度お試しください。</p>
        ) : storeList.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-sub">アクセスできる店舗がありません。</p>
        ) : (
          <StoreDirectory stores={directoryItems} listingControl={storeListingControlEnabled()} />
        )}
      </section>

      {(showHiringDashboard || showBilling) && (
        <h2 className="mt-10 font-serif text-[17px] font-bold text-ink">会社全体の管理</h2>
      )}

      {showHiringDashboard && (
        <Link
          href="/salon/company/hiring"
          className="mt-6 flex items-center justify-between rounded-2xl border border-line bg-surface p-5"
        >
          <span className="font-serif text-[15px] font-bold text-ink">採用ダッシュボード</span>
          <span className="text-[12px] text-sub">会社全体の採用状況 ›</span>
        </Link>
      )}

      {showHiringDashboard && (
        <Link
          href="/salon/company/analytics"
          className="mt-3 flex items-center justify-between rounded-2xl border border-line bg-surface p-5"
        >
          <span className="font-serif text-[15px] font-bold text-ink">採用分析</span>
          <span className="text-[12px] text-sub">入口別・店舗別の進み具合 ›</span>
        </Link>
      )}

      {hiringKpis && (
        <section className="mt-4">
          <p className="mb-2 text-[11px] font-semibold text-sub">採用</p>
          <div className="grid grid-cols-4 gap-2">
            {hiringKpis.map((k) => (
              <div key={k.label} className="rounded-xl border border-line bg-surface p-3 text-center">
                <p className="text-[10.5px] text-sub">{k.label}</p>
                <p className="mt-0.5 font-serif text-[20px] font-bold text-ink">{k.value}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {showBilling && (
        <>
          <Link
            href="/salon/company/billing"
            className="mt-4 flex items-center justify-between rounded-2xl border border-line bg-surface p-5"
          >
            <span className="font-serif text-[15px] font-bold text-ink">請求・成功報酬</span>
            <span className="text-[12px] text-sub">採用に伴う請求の状況 ›</span>
          </Link>
          <Link
            href="/salon/company/contract"
            className="mt-3 flex items-center justify-between rounded-2xl border border-line bg-surface p-5"
          >
            <span className="font-serif text-[15px] font-bold text-ink">契約内容</span>
            <span className="text-[12px] text-sub">契約状態・成功報酬の基準額 ›</span>
          </Link>
          <Link
            href="/salon/company/billing-profile"
            className="mt-3 flex items-center justify-between rounded-2xl border border-line bg-surface p-5"
          >
            <span className="font-serif text-[15px] font-bold text-ink">請求先の設定</span>
            <span className="text-[12px] text-sub">請求書の宛名・住所 ›</span>
          </Link>
          {billingKpis && (
            <section className="mt-3">
              <p className="mb-2 text-[11px] font-semibold text-sub">請求</p>
              <div className="grid grid-cols-4 gap-2">
                {billingKpis.map((k) => (
                  <div key={k.label} className="rounded-xl border border-line bg-surface p-3 text-center">
                    <p className="text-[10.5px] text-sub">{k.label}</p>
                    <p className="mt-0.5 font-serif text-[20px] font-bold text-ink">{k.value}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      <Link href="/salon/mypage" className="mt-8 block text-center text-[13px] text-sub underline">
        マイページに戻る
      </Link>
    </main>
  );
}
