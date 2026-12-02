"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reportConversationAction, setConversationBlockAction, setConversationClosedAction } from "@/lib/conversations/actions";
import { REPORT_DETAIL_MAX, REPORT_REASONS } from "@/lib/conversations/shared";

/**
 * 会話のメニュー（終了・ブロック・通報）。終了とブロックは美容師のみ、通報は双方。
 * ★破壊的ではない操作（メッセージは消えない）。ブロックは相手に理由を伝えず、送信できなくするだけ。いつでも解除できる。
 */
export function ConversationActions(props: { conversationId: string; storeId: string; side: "stylist" | "salon"; status: string; blocked: boolean | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<string>(REPORT_REASONS[0].value);
  const [detail, setDetail] = useState("");

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setMsg(null);
    start(async () => {
      try { const r = await fn(); if (!r.ok) { setMsg(r.error ?? "処理を完了できませんでした。"); return; } setMsg(done); router.refresh(); }
      catch { setMsg("結果を確認できませんでした。通信を確認してもう一度お試しください。"); }
    });
  }
  const btn = "min-h-[44px] w-full rounded-xl border border-line bg-surface px-4 text-left text-[13px] font-semibold text-ink disabled:opacity-60";

  return (
    <details className="relative">
      <summary className="flex min-h-[44px] min-w-[44px] cursor-pointer list-none items-center justify-center rounded-full border border-line bg-surface px-3 text-[12px] font-semibold text-ink" aria-label="会話のメニュー">メニュー</summary>
      <div className="absolute right-0 z-10 mt-2 w-[min(86vw,320px)] space-y-2 rounded-2xl border border-line bg-bg p-3 shadow-lg">
        {props.side === "stylist" && props.status !== "stopped" && (
          <button disabled={pending} className={btn} onClick={() => run(() => setConversationClosedAction(props.conversationId, props.status !== "closed"), props.status === "closed" ? "再開しました。" : "終了しました。サロンからは送信できなくなります。")}>
            {props.status === "closed" ? "このやり取りを再開する" : "このやり取りを終了する"}
          </button>
        )}
        {props.side === "stylist" && props.blocked && (
          <button disabled={pending} className={btn} onClick={() => run(async () => {
            const a = await setConversationBlockAction(props.storeId, "store", false); if (!a.ok) return a;
            return setConversationBlockAction(props.storeId, "organization", false);
          }, "ブロックを解除しました。")}>ブロックを解除する</button>
        )}
        {props.side === "stylist" && !props.blocked && (
          <>
            <button disabled={pending} className={btn} onClick={() => run(() => setConversationBlockAction(props.storeId, "store", true), "この店舗をブロックしました。")}>この店舗をブロックする</button>
            <button disabled={pending} className={btn} onClick={() => run(() => setConversationBlockAction(props.storeId, "organization", true), "この会社の全店舗をブロックしました。")}>この会社の全店舗をブロックする</button>
            <p className="px-1 text-[10.5px] leading-relaxed text-sub">ブロックすると、相手は送信できなくなります（理由は相手に伝わりません）。いつでもこの画面から解除できます。</p>
          </>
        )}
        <button disabled={pending} className={btn} onClick={() => setReporting((v) => !v)} aria-expanded={reporting}>この会話を通報する</button>
        {reporting && (
          <form className="space-y-2 rounded-xl bg-surface2 p-3" onSubmit={(e) => { e.preventDefault(); run(() => reportConversationAction(props.conversationId, reason, detail), "通報しました。運営が内容を確認します。"); setReporting(false); setDetail(""); }}>
            <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="通報の理由" className="min-h-[44px] w-full rounded-xl border border-line bg-surface px-3 text-[16px] sm:text-[13px]">
              {REPORT_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <textarea value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={REPORT_DETAIL_MAX} rows={3} aria-label="通報の内容（任意）" placeholder="状況（任意）" className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-[16px] sm:text-[13px]" />
            <p className="text-[10.5px] leading-relaxed text-sub">通報すると、運営がこの会話の内容を確認することがあります。通報のない会話を運営が読むことはありません。</p>
            <button disabled={pending} className="min-h-[44px] w-full rounded-full bg-ink text-[13px] font-semibold text-white disabled:opacity-60">通報する</button>
          </form>
        )}
        {msg && <p role="status" className="px-1 text-[12px] text-charcoal">{msg}</p>}
      </div>
    </details>
  );
}
