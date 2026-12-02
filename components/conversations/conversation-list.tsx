import Link from "next/link";
import { CONV_STATUS_LABEL, type ConversationRow } from "@/lib/conversations/shared";

const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "");

/** 会話の一覧（未読は強調）。title は相手の表示名（美容師側=店舗名、サロン側=美容師の表示名）。 */
export function ConversationList({ rows, titleOf, hrefOf, showStore = false }: {
  rows: ConversationRow[]; titleOf: (r: ConversationRow) => string; hrefOf: (r: ConversationRow) => string; showStore?: boolean;
}) {
  if (rows.length === 0) return <p className="mt-8 rounded-2xl border border-line bg-surface p-8 text-center text-[13px] leading-relaxed text-sub" data-testid="conv-empty">まだメッセージのやり取りはありません。</p>;
  return (
    <ul className="mt-6 space-y-2.5">
      {rows.map((r) => (
        <li key={r.conversation_id}>
          <Link href={hrefOf(r)} className="block min-h-[44px] rounded-2xl border border-line bg-surface p-4 hover:bg-surface2" data-unread={r.unread ? "1" : "0"}>
            <div className="flex items-start justify-between gap-3">
              <p className={`min-w-0 truncate text-[14px] text-ink ${r.unread ? "font-bold" : "font-semibold"}`}>
                {titleOf(r)}
                {showStore && r.store_name && <span className="ml-2 text-[11px] font-normal text-sub">{r.store_name}</span>}
              </p>
              <span className="flex shrink-0 items-center gap-2">
                {r.unread && <span className="rounded-full bg-[#C24545] px-2 py-0.5 text-[10.5px] font-bold text-white" data-testid="unread-dot">未読</span>}
                <span className="text-[10.5px] text-sub">{fmt(r.last_message_at)}</span>
              </span>
            </div>
            <p className="mt-1 truncate text-[12.5px] text-charcoal">{r.last_preview ?? "（まだメッセージはありません）"}</p>
            {r.status !== "open" && <p className="mt-1 text-[10.5px] font-semibold text-sub">{CONV_STATUS_LABEL[r.status]}</p>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
