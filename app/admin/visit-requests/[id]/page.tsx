import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { getVisitRequest, listVisitRequests } from "@/lib/admin/visit-requests";
import { CLOSED_REASON_LABELS, CONFIRM_LABELS, ENTRANCE_LABELS, KIND_LABELS, SALON_RESPONSE_LABELS, SOURCE_CANCELLED_TEXT, STATUS_LABELS, kindHasFee } from "@/lib/admin/visit-requests-shared";
import { fmtJst, linkCls, OpsError, PageHead } from "@/components/admin/operations-ui";
import { VisitRequestPanel } from "@/components/admin/visit-request-panel";
import { VisitCoordinationPanel } from "@/components/admin/visit-coordination-panel";
import { listPartyReports } from "@/lib/party-reports/actions";
import { ADMIN_STATE_LABELS, RESULT_LABELS } from "@/lib/party-reports/shared";
import { AdminPartyReportActions } from "@/components/party-reports/admin-party-report-actions";
import { WorkLogList } from "@/components/admin/work-log-list";
import { VisitFeePanel, type FeeView } from "@/components/admin/visit-fee-panel";
import { visitFeeEnabled } from "@/lib/billing/visit-fee-flag";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { loadOperators, loadWorkRecords } from "@/lib/admin/work-log-loader";
import { assigneeOptions, buildWorkLog, nameOf } from "@/lib/admin/work-log";

type Props = { params: Promise<{ id: string }> };

