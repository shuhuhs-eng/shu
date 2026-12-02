import Link from "next/link";

/** マイページの「メッセージ」入口。未読会話の数を表示する（取得できないときは数を出さず、0とも見せない）。 */
export function MessageEntry({ href, unread, description }: { href: string; unread: number | null; description: string }) {
  return (
    <Link href={href} className="flex items-center justify-between rounded-2xl border border-line bg-surface p-5" data-testid="message-entry">
      <span>
        <span className="eyebrow block">メッセージ</span>
        <span className="mt-1 block text-[13px] text-charcoal">{description}</span>
      </span>
      <span className="flex items-center gap-2">
        {unread != null && unread > 0 && <span className="rounded-full bg-[#C24545] px-2.5 py-1 text-[11px] font-bold text-white" data-testid="message-unread" aria-label={`未読${unread}件`}>{unread > 99 ? "99+" : unread}</span>}
        <span aria-hidden className="text-sub">→</span>
      </span>
    </Link>
  );
}
