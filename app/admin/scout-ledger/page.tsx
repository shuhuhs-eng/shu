import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { fmtJst, linkCls, OpsEmpty, OpsError, PageHead } from "@/components/admin/operations-ui";
import { scoutLedgerEnabled } from "@/lib/billing/hire-flags";
import { loadCampaigns, loadExpiryRuns, loadSendModeHistory, loadSendModeStatus, loadSettings, loadSummary } from "@/lib/billing/ledger-loader";
import { currentLabel, MODE_LABEL, targetsFrom, changeKind } from "@/lib/scouts/send-mode";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const PAGE = 50;
const CONSUME_NOTES: Record<string, string> = {
  scout_consume_order: "消費の順序（無料分・購入分）は未決定です。決まるまで台帳からの消費はできません。",
  scout_refund_balance_policy: "返金時の残高の扱いは未決定です。決まるまで購入の取消反映はできません。",
  scout_campaign_stacking: "キャンペーンの併用規則は未決定です（同時に有効にできるのは1件だけです）。",
};

/** 運営（責任者のみ）: スカウト台帳の確認。★読み取り専用。既存の送信可能数の判定・購入処理はまだ切り替えていません。 */
export default async function ScoutLedgerPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase } = await requireAdminOperator("/admin/scout-ledger");
  const page = Math.max(1, Number.parseInt(String(sp.page ?? "1"), 10) || 1);
  if (!scoutLedgerEnabled()) return <main className="mx-auto max-w-[900px] px-5 py-10"><PageHead title="スカウト台帳" lead="この機能はまだ有効になっていません（データベースの準備とレビューの完了後に有効にします）。" /></main>;
  if (!(await isPlatformAdmin(supabase))) return <main className="mx-auto max-w-[900px] px-5 py-10"><PageHead title="スカウト台帳" lead="この画面は責任者のみ確認できます。" /></main>;
  const [sum, camp, settings, runs, mode, modeHist] = await Promise.all([loadSummary(supabase, page, PAGE), loadCampaigns(supabase), loadSettings(supabase), loadExpiryRuns(supabase), loadSendModeStatus(supabase), loadSendModeHistory(supabase, 20)]);
  const unset = sum.ok ? sum.data.unset_registration ?? 0 : 0;
  const open = settings.ok ? settings.data.filter((x) => x.status === "undecided" && CONSUME_NOTES[x.key]) : [];
  return (
    <main className="mx-auto max-w-[900px] px-5 py-10">
      <PageHead title="スカウト台帳" lead={mode.ok && mode.data.mode === "ledger" ? <>法人別の残高と履歴の確認です。<b>現在は台帳方式です。</b>この残高が送信可否の判定に使われています。</> : mode.ok && mode.data.mode === "paused" ? <>法人別の残高と履歴の確認です。<b>現在はスカウト送信を一時停止しています。</b></> : <>法人別の残高と履歴の確認です。<b>現在は従来方式です。</b>この残高は現在の送信可否には使われません（切り替えるまで）。</>} />
      <section className="mt-6 rounded-2xl border border-line bg-surface p-4" aria-label="送信方式">
        <h2 className="text-[14px] font-semibold">スカウトの送信方式</h2>
        {!mode.ok ? <OpsError reason={mode.reason} /> : (
          <>
            <p className="mt-2 text-[13px]">現在: <b data-testid="send-mode-current">{currentLabel(mode.data)}</b><span className="ml-2 text-[12px] text-sub">世代 {mode.data.epoch}・最終変更 {mode.data.changed_at ? fmtJst(mode.data.changed_at) : "—"}{mode.data.changed_by_email ? `（${mode.data.changed_by_email}）` : ""}</span></p>
            <p className="mt-1 text-[12px] text-sub">変更できるのは責任者のみです。変更の前に確認画面があり、本人のパスワードと理由が必要です。残高・台帳の履歴は消えません。</p>
            <div className="mt-3 flex flex-wrap gap-2">{targetsFrom(mode.data).map((t) => <Link key={t} href={`/admin/scout-ledger/send-mode?to=${t}`} className={linkCls}>{changeKind(mode.data, t) === "pause" ? "一時停止する" : changeKind(mode.data, t) === "resume" ? `再開する（${MODE_LABEL[t]}）` : `${MODE_LABEL[t]}にする`}</Link>)}</div>
          </>)}
        <h3 className="mt-4 text-[12.5px] font-semibold">変更履歴</h3>
        {!modeHist.ok ? <OpsError reason={modeHist.reason} /> : modeHist.data.length === 0 ? <p className="mt-1 text-[12.5px] text-sub">変更の履歴はまだありません。</p> : (
          <ul className="mt-1 space-y-1 text-[12px]">{modeHist.data.map((h) => <li key={h.id} className="rounded-xl border border-line bg-white p-2">{fmtJst(h.changed_at)}　{MODE_LABEL[h.from_mode]} → <b>{MODE_LABEL[h.to_mode]}</b>（{h.kind === "pause" ? "停止" : h.kind === "resume" ? "再開" : "切替"}）　{h.changed_by_email ?? "—"}　{h.reason ? `理由: ${h.reason}` : "（画面を通さない変更）"}　<span className="text-sub">台帳 {h.snapshot_before?.ledger_sum ?? "—"}→{h.snapshot_after.ledger_sum}・旧追加枠 {h.snapshot_before?.legacy_additional ?? "—"}→{h.snapshot_after.legacy_additional}</span></li>)}</ul>)}
      </section>
      {!settings.ok && <p role="alert" className="mt-4 text-[12.5px] font-semibold text-[#8A2E2E]">設定の一覧を取得できませんでした（「未決定なし」ではありません）。</p>}
      {open.length > 0 && <ul className="mt-4 list-disc space-y-1 rounded-2xl border border-line bg-surface p-4 pl-8 text-[12.5px] text-sub" aria-label="未決定の事項">{open.map((x) => <li key={x.key}>{CONSUME_NOTES[x.key]}</li>)}</ul>}
      {unset > 0 && <p role="status" className="mt-4 rounded-2xl border border-line bg-surface p-4 text-[12.5px]">登録区分が未設定の法人が <b>{unset}件</b> あります。設定するまで初回のスカウトは付与されません。表の「区分」が「未設定」の法人名を開き、「登録区分」から選んでください。</p>}
      {!sum.ok ? <OpsError reason={sum.reason} /> : sum.data.rows.length === 0 ? <OpsEmpty>法人がありません。</OpsEmpty> : (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[640px] text-left text-[12.5px]">
            <thead className="bg-surface2 text-[11.5px] text-sub"><tr><th className="p-3">法人</th><th className="p-3">区分</th><th className="p-3 text-right">残高</th><th className="p-3 text-right">無料分</th><th className="p-3 text-right">購入分</th><th className="p-3 text-right">付与</th><th className="p-3 text-right">購入</th><th className="p-3 text-right">消費</th><th className="p-3 text-right">取消</th></tr></thead>
            <tbody>{sum.data.rows.map((r) => (
              <tr key={r.organization_id} className="border-t border-line">
                <td className="p-3"><Link className="inline-flex min-h-[44px] items-center underline" href={`/admin/scout-ledger/${r.organization_id}`}>{r.organization_name}</Link></td>
                <td className="p-3">{r.plan_code === "standard" ? "通常登録" : r.plan_code === "campaign" ? "キャンペーン登録" : <b className="text-[#8A2E2E]">未設定</b>}</td>
                <td className="p-3 text-right font-semibold">{r.balance}</td><td className="p-3 text-right">{r.free_balance}</td><td className="p-3 text-right">{r.paid_balance}</td>
                <td className="p-3 text-right">{r.granted}</td><td className="p-3 text-right">{r.purchased}</td><td className="p-3 text-right">{r.consumed}</td><td className="p-3 text-right">{r.reversed}</td>
              </tr>))}</tbody>
          </table>
        </div>)}
      {sum.ok && sum.data.total > PAGE && (
        <nav className="mt-6 flex items-center justify-between text-[12.5px]" aria-label="ページ送り">
          {page > 1 ? <Link href={`/admin/scout-ledger?page=${page - 1}`} className="inline-flex min-h-[44px] items-center rounded-full border border-line px-4 font-semibold">前へ</Link> : <span />}
          <span className="text-sub">{sum.data.total}件中 {page} / {Math.ceil(sum.data.total / PAGE)} ページ</span>
          {page * PAGE < sum.data.total ? <Link href={`/admin/scout-ledger?page=${page + 1}`} className="inline-flex min-h-[44px] items-center rounded-full border border-line px-4 font-semibold">次へ</Link> : <span />}
        </nav>)}
      <section className="mt-8" aria-label="失効の実行履歴">
        <h2 className="text-[14px] font-semibold">期限切れの自動失効（毎日 日本時間0:10）</h2>
        {!runs.ok ? <OpsError reason={runs.reason} /> : runs.data.length === 0 ? <p className="mt-2 text-[12.5px] text-sub">実行の履歴はまだありません。</p> : (
          <ul className="mt-2 space-y-1 text-[12.5px]">{runs.data.map((r) => <li key={r.ran_at} className="rounded-xl border border-line bg-surface p-3">{fmtJst(r.ran_at)}（{r.source === "cron" ? "自動" : "手動"}）　確認 {r.orgs_checked}法人・失効 {r.units_expired}件（記録 {r.entries_created}行）{r.orgs_failed > 0 ? <b className="text-[#8A2E2E]">　失敗 {r.orgs_failed}法人（次回に再試行）</b> : null}</li>)}</ul>)}
      </section>
      <section className="mt-8" aria-label="キャンペーン">
        <h2 className="text-[14px] font-semibold">キャンペーン（設定の確認）</h2>
        {!camp.ok ? <OpsError reason={camp.reason} /> : camp.data.length === 0 ? <p className="mt-2 text-[12.5px] text-sub">キャンペーンはありません。</p> : (
          <ul className="mt-2 space-y-2 text-[12.5px]">{camp.data.map((c) => <li key={c.id} className="rounded-xl border border-line bg-surface p-3"><b>{c.name}</b>（{c.status === "active" ? "有効" : c.status === "draft" ? "下書き" : "終了"}） {c.quantity}件・税抜{c.price_excl_tax.toLocaleString("ja-JP")}円 ／ {c.starts_on}〜{c.ends_on}</li>)}</ul>)}
      </section>
    </main>
  );
}