/** 運営: 見学・体験入店の受付の詳細・更新。内部メモ・確認記録・履歴は運営のみ。相手（美容師・店舗）へは表示しない。 */
export default async function AdminVisitRequestDetail({ params }: Props) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await requireAdminOperator(`/admin/visit-requests/${id}`);
  const res = await getVisitRequest(supabase, id);
  if (!res.ok) return <main className="mx-auto max-w-[900px] px-5 py-10"><OpsError reason={res.reason} /></main>;
  const d = res.data;
  // 重複として統合できる候補（同じ美容師・店舗・種別の別の未終了の受付）
  const [opsRes, recRes] = await Promise.all([loadOperators(supabase), loadWorkRecords(supabase, "visit_request", id)]);
  const ops = opsRes.ok ? opsRes.data : [];
  const log = recRes.ok ? buildWorkLog(recRes.data, ops) : [];
  const all = await listVisitRequests(supabase, { entrance: "", kind: d.kind, status: "", legacy: false, page: 1 });
  const mergeCandidates = all.ok
    ? all.data.rows.filter((r) => r.request_id && r.request_id !== d.id && r.stylist_user_id === d.stylist_user_id && r.store_id === d.store_id && r.status !== "closed")
        .map((r) => ({ id: r.request_id as string, label: `${ENTRANCE_LABELS[r.entrance]} / ${STATUS_LABELS[r.status]}${r.scheduled_on ? ` / ${r.scheduled_on}` : ""}` }))
    : [];
  // 連絡文の宛名（一覧から引く。見つからない場合は汎用の呼び方）
  const self = all.ok ? all.data.rows.find((r) => r.request_id === d.id) : undefined;
  const stylistName = self?.stylist_public_name ?? "美容師";
  const storeName = self?.store_name ?? "対象サロン";
  // 料金（責任者のみ・機能フラグ有効時のみ。0108適用前は呼ばない）。取得に失敗したら「0件」ではなく取得失敗を表示する。
  let fee: FeeView | null = null; let feeError = false;
  if (kindHasFee(d.kind) && visitFeeEnabled() && d.occurrence_id && d.status === "attended" && (await isPlatformAdmin(supabase))) {
    const r = await (supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("admin_visit_fee_get", { p_occurrence_id: d.occurrence_id });
    if (r.error) feeError = true; else fee = (r.data as FeeView | null) ?? null;
  }
  // 美容師・サロンのマイページからの回答（0137）。取得できないとき（0137未適用など）は何も出さない。
  const reportsRes = await listPartyReports("all");
  const report = reportsRes.ok ? reportsRes.rows.find((x) => x.request_id === d.id && x.milestone === "implementation") : undefined;
  return (
    <main className="mx-auto max-w-[900px] px-5 py-10">
      <Link href="/admin/visit-requests" className="text-[12px] text-sub underline">受付一覧へ</Link>
      <PageHead title={`${KIND_LABELS[d.kind] ?? d.kind}の受付`} lead={<>入口: {ENTRANCE_LABELS[d.source_kind] ?? d.source_kind}。状態: <b>{STATUS_LABELS[d.status] ?? d.status}</b>。受付や状態の変更でカード請求・決済は行われません。{kindHasFee(d.kind) ? "サロンと本人の双方の「実施された」確認が記録された後に状態を「実施済み」にすると、見学・体験入店の請求記録（未払い）が自動で作られます（利用者への通知は送られません）。実際の請求・入金は運営が手動で記録するまで確定しません。" : "面接のみでは料金は発生しません（実施済みにしても請求の記録は作られません）。"}</>} />
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-2xl border border-line bg-surface p-4 text-[12.5px] text-sub">
        {d.source_cancelled && (<><dt>入口の希望</dt><dd className="font-semibold text-[#8A2E2E]">{SOURCE_CANCELLED_TEXT}</dd></>)}
        <dt>現在の担当</dt><dd className="text-charcoal">{!opsRes.ok ? "取得できませんでした" : d.assigned_admin_id ? nameOf(d.assigned_admin_id, ops) : "未割当"}</dd>
        <dt>サロンの回答</dt><dd className="text-charcoal">{d.salon_notified_at ? (SALON_RESPONSE_LABELS[d.salon_response ?? "pending"] ?? "—") : "サロンへ未連絡"}</dd>
        <dt>実施日</dt><dd className="text-charcoal">{d.scheduled_on ?? "未定"}{d.scheduled_time ? ` ${d.scheduled_time.slice(0, 5)}` : ""}</dd>
        {d.closed_reason && (<><dt>終了の理由</dt><dd className="text-charcoal">{CLOSED_REASON_LABELS[d.closed_reason] ?? d.closed_reason}{d.merged_into_request_id && <> （<Link className="underline" href={`/admin/visit-requests/${d.merged_into_request_id}`}>統合先</Link>）</>}</dd></>)}
        <dt>実施後の確認</dt>
        <dd className="text-charcoal">{d.confirmations.length === 0 ? "未記録" : d.confirmations.map((c) => `${c.party === "salon" ? "サロン" : "本人"}: ${CONFIRM_LABELS[c.result] ?? c.result}（${fmtJst(c.confirmed_at)}）`).join(" / ")}</dd>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={`/admin/stylists/${d.stylist_user_id}`} className={linkCls}>美容師の詳細</Link>
      </div>
      {report && (
        <section className="mt-4 rounded-2xl border border-line bg-surface p-4" aria-label="美容師・サロンの回答">
          <h2 className="text-[14px] font-semibold text-ink">美容師・サロンの回答（マイページ）</h2>
          <p className="mt-1 text-[12.5px] text-charcoal">状態: <b className={report.state === "mismatch" ? "text-[#8A2E2E]" : "text-ink"}>{ADMIN_STATE_LABELS[report.state]}</b> ／ サロン: <b>{report.salon_result ? RESULT_LABELS[report.salon_result] : "未回答"}</b> ／ 美容師: <b>{report.stylist_result ? RESULT_LABELS[report.stylist_result] : "未回答"}</b></p>
          {report.state === "mismatch" && <p role="alert" className="mt-1 text-[12.5px] font-semibold text-[#8A2E2E]">回答が一致しません（要確認）。解消するまで請求候補は作られません。</p>}
          <AdminPartyReportActions row={report} />
        </section>
      )}
      <VisitCoordinationPanel key={`${d.updated_at}:${d.salon_notified_at ?? ""}:${d.salon_responded_at ?? ""}:${d.scheduled_time ?? ""}:${d.schedule_notified_at ?? ""}:${(d.slots ?? []).length}`} d={d} stylistName={stylistName} storeName={storeName} />
      <VisitRequestPanel key={d.updated_at} d={d} mergeCandidates={mergeCandidates} meId={user.id} assignees={opsRes.ok ? assigneeOptions(ops, d.assigned_admin_id) : null} />
      {fee && <VisitFeePanel fee={fee} />}
      {feeError && <p role="alert" className="mt-4 text-[12.5px] font-semibold text-[#8A2E2E]">料金情報を取得できませんでした。読み込み直してください（「料金なし」ではありません）。</p>}
      <WorkLogList log={log} loaded={recRes.ok} />
    </main>
  );
}
