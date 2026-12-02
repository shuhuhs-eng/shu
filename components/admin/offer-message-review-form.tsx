"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { reviewOfferMessage } from "@/lib/offer-messages/actions";
import { OFFER_MESSAGE_MAX } from "@/lib/offer-messages/shared";

/** 運営: 補足メッセージ・成果条件の文を確認し、そのまま承認／直して承認／差し戻し。差し戻した文面は美容師に表示されない。 */
export function OfferMessageReviewForm({ offerId, initialText, initialCondition }: { offerId: string; initialText: string; initialCondition: string | null }) {
  const router = useRouter();
  const [text, setText] = useState(initialText);
  const [cond, setCond] = useState(initialCondition ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go(decision: "approve" | "reject") {
    if (busy) return; setBusy(true); setMsg(null);
    const r = await reviewOfferMessage({ offerId, decision, text: text.trim() === initialText.trim() ? null : text, conditionText: initialCondition !== null && cond.trim() !== initialCondition.trim() ? cond : null, note: note.trim() || null });
    setBusy(false);
    if (r.success) router.refresh(); else setMsg(r.error);
  }
  return (
    <div className="mt-3 grid gap-2">
      {initialText !== "" && <label className="text-[12px] text-sub">補足メッセージ（美容師に表示する文面）<textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={OFFER_MESSAGE_MAX} aria-label="美容師に表示する補足メッセージ" className="mt-1 min-h-20 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[13px]" /></label>}
      {initialCondition !== null && <label className="text-[12px] text-sub">成果条件の文（美容師に表示する文面）<textarea value={cond} onChange={(e) => setCond(e.target.value)} maxLength={OFFER_MESSAGE_MAX} aria-label="美容師に表示する成果条件の文" className="mt-1 min-h-20 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[13px]" /></label>}
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="運営メモ（任意・相手には見えません）" aria-label="運営メモ" className="min-h-[44px] w-full rounded-xl border border-line bg-surface px-3 text-[13px]" />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy || (initialText !== "" && !text.trim()) || (initialCondition !== null && !cond.trim())} onClick={() => void go("approve")} className="min-h-[44px] rounded-full bg-ink text-[13px] font-semibold text-white disabled:opacity-50">{text.trim() === initialText.trim() && (initialCondition === null || cond.trim() === initialCondition.trim()) ? "承認して表示する" : "直して承認する"}</button>
        <button type="button" disabled={busy} onClick={() => void go("reject")} className="min-h-[44px] rounded-full border border-line bg-surface text-[13px] font-semibold text-ink disabled:opacity-50">差し戻す（非表示）</button>
      </div>
      {msg && <p role="alert" className="text-[12px] text-[#8A2E2E]">{msg}</p>}
    </div>
  );
}
