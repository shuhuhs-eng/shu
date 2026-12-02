"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { resolveConversationReportAction } from "@/lib/conversations/actions";

/** 運営: 通報への対応。非表示（1件を選ぶ）／会話を停止／問題なしとして却下。対応は監査に記録される。 */
export function ReportResolveForm({ reportId, messages }: { reportId: string; messages: { id: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [decision, setDecision] = useState("dismiss");
  const [messageId, setMessageId] = useState(messages[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  function submit(e: React.FormEvent) {
    e.preventDefault(); if (pending) return;
    const fd = new FormData(); fd.set("report_id", reportId); fd.set("decision", decision); fd.set("message_id", messageId); fd.set("note", note);
    setMsg(null);
    start(async () => {
      try { const r = await resolveConversationReportAction(fd); if (!r.ok) { setMsg(r.error); return; } router.push("/admin/conversation-reports"); router.refresh(); }
      catch { setMsg("結果を確認できませんでした。一覧で状態を確認してください。"); }
    });
  }
  return (
    <form onSubmit={submit} className="mt-6 grid gap-3 rounded-2xl border border-line bg-surface p-4">
      <label className="text-[12.5px] font-semibold text-ink">対応
        <select value={decision} onChange={(e) => setDecision(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-line bg-surface px-3 text-[16px] sm:text-[13px]">
          <option value="dismiss">問題なし（通報を却下）</option>
          <option value="hide_message">メッセージを非表示にする</option>
          <option value="stop_conversation">会話を停止する（双方とも送信不可）</option>
        </select>
      </label>
      {decision === "hide_message" && (
        <label className="text-[12.5px] font-semibold text-ink">非表示にするメッセージ
          <select value={messageId} onChange={(e) => setMessageId(e.target.value)} className="mt-1 min-h-[44px] w-full rounded-xl border border-line bg-surface px-3 text-[16px] sm:text-[13px]">
            {messages.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
      )}
      <label className="text-[12.5px] font-semibold text-ink">対応のメモ（500文字以内）
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[16px] sm:text-[13px]" />
      </label>
      {msg && <p role="alert" className="rounded-lg bg-[#C24545]/10 px-3 py-2 text-[12.5px] text-[#8A2E2E]">{msg}</p>}
      <button disabled={pending || (decision === "hide_message" && !messageId)} className="min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white disabled:opacity-60">{pending ? "処理中…" : "この内容で対応する"}</button>
      <p className="text-[11px] leading-relaxed text-sub">対応は監査に記録されます。メッセージは削除されません（非表示は当事者の画面で本文が隠れるだけです）。</p>
    </form>
  );
}
