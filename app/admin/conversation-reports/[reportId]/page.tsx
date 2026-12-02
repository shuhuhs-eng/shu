import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { opsListReports, opsReadConversation } from "@/lib/conversations/ops";
import { REPORT_REASON_LABEL, isUuid } from "@/lib/conversations/shared";
import { ErrorBox } from "@/components/admin/directory-ui";
import { ReportResolveForm } from "@/components/conversations/report-resolve-form";

type SP = Promise<Record<string, string | string[] | undefined>>;
const fmt = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** 運営: 通報の詳細。本文は「会話を読む」（?read=1）を選んだ時だけ取得する（取得のたびに監査へ記録されるため、開くだけでは読まない）。 */
export default async function ConversationReportPage({ params, searchParams }: { params: Promise<{ reportId: string }>; searchParams: SP }) {
  const { reportId } = await params;
  if (!isUuid(reportId)) notFound();
  const { supabase } = await requireAdminOperator(`/admin/conversation-reports/${reportId}`);
  const read = (await searchParams).read === "1";
  const list = await opsListReports(supabase, null);
  if (!list.ok) return <main className="mx-auto max-w-[900px] px-5 py-10"><ErrorBox reason={list.reason === "not_found" ? "error" : list.reason} /></main>;
  const report = list.data.find((r) => r.report_id === reportId);
  if (!report) notFound();
  const conv = read && report.status === "open" ? await opsReadConversation(supabase, reportId) : null;

  return (
    <main className="mx-auto max-w-[900px] px-5 py-10">
      <Link href="/admin/conversation-reports" className="text-[13px] font-semibold text-sub underline">← 通報の一覧</Link>
      <h1 className="mt-3 font-serif text-xl font-bold text-ink">{report.store_name} ／ {report.stylist_public_name}</h1>
      <dl className="mt-3 grid gap-1 text-[12.5px] text-charcoal">
        <div>理由: {REPORT_REASON_LABEL[report.reason] ?? report.reason}（{report.reporter_side === "stylist" ? "美容師から" : "サロンから"}）</div>
        {report.detail && <div className="whitespace-pre-wrap">通報者の記載: {report.detail}</div>}
        <div>通報日時: {fmt(report.created_at)} ／ 状態: {report.status === "open" ? "未対応" : report.status === "actioned" ? "対応済み" : "却下"}</div>
      </dl>

      {report.status !== "open" ? <p className="mt-6 rounded-2xl border border-line bg-surface p-5 text-[13px] text-sub">この通報は対応済みです。本文は表示できません。</p>
        : !read ? (
          <div className="mt-6 rounded-2xl border border-line bg-surface p-5">
            <p className="text-[13px] leading-relaxed text-charcoal">会話の本文を読むと、閲覧した運営アカウントと日時が監査に記録されます。通報の確認に必要な場合だけ開いてください。</p>
            <Link prefetch={false} href={`/admin/conversation-reports/${reportId}?read=1`} className="mt-3 inline-flex min-h-[44px] items-center rounded-full bg-ink px-5 text-[13px] font-semibold text-white">会話を読む（閲覧を記録）</Link>
          </div>
        ) : !conv || !conv.ok ? <ErrorBox reason={conv && !conv.ok && conv.reason !== "not_found" ? conv.reason : "error"} />
        : (
          <>
            <ol className="mt-6 space-y-2" aria-label="会話">
              {conv.data.messages.map((m) => (
                <li key={m.message_id} className={`flex ${m.sender_side === "salon" ? "justify-start" : "justify-end"}`}>
                  <div className="max-w-[85%] rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[13.5px]">
                    <p className="text-[10.5px] font-semibold text-sub">{m.sender_side === "salon" ? "サロン" : "美容師"} ・ {fmt(m.created_at)}{m.hidden && " ・ 非表示済み"}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <ReportResolveForm reportId={reportId} messages={conv.data.messages.filter((m) => !m.hidden).map((m) => ({ id: m.message_id, label: `${m.sender_side === "salon" ? "サロン" : "美容師"} ${fmt(m.created_at)}: ${m.body.slice(0, 24)}` }))} />
          </>
        )}
    </main>
  );
}
