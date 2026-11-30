import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { fmtJst, OpsEmpty, OpsError, PageHead } from "@/components/admin/operations-ui";
import { nameChangeControlEnabled } from "@/lib/billing/hire-flags";
import { loadAdminRequests } from "@/lib/names/load";
import { requestStatusLabel, targetLabel } from "@/lib/names/names";
import { loadBillingNameStatus } from "@/lib/names/billing";
import { BillingNamePanel } from "@/components/admin/billing-name-panel";
import { NameDecisionForm } from "@/components/admin/name-decision-form";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** 会社名・店舗名の変更申請の確認（運営責任者・承認済みの運営担当者）。承認／却下はDBが権限を再確認する。承認された場合のみ名称が変わる。 */
export default async function AdminNameChangesPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase } = await requireAdminOperator("/admin/name-changes");
  const wrap = (c: React.ReactNode) => <main className="mx-auto max-w-[760px] px-5 py-10">{c}</main>;
  if (!nameChangeControlEnabled()) return wrap(<PageHead title="名称変更の申請" lead="この機能はまだ有効になっていません。" />);
  const status = sp.status === "all" ? null : sp.status === "decided" ? "approved" : "pending";
  const res = await loadAdminRequests(supabase, status);
  // 会社名の申請は、承認すると請求先名がどうなるかを承認前に案内する（読み取りのみ。0129が未適用なら表示しない）。
  const billing = new Map<string, Awaited<ReturnType<typeof loadBillingNameStatus>>>();
  if (res.ok) for (const r of res.data) if (r.status === "pending" && r.target_type === "organization" && !billing.has(r.organization_id)) billing.set(r.organization_id, await loadBillingNameStatus(supabase, r.organization_id));
  const tab = (href: string, label: string, on: boolean) => <Link href={href} className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-[12.5px] font-semibold ${on ? "border-ink bg-ink text-white" : "border-line text-charcoal"}`}>{label}</Link>;
  return wrap(
    <>
      <PageHead title="名称変更の申請" lead="サロンから届いた会社名・店舗名の変更申請です。承認したときだけ名称が変わります。変更前後・理由・承認者は履歴に残り、発行済みの請求書の名称は変わりません。" />
      <div className="mt-4 flex flex-wrap gap-2">{tab("/admin/name-changes", "申請中", status === "pending")}{tab("/admin/name-changes?status=decided", "承認済み", status === "approved")}{tab("/admin/name-changes?status=all", "すべて", status === null)}</div>
      {!res.ok ? <OpsError reason={res.reason} /> : res.data.length === 0 ? <OpsEmpty>該当する申請はありません。</OpsEmpty> : (
        <ul className="mt-5 space-y-3">{res.data.map((r) => (
          <li key={r.id} className="rounded-2xl border border-line bg-surface p-4 text-[13px]">
            <p className="text-[11.5px] text-sub">{r.organization_name ?? "会社不明"}　{targetLabel(r.target_type)}　{requestStatusLabel[r.status]}</p>
            <p className="mt-1">{r.current_name} → <b className="text-[15px]">{r.requested_name}</b></p>
            <p className="mt-1 text-[12px] text-charcoal">理由: {r.reason}</p>
            <p className="mt-1 text-[11.5px] text-sub">申請 {fmtJst(r.requested_at)}／申請者 {r.requested_by_email ?? "—"}{r.decided_at ? `／処理 ${fmtJst(r.decided_at)}（${r.decided_by_email ?? "—"}）` : ""}{r.decision_note ? `／メモ: ${r.decision_note}` : ""}</p>
            {r.status === "pending" && r.target_type === "organization" && billing.get(r.organization_id)?.ok === true && <div className="mt-2"><BillingNamePanel compact status={(billing.get(r.organization_id) as { ok: true; data: import("@/lib/names/billing").BillingNameStatus }).data} /></div>}
            {r.status === "pending" && <NameDecisionForm id={r.id} stale={r.stale} />}
            <p className="mt-2"><Link href={`/admin/companies/${r.organization_id}`} className="text-[12px] underline">会社の詳細へ</Link></p>
          </li>))}</ul>
      )}
    </>,
  );
}
