import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { opsListReports } from "@/lib/conversations/ops";
import { REPORT_REASON_LABEL } from "@/lib/conversations/shared";
import { ErrorBox } from "@/components/admin/directory-ui";

type SP = Promise<Record<string, string | string[] | undefined>>;
const STATUS: Record<string, string> = { open: "未対応", actioned: "対応済み", dismissed: "却下" };
const fmt = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * 運営: メッセージの通報。★ここにはメッセージ本文を出さない。通報のあった会話だけ、詳細で「会話を読む」を押した時に閲覧でき、閲覧は監査に記録される。
 */
export default async function ConversationReportsPage({ searchParams }: { searchParams: SP }) {
  const { supabase } = await requireAdminOperator("/admin/conversation-reports");
  const sp = await searchParams;
  const st = typeof sp.status === "string" && sp.status in STATUS ? (sp.status as "open" | "actioned" | "dismissed") : "open";
  const res = await opsListReports(supabase, st);
  return (
    <main className="mx-auto max-w-[900px] px-5 py-10">
      <div className="mb-6 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach Admin</span><hr className="h-px flex-1 border-0 bg-line" /></div>
      <h1 className="font-serif text-2xl font-bold text-ink">メッセージの通報</h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-sub">美容師・サロンから通報された会話です。通報のない会話の本文は、運営も読めません。本文の閲覧と対応は、すべて監査に記録されます。</p>
      <nav className="mt-4 flex gap-2 text-[12.5px]" aria-label="状態">
        {Object.entries(STATUS).map(([k, v]) => <Link key={k} href={`/admin/conversation-reports?status=${k}`} className={`inline-flex min-h-[44px] items-center rounded-full border px-4 font-semibold ${k === st ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink"}`}>{v}</Link>)}
      </nav>
      {!res.ok ? <ErrorBox reason={res.reason === "not_found" ? "error" : res.reason} /> : res.data.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-line bg-surface p-8 text-center text-[13px] text-sub">該当する通報はありません。</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {res.data.map((r) => (
            <li key={r.report_id}>
              <Link prefetch={false} href={`/admin/conversation-reports/${r.report_id}`} className="block rounded-2xl border border-line bg-surface p-4 hover:bg-surface2">
                <p className="text-[14px] font-semibold text-ink">{r.store_name} ／ {r.stylist_public_name}</p>
                <p className="mt-1 text-[12.5px] text-charcoal">{REPORT_REASON_LABEL[r.reason] ?? r.reason}（{r.reporter_side === "stylist" ? "美容師から" : "サロンから"}）</p>
                <p className="mt-1 text-[11px] text-sub">{fmt(r.created_at)} ／ メッセージ{r.message_count}件 ／ 会話: {r.conversation_status === "stopped" ? "停止中" : r.conversation_status === "closed" ? "終了" : "やり取り中"}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
