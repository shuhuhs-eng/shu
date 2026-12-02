"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { markConversationReadAction } from "@/lib/conversations/actions";
import { DIRECT_MESSAGING_STOPPED_NOTE, type ConversationMessage } from "@/lib/conversations/shared";

const POLL_MS = 20000;
const fmt = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * 会話画面（0135から閲覧専用）。直接メッセージは停止したため入力欄は無く、過去の履歴だけを表示する。
 * 開いている間は一定間隔で更新し、表示した分を既読にする。
 */
export function ConversationThread(props: {
  conversationId: string; messages: ConversationMessage[]; canSend: boolean; readOnly: boolean; initialRequestId: string;
  closedNote?: string | null;
}) {
  const router = useRouter();
  const endRef = useRef<HTMLDivElement>(null);
  const lastSeq = props.messages.length ? props.messages[props.messages.length - 1].seq : 0;

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [lastSeq]);
  useEffect(() => { void markConversationReadAction(props.conversationId).then(() => router.refresh()).catch(() => {}); }, [props.conversationId, lastSeq, router]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, POLL_MS);
    return () => clearInterval(t);
  }, [router]);

  return (
    <div className="flex min-h-[60vh] flex-col">
      <ol className="flex-1 space-y-2.5 pb-4" aria-label="メッセージ">
        {props.messages.length === 0 && <li className="py-10 text-center text-[13px] text-sub">まだメッセージはありません。</li>}
        {props.messages.map((m) => (
          <li key={m.message_id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed ${m.mine ? "bg-ink text-white" : "border border-line bg-surface text-ink"}`}>
              {m.hidden ? <p className="text-[12px] italic opacity-80">運営により非表示にされたメッセージです。</p> : <p className="whitespace-pre-wrap break-words">{m.body}</p>}
              <p className={`mt-1 text-[10.5px] ${m.mine ? "text-white/70" : "text-sub"}`}>{fmt(m.created_at)}</p>
              {!m.mine && !m.hidden && m.contact_warning && <p className="mt-1 text-[10.5px] text-[#8A2E2E]">※ 連絡先の記載があります。個人情報の取り扱いにご注意ください。</p>}
            </div>
          </li>
        ))}
        <div ref={endRef} />
      </ol>

      <p className="sticky bottom-0 -mx-5 border-t border-line bg-bg px-5 py-4 text-center text-[12.5px] leading-relaxed text-sub" data-testid="cannot-send">
        {DIRECT_MESSAGING_STOPPED_NOTE}
      </p>
    </div>
  );
}
