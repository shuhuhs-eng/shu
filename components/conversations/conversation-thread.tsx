"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markConversationReadAction, sendConversationMessageAction } from "@/lib/conversations/actions";
import {
  CONTACT_WARNING_TEXT, CONV_BODY_MAX, UNKNOWN_RESULT_MESSAGE, type ConversationMessage,
} from "@/lib/conversations/shared";

const POLL_MS = 20000;
const fmt = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * 会話画面（吹き出し＋下部固定の入力欄）。
 * ★送信ID（rid）は成功を確認するまで同じ値。失敗・通信切れ・結果不明のときは入力と送信IDを保持し、同じ内容で再送できる。
 * ★連絡先（電話・メール・SNS）が本文にあると、送信前に確認を出す（警告のみ。確認すれば送れる）。
 * ★開いている間は一定間隔で新着を取り込み、表示した分を既読にする。
 */
export function ConversationThread(props: {
  conversationId: string; messages: ConversationMessage[]; canSend: boolean; readOnly: boolean; initialRequestId: string;
  closedNote?: string | null;
}) {
  const router = useRouter();
  const [rid, setRid] = useState(props.initialRequestId);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unknown, setUnknown] = useState(false);
  const [needConfirm, setNeedConfirm] = useState(false);
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);
  const lastSeq = props.messages.length ? props.messages[props.messages.length - 1].seq : 0;

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [lastSeq]);
  useEffect(() => { void markConversationReadAction(props.conversationId).then(() => router.refresh()).catch(() => {}); }, [props.conversationId, lastSeq, router]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, POLL_MS);
    return () => clearInterval(t);
  }, [router]);

  function submit(confirm: boolean) {
    if (pending) return;
    const fd = new FormData();
    fd.set("rid", rid); fd.set("conversation_id", props.conversationId); fd.set("body", body);
    if (confirm) fd.set("confirm_contact", "1");
    setError(null); setUnknown(false);
    start(async () => {
      let res;
      try { res = await sendConversationMessageAction(fd); }
      catch { setUnknown(true); setError(UNKNOWN_RESULT_MESSAGE); return; }
      if (!res.ok) { setError(res.error); setNeedConfirm(false); return; }
      if (!res.sent) { setNeedConfirm(true); return; }
      setRid(crypto.randomUUID()); setBody(""); setNeedConfirm(false);
      router.refresh();
    });
  }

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

      {props.canSend ? (
        <form onSubmit={(e) => { e.preventDefault(); submit(false); }} className="sticky bottom-0 -mx-5 border-t border-line bg-bg px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3" aria-busy={pending}>
          {needConfirm && (
            <div role="alert" className="mb-2 rounded-xl border border-[#C79A2E]/40 bg-[#FBF5E4] p-3 text-[12px] leading-relaxed text-[#6B4E0A]">
              <p>{CONTACT_WARNING_TEXT}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" disabled={pending} onClick={() => setNeedConfirm(false)} className="min-h-[44px] rounded-full border border-line bg-surface text-[13px] font-semibold text-ink">修正する</button>
                <button type="button" disabled={pending} onClick={() => submit(true)} className="min-h-[44px] rounded-full bg-ink text-[13px] font-semibold text-white">このまま送信</button>
              </div>
            </div>
          )}
          {error && <p role="alert" data-unknown={unknown ? "1" : "0"} className="mb-2 rounded-lg bg-[#C24545]/10 px-3 py-2 text-[12.5px] leading-relaxed text-[#8A2E2E]">{error}</p>}
          <div className="flex items-end gap-2">
            <textarea value={body} onChange={(e) => { setBody(e.target.value); setNeedConfirm(false); }} maxLength={CONV_BODY_MAX} rows={2} aria-label="メッセージ" placeholder="メッセージを入力"
              className="min-h-[44px] flex-1 resize-none rounded-2xl border border-line bg-surface px-3 py-2.5 text-[16px] sm:text-[14px]" />
            <button disabled={pending || body.trim().length === 0} className="min-h-[44px] min-w-[72px] rounded-full bg-ink px-4 text-[13px] font-semibold text-white disabled:opacity-50">
              {pending ? "送信中…" : unknown || error ? "再送" : "送信"}
            </button>
          </div>
          <p className="mt-1.5 text-[10.5px] text-sub">無料でやり取りできます（スカウト枠は消費しません）。二重に押しても1件だけ送られます。</p>
          <input type="hidden" data-testid="rid" value={rid} readOnly />
        </form>
      ) : (
        <p className="sticky bottom-0 -mx-5 border-t border-line bg-bg px-5 py-4 text-center text-[12.5px] text-sub" data-testid="cannot-send">
          {props.closedNote ?? (props.readOnly ? "閲覧のみの権限のため、送信できません。" : "現在、この会話には送信できません。")}
        </p>
      )}
    </div>
  );
}
