"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { applyVisitReports, finalizePartyReport, resendPartyReport, resolvePartyReport } from "@/lib/party-reports/actions";
import type { AdminPartyReport } from "@/lib/party-reports/shared";

const btn = "inline-flex min-h-[44px] items-center rounded-full border border-line bg-surface px-4 text-[12.5px] font-semibold text-ink disabled:opacity-60";
/** 運営: 未回答側への再送／不一致の解消／最終確認／実施の回答の反映。 */
export function AdminPartyReportActions({ row }: { row: AdminPartyReport }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [note, setNote] = useState("");
  if (row.finalized_at) return null;
  const run = (f: () => Promise<{ success: boolean; error?: string; detail?: unknown }>, ok?: string) => start(async () => {
    setMsg(null); const r = await f();
    if (!r.success) setMsg(r.error ?? "処理できませんでした。"); else { if (ok) setMsg(ok); router.refresh(); }
  });
  const unanswered = !row.salon_result || !row.stylist_result;
  const yes = row.milestone === "offer" ? "offered" : row.milestone === "joined" ? "joined" : "held";
  const agreed = row.state === "matched" && row.salon_result === yes && row.stylist_result === yes;
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        {unanswered && <button type="button" className={btn} disabled={pending} onClick={() => run(() => resendPartyReport({ caseId: row.case_id, party: null }), "未回答の方へ確認を再送しました（12時間以内の再送・回答済みの方への送信は行われません）。")}>未回答の方へ再送</button>}
        {row.milestone === "implementation" && agreed && row.request_id && <button type="button" className={btn} disabled={pending} onClick={() => run(() => applyVisitReports({ requestId: row.request_id! }), "回答を確認記録に反映しました。受付画面で「実施済み」へ進めてください。")}>回答を確認記録に反映</button>}
        {row.milestone !== "implementation" && agreed && <button type="button" className={btn} disabled={pending} onClick={() => run(() => finalizePartyReport({ caseId: row.case_id, outcome: "confirmed", note: null }))}>最終確認（{row.milestone === "joined" ? "入社確認済み" : "内定成立・請求予定として記録"}）</button>}
      </div>
      {(row.state === "mismatch" || (row.milestone !== "implementation" && row.state !== "waiting")) && (
        <div className="space-y-2">
          <label className="block text-[11.5px] text-sub">メモ（電話などで確認した内容。個人情報は書かない）
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-line bg-surface p-2 text-[13px]" /></label>
          <div className="flex flex-wrap gap-2">
            {row.state === "mismatch" && <button type="button" className={btn} disabled={pending || !note.trim()} onClick={() => run(() => resolvePartyReport({ caseId: row.case_id, note }), "不一致を解消済みにしました。")}>不一致を解消（確認した旨を記録）</button>}
            {row.milestone !== "implementation" && row.state === "resolved" && <button type="button" className={btn} disabled={pending} onClick={() => run(() => finalizePartyReport({ caseId: row.case_id, outcome: "confirmed", note: note || null }))}>最終確認（確認済み）</button>}
            {row.milestone !== "implementation" && <button type="button" className={btn} disabled={pending || !note.trim()} onClick={() => run(() => finalizePartyReport({ caseId: row.case_id, outcome: "not_billable", note }))}>請求対象外として終了</button>}
          </div>
        </div>
      )}
      {msg && <p role="status" className="text-[12px] text-sub">{msg}</p>}
    </div>
  );
}
