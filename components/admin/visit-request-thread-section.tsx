import { ThreadMessages, adminItems } from "@/components/messages/thread-view";
import { MessageForm } from "@/components/messages/message-form";
import { postAdminMessageAction } from "@/lib/messages/actions";
import { requestIdFrom } from "@/lib/messages/shared";
import type { AdminThreadDetail, AdminThreadRow } from "@/lib/messages/rpc";

const AUDIENCE_LABEL: Record<"salon" | "stylist", string> = { salon: "サロン宛", stylist: "美容師宛" };

/**
 * 受付案件（admin_visit_requests）に紐づく連絡スレッドを、サロン宛・美容師宛を
 * 分けてこの1画面にまとめて表示する（法人・複数店舗対応外・運営三者間調整機能、0138）。
 *
 * ★初回連絡（admin_visit_forward_to_salon等）と日程確定連絡（admin_visit_notify_schedule）が
 * 別々のスレッドとして作られても、0138でadmin_threads.visit_request_idが設定されていれば
 * ここに並んで表示される（1つのスレッドに統合する必要はない）。
 * ★送受信履歴（ThreadMessages）・運営の返信欄（MessageForm→既存admin_post_message、0061・無変更）
 * はいずれも既存の/admin/messages/[threadId]で使われている部品をそのまま再利用しており、
 * 新しい業務ロジックは追加していない。
 * ★0138未適用のDBでは、呼び出し元（admin_list_threadsへのp_visit_request_id指定）が
 * エラーになるため、呼び出し元page.tsx側でその場合は何も表示しない設計にしている。
 */
export function VisitRequestThreadSection({
  threads,
}: {
  threads: { row: AdminThreadRow; detail: AdminThreadDetail | null }[];
}) {
  if (threads.length === 0) {
    return (
      <section className="mt-6 rounded-2xl border border-line bg-surface p-4">
        <h2 className="text-[13px] font-bold text-ink">サロン・美容師との連絡</h2>
        <p className="mt-2 text-[12px] text-sub">この受付案件に紐づく連絡はまだありません（「①サロンへ連絡する」等を行うと、ここに表示されます）。</p>
      </section>
    );
  }
  return (
    <section className="mt-6 grid gap-4" aria-label="サロン・美容師との連絡">
      <h2 className="text-[13px] font-bold text-ink">サロン・美容師との連絡（{threads.length}件）</h2>
      {threads.map(({ row, detail }) => (
        <div key={row.id} className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-surface2 px-2 py-0.5 text-[11px] font-semibold text-charcoal">{AUDIENCE_LABEL[row.audience]}</span>
            <span className="text-[13px] font-semibold text-ink">{row.subject}</span>
            {row.status === "waiting_admin" && (
              <span className="rounded-full bg-[#C24545]/10 px-2 py-0.5 text-[11px] font-bold text-[#8A2E2E]">返信待ち</span>
            )}
          </div>
          {!detail ? (
            <p className="mt-2 text-[12px] text-[#8A2E2E]">この連絡の内容を取得できませんでした。時間をおいて開き直してください。</p>
          ) : (
            <>
              <ThreadMessages items={adminItems(detail.messages)} />
              <MessageForm
                action={postAdminMessageAction}
                initialRequestId={requestIdFrom(undefined)}
                hidden={{ thread_id: row.id }}
                kinds={[
                  { value: "to_recipient", label: "相手に送信（相手に見えます）" },
                  { value: "internal_note", label: "運営内部メモ（相手には見えません）" },
                  { value: "offline_log", label: "電話・対面などの記録（相手には見えません）" },
                ]}
                submitLabel="追加する"
                note="二重に押しても、同じ内容は1件だけ保存されます。通知メールは送信されません。"
              />
            </>

          )}
          <p className="mt-2 text-[11px] text-sub">
            <a href={`/admin/messages/${row.id}`} className="underline">この連絡だけを単独で開く</a>
          </p>
        </div>
      ))}
    </section>
  );
}
