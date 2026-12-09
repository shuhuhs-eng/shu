"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { inboxRespondVisitSlotsAction } from "@/lib/messages/actions";
import type { InboxVisitSlotsResult } from "@/lib/messages/rpc";

const fmt = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * 候補日時の表示・回答（0138、相手側＝サロン・美容師の受信画面）。
 * ★候補日時は本文（メッセージ）とは別に扱う。回答後も、回答自体はこのカードに残り、
 * 本文を書き直しても消えない（運営側も admin_get_visit_slot_responses で本文と
 * 別に確認できる）。
 */
export function VisitSlotPicker({ threadId, data }: { threadId: string; data: InboxVisitSlotsResult }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(data.response?.chosen_slot_id ?? null);
  // ★失敗・結果不明のときは同じ送信ID(rid)で再送する（components/messages/message-form.tsxと同じ方針）。
  // 成功を確認したときだけ新しいridへ切り替える。
  const [rid, setRid] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data.available || data.slots.length === 0) return null;

  const already = data.response !== null;

  async function respond(response: "selected" | "none_work") {
    if (busy) return;
    if (response === "selected" && !selected) {
      setError("候補日時を選んでください。");
      return;
    }
    setBusy(true);
    setError(null);
    const r = await inboxRespondVisitSlotsAction({ rid, threadId, response, chosenSlotId: response === "selected" ? selected : null });
    setBusy(false);
    if (r.ok) { setRid(crypto.randomUUID()); router.refresh(); }
    else setError(r.error);
  }

  return (
    <section className="mt-6 rounded-2xl border border-line bg-surface2 p-4" aria-label="候補日時">
      <h2 className="text-[13px] font-bold text-ink">候補日時</h2>
      {already && (
        <p className="mt-1 text-[12px] text-sub">
          回答済み: {data.response!.response === "selected" ? fmt(data.slots.find((s) => s.id === data.response!.chosen_slot_id)?.starts_at ?? "") + "を選択" : "いずれも難しいと回答"}
          （変更する場合は、下から選び直して送信してください）
        </p>
      )}
      <ul className="mt-3 grid gap-2">
        {data.slots.map((s) => (
          <li key={s.id}>
            <label className="flex min-h-[44px] items-center gap-2 rounded-xl border border-line bg-surface px-3 text-[13px]">
              <input type="radio" name="slot" checked={selected === s.id} onChange={() => setSelected(s.id)} disabled={busy} />
              <span>{fmt(s.starts_at)}</span>
              {s.note && <span className="text-[11px] text-sub">（{s.note}）</span>}
            </label>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-[12px] text-[#8A2E2E]">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !selected} onClick={() => void respond("selected")} className="min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white disabled:opacity-50">
          {busy ? "送信中…" : "この日時で回答する"}
        </button>
        <button type="button" disabled={busy} onClick={() => void respond("none_work")} className="min-h-[44px] rounded-full border border-line px-5 text-[13px] font-semibold text-ink disabled:opacity-50">
          いずれも難しい
        </button>
      </div>
    </section>
  );
}
