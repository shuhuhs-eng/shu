import { TodayVisitAgenda } from "@/components/admin/today-visit-agenda";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getAdminOrganizationOverview, getAdminSuccessFees, getBillingIntegrityIssues } from "@/lib/billing/actions";
import { countSeverities } from "@/lib/billing/integrity";
import {
  buildAmountCards,
  buildContractCards,
  buildCountCards,
  buildDailyCards,
  buildOperationCards,
  cardValueText,
  FETCH_FAILED_TEXT,
  type DashboardCard,
} from "@/lib/admin/dashboard-cards";
import { getAdminInvoiceDocuments } from "@/lib/invoices/actions";
import { getAdminOrganizationContracts } from "@/lib/contracts/actions";
import { countOperations } from "@/lib/admin/operations";
import { loadVisitDashboardCounts } from "@/lib/admin/visit-requests";
import { buildVisitDashboardCards } from "@/lib/admin/visit-requests-shared";

/**
 * 運営ダッシュボード（/admin）。採用成立と成功報酬の状況を集計する。
 * ★運営者(is_platform_admin)以外は入れない。集計は get_admin_success_fees の結果から
 * アプリ側で行う（件数が大きく増えた場合は専用の集計RPCを検討する）。
 */
export default async function AdminDashboardPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin");
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  if (!isAdmin) redirect("/mypage");

  const [fees, issues, orgs, contracts, documents, opCounts, visitCounts] = await Promise.all([
    getAdminSuccessFees(),
    getBillingIntegrityIssues(),
    getAdminOrganizationOverview(),
    getAdminOrganizationContracts(),
    getAdminInvoiceDocuments(),
    countOperations(supabase),
    loadVisitDashboardCounts(supabase),
  ]);
  // 各カードは、必要な取得元だけを見る。取得失敗のカードは残し「取得できませんでした」と表示する（0にしない）。
  const contractChecks = buildContractCards(contracts, fees);
  const orgTotals = orgs
    ? {
        companies: orgs.length,
        stores: orgs.reduce((n, o) => n + o.store_count, 0),
        hired: orgs.reduce((n, o) => n + o.hired_count, 0),
      }
    : null;
  const integrity = issues ? countSeverities(issues) : null;
  const countCards = buildCountCards(fees);
  const amountCards = buildAmountCards(fees);
  const daily = buildDailyCards({ fees, issues, contracts, documents });
  const operations = [
    ...buildOperationCards(opCounts),
    ...(buildVisitDashboardCards(visitCounts) satisfies DashboardCard[]),
  ];

  return (
    <main className="mx-auto max-w-[760px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach Admin</span><hr className="h-px flex-1 border-0 bg-line" /></div>
      <h1 className="font-serif text-2xl font-bold text-ink">運営ダッシュボード</h1>
      <TodayVisitAgenda supabase={supabase} />

      <section className="mt-8">
        <p className="eyebrow mb-1">毎日の確認</p>
        <p className="mb-3 text-[11.5px] leading-relaxed text-sub">対応が必要な件数です。押すと該当の一覧へ移動します。</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {daily.map((m) => (
            <StatCard key={m.label} card={m} />
          ))}
        </div>
      </section>

      <section className="mt-8">
        <p className="eyebrow mb-1">受付・採用の進捗</p>
        <p className="mb-3 text-[11.5px] leading-relaxed text-sub">確認の目安となる件数です。取得できないときは「取得できませんでした」と表示し、0件とは区別します。</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {operations.filter((m) => m.value !== 0).map((m) => (
            <StatCard key={m.label} card={m} />
          ))}
        </div>
        <p className="mt-2 flex flex-wrap gap-x-4 text-[12px] font-semibold">
          <Link href="/admin/interviews" className="underline">面接・採用の進捗 ›</Link>
          <Link href="/admin/interests" className="underline">直接希望（見学・体験入店） ›</Link>
          <Link href="/admin/visit-requests" className="underline">見学・体験勤務・面接の受付 ›</Link>
          <Link href="/admin/culture-readiness" className="underline">サロンらしさ診断の状況 ›</Link>
          <Link href="/admin/manual" className="underline">運営マニュアル ›</Link>
        </p>
      </section>

      <details className="mt-8 rounded-2xl border border-line bg-surface p-4">
        <summary className="cursor-pointer font-semibold text-ink">採用・請求・契約の集計と管理</summary>
        <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {countCards.map((c) => (
            <StatCard key={c.label} card={c} unit="" />
          ))}
        </section>
        <section className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {amountCards.map((c) => (
            <div key={c.label} className="rounded-2xl border border-line bg-surface p-4">
              <p className="text-[11px] text-sub">{c.label}</p>
              <p className={c.value === null ? "mt-1 text-[12px] font-semibold text-[#8A2E2E]" : "mt-1 font-serif text-[20px] font-bold text-ink"}>
                {c.value === null ? FETCH_FAILED_TEXT : c.value}
              </p>
              <p className="mt-1 text-[10px] text-sub">{c.note}</p>
            </div>
          ))}
        </section>

        <section className="mt-8">
          <div className="mb-1 flex items-center justify-between">
            <p className="eyebrow">契約の確認</p>
            <Link href="/admin/contracts" className="text-[12px] font-semibold underline">契約一覧 ›</Link>
          </div>
          <p className="mb-3 text-[11.5px] leading-relaxed text-sub">異常ではなく、確認の目安となる件数です。</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {contractChecks.map((m) => (
              <StatCard key={m.label} card={m} unit="" />
            ))}
          </div>
        </section>

        <Link href="/admin/companies" className="mt-8 block rounded-2xl border border-line bg-surface p-5">
          <div className="flex items-center justify-between">
            <span className="font-serif text-[15px] font-bold text-ink">会社一覧</span>
            <span className="text-[12px] text-sub">会社ごとの採用と請求 ›</span>
          </div>
          {orgTotals === null ? (
            <p className="mt-2 text-[12px] text-[#8A2E2E]">会社の情報を取得できませんでした。</p>
          ) : (
            <p className="mt-2 text-[12px] text-charcoal">会社 {orgTotals.companies}社 ／ 店舗 {orgTotals.stores}店 ／ 採用 {orgTotals.hired}名</p>
          )}
        </Link>

        <Link href="/admin/integrity" className="mt-3 block rounded-2xl border border-line bg-surface p-5">
          <div className="flex items-center justify-between">
            <span className="font-serif text-[15px] font-bold text-ink">整合性チェック</span>
            <span className="text-[12px] text-sub">採用と成功報酬の突き合わせ ›</span>
          </div>
          {integrity === null ? (
            <p className="mt-2 text-[12px] text-[#8A2E2E]">チェック結果を取得できませんでした。</p>
          ) : integrity.total === 0 ? (
            <p className="mt-2 text-[12px] text-charcoal">問題は検出されていません</p>
          ) : (
            <p className="mt-2 text-[12px] text-charcoal">
              要対応 <strong className="text-[#8A2E2E]">{integrity.critical}</strong>件 ／ 要確認 <strong>{integrity.warning}</strong>件
            </p>
          )}
        </Link>

        <div className="mt-3 space-y-3">
          <Link href="/admin/success-fees" className="flex items-center justify-between rounded-2xl border border-line bg-surface p-5">
            <span className="font-serif text-[15px] font-bold text-ink">成功報酬の管理</span><span className="text-[12px] text-sub">金額確定・請求・入金 ›</span>
          </Link>
          <Link href="/admin/evidence" className="flex items-center justify-between rounded-2xl border border-line bg-surface p-5">
            <span className="font-serif text-[15px] font-bold text-ink">実績資料の確認</span><span className="text-[12px] text-sub">提出資料の審査 ›</span>
          </Link>
        </div>
      </details>
    </main>
  );
}

/**
 * 件数カード。取得できなかったときもカードは残し、数字の代わりに「取得できませんでした」を出す。
 * 取得できて 0 件のときは「0件」を出す（失敗とは文言も色も変えて区別する）。
 */
function StatCard({ card, unit = "件" }: { card: DashboardCard; unit?: string }) {
  const failed = card.value === null;
  const alert = !failed && card.alert && (card.value ?? 0) > 0;
  const cls = `rounded-2xl border p-4 ${alert ? "border-[#C24545]/40 bg-[#C24545]/5" : "border-line bg-surface"}`;
  const body = (
    <>
      <p className="text-[11px] text-sub">{card.label}</p>
      <p
        className={
          failed
            ? "mt-1 text-[12px] font-semibold text-[#8A2E2E]"
            : `mt-1 font-serif text-[22px] font-bold ${alert ? "text-[#8A2E2E]" : "text-ink"}`
        }
      >
        {cardValueText(card.value, unit)}
      </p>
    </>
  );
  return card.href ? (
    <Link href={card.href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
