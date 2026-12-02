import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { listPartyReports } from "@/lib/party-reports/actions";
import { ADMIN_STATE_LABELS, RESULT_LABELS } from "@/lib/party-reports/shared";
import { AdminPartyReportActions } from "@/components/party-reports/admin-party-report-actions";

type SP = Promise<Record<string, string | string[] | undefined>>;
const fmt = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const FILTERS = [["open", "未完了"], ["attention", "要確認"], ["all", "すべて"]] as const;

/** 運営: 実施確認（0137）。美容師・サロン双方の回答の一致／不一致を確認し、未回答へ再送し、最終確認する。請求は既存の請求候補・手動請求・入金管理で行う。 */
export default async function PartyReportsPage({ searchParams }: { searchParams: SP }) {
  await requireAdminOperator("/admin/party-reports");
  const sp = await searchParams;
  const f = sp.filter === "attention" || sp.filter === "all" ? sp.filter : "open";
  const res = await listPartyReports(f);
  return (
    <main className="mx-auto max-w-[900px] px-5 py-10">
      <div className="mb-6 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach Admin</span><hr className="h-px flex-1 border-0 bg-line" /></div>
      <h1 className="font-serif text-2xl font-bold text-ink">実施確認（美容師・サロンの回答）</h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-sub">予定日時（入社予定日）が過ぎた案件と、内定になった採用について、双方の回答を確認します。回答が一致しない案件は「要確認」となり、解消するまで請求候補は作られません。見学・体験入店は「実施済み」で請求候補（55,000円）、面接は無料、内定は請求予定の記録のみ、入社は最終確認後に手動請求書を発行できます。</p>
      <nav className="mt-4 flex flex-wrap gap-2 text-[12.5px]" aria-label="絞り込み">
        {FILTERS.map(([k, l]) => <Link key={k} href={`/admin/party-reports?filter=${k}`} className={`inline-flex min-h-[44px] items-center rounded-full border px-4 font-semibold ${k === f ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink"}`}>{l}</Link>)}
      </nav>
      {!res.ok ? <p role="alert" className="mt-8 rounded-2xl border border-line bg-surface p-6 text-center text-[13px] text-[#8A2E2E]">取得できませんでした。時間をおいて開き直してください（「0件」ではありません）。</p>
        : res.rows.length === 0 ? <p className="mt-8 rounded-2xl border border-line bg-surface p-8 text-center text-[13px] text-sub">該当する確認はありません。</p>
        : (
          <ul className="mt-6 space-y-3">
            {res.rows.map((r) => (
              <li key={r.case_id} className={`rounded-2xl border p-4 ${r.state === "mismatch" ? "border-[#8A2E2E] bg-surface" : "border-line bg-surface"}`}>
                <p className="text-[14px] font-semibold text-ink">{r.label} ／ {r.store_name ?? "店舗"} ／ {r.stylist_name ?? "美容師"}</p>
                <p className="mt-1 text-[11.5px] text-sub">{r.date ? r.date.replaceAll("-", "/") : "日付なし"} ／ 状態: <b className={r.state === "mismatch" ? "text-[#8A2E2E]" : "text-ink"}>{ADMIN_STATE_LABELS[r.state]}</b>{r.finalized_at ? `（完了 ${fmt(r.finalized_at)}${r.outcome === "not_billable" ? "・請求対象外" : ""}）` : ""}{r.planned_fee ? " ／ 請求予定として記録" : ""}</p>
                <p className="mt-2 text-[12.5px] text-charcoal">サロン: <b>{r.salon_result ? RESULT_LABELS[r.salon_result] : "未回答"}</b>（送信{r.salon_rounds}回） ／ 美容師: <b>{r.stylist_result ? RESULT_LABELS[r.stylist_result] : "未回答"}</b>（送信{r.stylist_rounds}回）{r.last_sent_at ? ` ／ 最終送信 ${fmt(r.last_sent_at)}` : ""}</p>
                {r.resolution_note && <p className="mt-1 text-[12px] text-sub">運営メモ: {r.resolution_note}</p>}
                {r.request_id && <p className="mt-1 text-[12px]"><Link className="text-ink underline" href={`/admin/visit-requests/${r.request_id}`}>受付の詳細を開く</Link></p>}
                <AdminPartyReportActions row={r} />
              </li>
            ))}
          </ul>
        )}
    </main>
  );
}
