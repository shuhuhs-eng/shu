import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { getVisitRequest, listVisitRequests } from "@/lib/admin/visit-requests";
import { CLOSED_REASON_LABELS, CONFIRM_LABELS, ENTRANCE_LABELS, KIND_LABELS, SALON_RESPONSE_LABELS, SOURCE_CANCELLED_TEXT, STATUS_LABELS, kindHasFee } from "@/lib/admin/visit-requests-shared";
import { fmtJst, linkCls, OpsError, PageHead } from "@/components/admin/operations-ui";
import { VisitRequestPanel } from "@/components/admin/visit-request-panel";
import { VisitCoordinationPanel } from "@/components/admin/visit-coordination-panel";
import { listVisitSlotsForParty } from "@/lib/admin/visit-requests-actions";
import { VisitRequestThreadSection } from "@/components/admin/visit-request-thread-section";
import { adminGetVisitParticipants, adminGetThread, adminGetVisitPreferences, adminGetVisitSlotResponses, adminListThreads } from "@/lib/messages/rpc";
import { listPartyReports } from "@/lib/party-reports/actions";
import { ADMIN_STATE_LABELS, RESULT_LABELS } from "@/lib/party-reports/shared";
import { AdminPartyReportActions } from "@/components/party-reports/admin-party-report-actions";
import { WorkLogList } from "@/components/admin/work-log-list";
import { VisitFeePanel, type FeeView } from "@/components/admin/visit-fee-panel";
import { manualBillingEnabled } from "@/lib/billing/hire-flags";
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
  const participants = await adminGetVisitParticipants(supabase, id);
  const self = (participants.ok && participants.data) || (all.ok ? all.data.rows.find((r) => r.request_id === d.id) : undefined);
  const stylistName = self?.stylist_public_name ?? "美容師";
  const storeName = self?.store_name ?? "対象サロン";
  const salonName = [self?.organization_name, self?.store_name].filter(Boolean).join(" ／ ") || storeName;
  const adminStylistName = self?.stylist_full_name || stylistName;
  // 料金（責任者のみ・機能フラグ有効時のみ。0108適用前は呼ばない）。取得に失敗したら「0件」ではなく取得失敗を表示する。
  let fee: FeeView | null = null; let feeError = false;
  if (kindHasFee(d.kind) && visitFeeEnabled() && d.occurrence_id && d.status === "attended" && (await isPlatformAdmin(supabase))) {
    const r = await (supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("admin_visit_fee_get", { p_occurrence_id: d.occurrence_id });
    if (r.error) feeError = true; else fee = (r.data as FeeView | null) ?? null;
  }
  // 美容師・サロンのマイページからの回答（0137）。取得できないとき（0137未適用など）は何も出さない。
  const reportsRes = await listPartyReports("all");
  const report = reportsRes.ok ? reportsRes.rows.find((x) => x.request_id === d.id && x.milestone === "implementation") : undefined;

  // この受付案件に紐づく連絡スレッド（0138）。admin_threads.visit_request_idで絞り込む。
  // 0138未適用のDB（admin_list_threadsがp_visit_request_idを受け付けない）では
  // threadsRes.okがfalseになり、セクション自体を表示しない（ページ全体は壊さない）。
  const threadsRes = await adminListThreads(supabase, { visitRequestId: d.id, limit: 20, offset: 0 });
  const threadRows = threadsRes.ok ? threadsRes.data.rows : [];
  const threadDetails = await Promise.all(
    threadRows.map(async (row) => {
      const r = await adminGetThread(supabase, row.id);
      return { row, detail: r.ok ? r.data : null };
    }),
  );

  // 候補日時への回答（0138）。本文とは別に、構造化された形で確認する。
  const slotResponsesRes = await adminGetVisitSlotResponses(supabase, d.id);

  // 候補日時の選択（0138）。候補選択UIがidを取得するために使う（0138未適用なら空配列）。
  // 本人が送信時に入力した希望日時（0139）。取得に失敗したときは「希望なし」と見せない。
  const [stylistSlotsRes, salonSlotsRes, preferencesRes] = await Promise.all([
    listVisitSlotsForParty({ visitRequestId: d.id, party: "stylist" }),
    listVisitSlotsForParty({ visitRequestId: d.id, party: "salon" }),
    adminGetVisitPreferences(supabase, d.id),
  ]);
  const stylistSlotOptions = stylistSlotsRes.success ? stylistSlotsRes.slots : [];
  const salonSlotOptions = salonSlotsRes.success ? salonSlotsRes.slots : [];
  return (
    <main className="mx-auto max-w-[900px] px-5 py-10">
      <Link href="/admin/visit-requests" className="text-[12px] text-sub underline">受付一覧へ</Link>
      <PageHead title={`${KIND_LABELS[d.kind] ?? d.kind}の受付`} lead={<>入口: {ENTRANCE_LABELS[d.source_kind] ?? d.source_kind}。状態: <b>{STATUS_LABELS[d.status] ?? d.status}</b>。受付や状態の変更でカード請求・決済は行われません。{kindHasFee(d.kind) ? "サロンと本人の双方の「実施された」確認が記録された後に状態を「実施済み」にすると、見学・体験入店の請求記録（未払い）が自動で作られます（利用者への通知は送られません）。実際の請求・入金は運営が手動で記録するまで確定しません。" : "面接のみでは料金は発生しません（実施済みにしても請求の記録は作られません）。"}</>} />
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-2xl border border-line bg-surface p-4 text-[12.5px] text-sub">
        {d.source_cancelled && (<><dt>入口の希望</dt><dd className="font-semibold text-[#8A2E2E]">{SOURCE_CANCELLED_TEXT}</dd></>)}
        <dt>サロン・店舗</dt><dd className="font-semibold text-ink">{salonName}</dd>
        <dt>美容師</dt><dd className="font-semibold text-ink">{adminStylistName}</dd>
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
      <h2 id="visit-result" className="mt-6 scroll-mt-24 font-semibold text-ink">実施結果の確認</h2>
      {report && (
        <section className="mt-4 rounded-2xl border border-line bg-surface p-4" aria-label="美容師・サロンの回答">
          <h2 className="text-[14px] font-semibold text-ink">美容師・サロンの回答（マイページ）</h2>
          <p className="mt-1 text-[12.5px] text-charcoal">状態: <b className={report.state === "mismatch" ? "text-[#8A2E2E]" : "text-ink"}>{ADMIN_STATE_LABELS[report.state]}</b> ／ サロン: <b>{report.salon_result ? RESULT_LABELS[report.salon_result] : "未回答"}</b> ／ 美容師: <b>{report.stylist_result ? RESULT_LABELS[report.stylist_result] : "未回答"}</b></p>
          {report.state === "mismatch" && <p role="alert" className="mt-1 text-[12.5px] font-semibold text-[#8A2E2E]">回答が一致しません（要確認）。解消するまで請求候補は作られません。</p>}
          <AdminPartyReportActions row={report} />
        </section>
      )}
      <VisitCoordinationPanel key={`${d.updated_at}:${d.salon_notified_at ?? ""}:${d.salon_responded_at ?? ""}:${d.scheduled_time ?? ""}:${d.schedule_notified_at ?? ""}:${(d.slots ?? []).length}`} d={d} stylistName={stylistName} storeName={storeName} stylistSlotOptions={stylistSlotOptions} preferredSlots={preferencesRes.ok ? preferencesRes.data : null} />
      {threadsRes.ok && <VisitRequestThreadSection threads={threadDetails} stylistName={adminStylistName} salonName={salonName} />}
      {slotResponsesRes.ok && slotResponsesRes.data.length > 0 && (
        <section className="mt-6 rounded-2xl border border-line bg-surface p-4" aria-label="候補日時への回答">
          <h2 className="text-[13px] font-bold text-ink">候補日時への回答（本文とは別に記録）</h2>
          <ul className="mt-2 grid gap-1 text-[12.5px] text-charcoal">
            {slotResponsesRes.data.map((r) => (
              <li key={r.id}>
                {new Date(r.created_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}：
                {r.response === "selected"
                  ? `「${r.chosen_slot_starts_at ? new Date(r.chosen_slot_starts_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "候補日時"}」を選択`
                  : "いずれも難しいと回答"}
              </li>
            ))}
          </ul>
        </section>
      )}
      <VisitRequestPanel key={d.updated_at} d={d} mergeCandidates={mergeCandidates} meId={user.id} assignees={opsRes.ok ? assigneeOptions(ops, d.assigned_admin_id) : null} stylistSlotOptions={stylistSlotOptions} salonSlotOptions={salonSlotOptions} />
      {fee && <VisitFeePanel fee={fee} />}
      {d.kind === "interview" && d.status === "attended" && (
        <p className="mt-4 text-[13px]">面接は無料です。<Link href="/admin/hire-agreements" className="font-semibold underline">採用契約・採用料</Link>で入社を確認してください。{manualBillingEnabled() && await isPlatformAdmin(supabase) && <> 確認後は<Link href="/admin/manual-billing" className="font-semibold underline">手動請求・入金</Link>で請求書を発行できます。</>}</p>
      )}
      {feeError && <p role="alert" className="mt-4 text-[12.5px] font-semibold text-[#8A2E2E]">料金情報を取得できませんでした。読み込み直してください（「料金なし」ではありません）。</p>}
      <WorkLogList log={log} loaded={recRes.ok} />
    </main>
  );
}
