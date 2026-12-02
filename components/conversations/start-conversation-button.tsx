"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startConversationAction } from "@/lib/conversations/actions";

/** 会話を開始する（既にあれば開く）。無料。開始の条件（美容師の意思）はDBが確認する。 */
export function StartConversationButton({ origin, sourceId, label = "メッセージを送る", className }: { origin: "scout" | "interest"; sourceId: string; label?: string; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-3">
      <button type="button" disabled={pending} data-testid="start-conversation"
        className={className ?? "min-h-[44px] w-full rounded-full border border-line bg-surface px-5 text-[13px] font-semibold text-ink disabled:opacity-60"}
        onClick={() => { setError(null); start(async () => {
          try { const r = await startConversationAction(origin, sourceId); if (!r.ok) { setError(r.error); return; } router.push(r.path); }
          catch { setError("結果を確認できませんでした。通信を確認してもう一度お試しください。"); }
        }); }}>
        {pending ? "開いています…" : label}
      </button>
      <p className="mt-1 text-[10.5px] text-sub">無料でやり取りできます（スカウト枠は消費しません）。</p>
      {error && <p role="alert" className="mt-1.5 text-[12px] leading-relaxed text-[#8A2E2E]">{error}</p>}
    </div>
  );
}
