"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitPartyReport } from "@/lib/party-reports/actions";
import { MILESTONE_QUESTIONS, MY_STATE_LABELS, REPORT_OPTIONS, RESULT_LABELS, type MyPartyReport } from "@/lib/party-reports/shared";

/** マイページの「実施結果のご確認」。美容師・サロン双方が、案件に応じたボタンで回答する（自由記入なし。相手の回答は表示しない）。 */
export function MyPartyReports({ reports }: { reports: MyPartyReport[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<{ id: string; msg: string } | null>(null);
  if (reports.length === 0) return null;
  const answer = (caseId: string, result: string) => start(async () => {
    setErr(null);
    const r = await submitPartyReport({ caseId, result });
    if (!r.success) setErr({ id: caseId, msg: r.error }); else router.refresh();
  });
  return (
    <section aria-labelledby="party-reports-h" id="reports" className="mt-6 rounded-2xl border border-line bg-surface p-6">
      <h2 id="party-reports-h" className="font-serif text-lg font-bold text-ink">実施結果のご確認</h2>
      <p className="mt-1 text-[12px] leading-relaxed text-sub">美容師とサロンの双方からいただいた回答をもとに、運営が確認します。日程の調整・ご連絡は引き続き運営を通じて行います。</p>
      <ul className="mt-4 space-y-3">
        {reports.map((r) => (
          <li key={r.case_id} className="rounded-xl border border-line bg-surface2 p-4">
            <p className="text-[14px] font-semibold text-ink">{r.label}{r.store_name ? `（${r.store_name}）` : ""}</p>
            <p className="mt-0.5 text-[11.5px] text-sub">{r.date ? `${r.date.replaceAll("-", "/")}${r.time ? ` ${r.time.slice(0, 5)}` : ""}` : "日付未設定"} ／ 受付番号 {r.ref}</p>
            <p className="mt-2 text-[12.5px] text-charcoal">{MY_STATE_LABELS[r.state]}</p>
            {r.my_result && <p className="mt-1 text-[12px] text-sub">あなたの回答: <b className="text-ink">{RESULT_LABELS[r.my_result] ?? r.my_result}</b></p>}
            {r.editable && (
              <div className="mt-3">
                <p className="text-[12px] text-sub">{r.my_result ? "回答を変更する場合は、もう一度選んでください。" : MILESTONE_QUESTIONS[r.milestone]}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {REPORT_OPTIONS[r.milestone].map((o) => (
                    <button key={o.value} type="button" disabled={pending} onClick={() => answer(r.case_id, o.value)}
                      className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-[13px] font-semibold disabled:opacity-60 ${r.my_result === o.value ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink"}`}>{o.label}</button>
                  ))}
                </div>
                {err?.id === r.case_id && <p role="alert" className="mt-2 text-[12px] text-[#8A2E2E]">{err.msg}</p>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
