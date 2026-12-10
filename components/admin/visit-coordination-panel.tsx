"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { forwardVisitToSalon, notifyVisitSchedule, recordSalonResponse, recordVisitSlots, setVisitSlotSelection, setVisitTime } from "@/lib/admin/visit-requests-actions";
import { KIND_LABELS, SALON_RESPONSE_LABELS, kindHasFee, type VisitDetail } from "@/lib/admin/visit-requests-shared";
import { isoToJstLocal } from "@/lib/interests/visit-preferences";

const sel = "min-h-[44px] w-full rounded-xl border border-line bg-surface px-3 text-[13px]";
const btn = "min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white disabled:opacity-50";
const ta = "min-h-24 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[13px]";
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "");
const jst = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * 三者間の調整（運営のみ）: ①サロンへ連絡 → ②サロンの回答を記録 → ③双方の日程候補を記録 → ④日時の確定（日付は「状態を更新する」）→ ⑤双方へ連絡。
 * 美容師とサロンは直接やり取りしない。連絡は既存の運営連絡（スレッド）で届き、返信は運営が受け取る。画面の順序は目安で、最終判断はDB。
 */
export function VisitCoordinationPanel({ d, stylistName, storeName, stylistSlotOptions, preferredSlots = [] }: {
  d: VisitDetail; stylistName: string; storeName: string; stylistSlotOptions: { id: string; starts_at: string; note: string | null }[];
  /** 本人が送信時に入力した希望日時（0139）。null は取得失敗（「希望なし」とは表示しない）。 */
  preferredSlots?: string[] | null;
}) {
  const router = useRouter();
  const kind = KIND_LABELS[d.kind] ?? d.kind;
  const finished = d.status === "attended" || d.status === "closed" || !!d.merged_into_request_id;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (fn: () => Promise<{ success: boolean; error?: string }>, after?: () => void) => {
    if (busy) return; setBusy(true); setMsg(null);
    const r = await fn(); setBusy(false);
    if (r.success) { after?.(); router.refresh(); } else setMsg(r.error ?? "保存できませんでした。");
  };

  // ① サロンへ連絡
  const [fSubject, setFSubject] = useState(`${kind}のご希望が届いています`);
  const [fBody, setFBody] = useState(`${stylistName}さんから「${kind}」のご希望が届いています（${storeName}）。\n受け入れの可否と、ご都合のよい日時（複数）をお知らせください。運営が間に入って日程を調整します。`);
  const [fRid] = useState(newId);
  // 候補日時の提示（0138）: 送信前に、本人（美容師）の候補からサロンへ提示する分を選ぶ。
  const [fSelectedSlots, setFSelectedSlots] = useState<Set<string>>(new Set());
  async function forwardToSalon() {
    if (busy) return;
    setBusy(true); setMsg(null);
    const sel = await setVisitSlotSelection({ visitRequestId: d.id, party: "stylist", slotIds: [...fSelectedSlots] });
    if (!sel.success) { setBusy(false); setMsg(sel.error); return; }
    const r = await forwardVisitToSalon({ requestId: fRid, visitRequestId: d.id, subject: fSubject, body: fBody });
    setBusy(false);
    if (r.success) router.refresh(); else setMsg(r.error);
  }
  // ② サロンの回答
  const [resp, setResp] = useState<"accepted" | "declined" | "adjusting">((d.salon_response === "accepted" || d.salon_response === "declined" || d.salon_response === "adjusting") ? d.salon_response : "accepted");
  const [respNote, setRespNote] = useState(d.salon_response_note ?? "");
  // ③ 日程候補
  const [party, setParty] = useState<"stylist" | "salon">("stylist");
  const [slotInputs, setSlotInputs] = useState<string[]>(["", ""]);
  const [slotNote, setSlotNote] = useState("");
  // 本人の希望日時を③の候補欄へ取り込む（記録は運営が「候補を記録する」を押したときだけ。サロンへ提示する候補は①で選ぶ）。
  function importPreferredSlots() {
    if (!preferredSlots || preferredSlots.length === 0) return;
    setParty("stylist");
    setSlotInputs(preferredSlots.map(isoToJstLocal));
    setMsg(null);
  }
  // ④ 時刻
  const [time, setTime] = useState((d.scheduled_time ?? "").slice(0, 5));
  // ⑤ 確定の連絡
  const dateText = d.scheduled_on ? `${d.scheduled_on.replace(/-/g, "/")}` : "";
  const when = `${dateText} ${(d.scheduled_time ?? time).slice(0, 5)}`;
  const [nSubject, setNSubject] = useState(`${kind}の日時が決まりました`);
  const [nStylist, setNStylist] = useState(`${kind}の日時が決まりました。\n日時: ${when}\nサロン: ${storeName}\n当日までに変更が必要な場合は、運営までご連絡ください。`);
  const [nSalon, setNSalon] = useState(`${stylistName}さんの${kind}の日時が決まりました。\n日時: ${when}\n当日までに変更が必要な場合は、運営までご連絡ください。`);
  const [nRidS] = useState(newId); const [nRidO] = useState(newId);

  const slots = d.slots ?? [];
  const canTime = d.status === "scheduling" || d.status === "scheduled";
  const canNotify = d.status === "scheduled" && !!d.scheduled_on && !!d.scheduled_time && !d.schedule_notified_at;

  return (
    <section className="mt-6 rounded-2xl border border-line bg-surface p-4" aria-labelledby="coord-h" data-testid="visit-coordination">
      <h2 id="coord-h" className="text-[13px] font-bold text-ink">三者間の調整（運営が間に入ります）</h2>
      <p className="mt-1 text-[11.5px] leading-relaxed text-sub">
        流れ: ①サロンへ連絡 → ②サロンの回答を記録 → ③双方の日程候補を記録 → ④日時を確定 → ⑤双方へ連絡 → 実施後に双方へ確認。
        {kindHasFee(d.kind) ? "見学・体験入店は、双方の「実施された」確認後に請求の対象になります。" : "面接のみでは料金は発生しません。"}
      </p>
      <ol className="mt-3 grid gap-1 text-[12px] text-charcoal">
        <li>① サロンへの連絡: {d.salon_notified_at ? `連絡済み（${jst(d.salon_notified_at)}）` : "未連絡"}</li>
        <li>② サロンの回答: {d.salon_response ? (SALON_RESPONSE_LABELS[d.salon_response] ?? d.salon_response) : "—"}{d.salon_response_note ? `（${d.salon_response_note}）` : ""}</li>
        <li>③ 日程候補: {slots.length === 0 ? "未記録" : slots.map((s) => `${s.party === "stylist" ? "本人" : "サロン"} ${jst(s.starts_at)}`).join(" / ")}</li>
        <li>④ 確定: {d.scheduled_on ? `${d.scheduled_on}${d.scheduled_time ? ` ${d.scheduled_time.slice(0, 5)}` : "（時刻未設定）"}` : "未確定"}</li>
        <li>⑤ 双方への連絡: {d.schedule_notified_at ? `連絡済み（${jst(d.schedule_notified_at)}）` : "未連絡"}</li>
      </ol>

      <div className="mt-3 rounded-xl border border-line bg-surface2 p-3" data-testid="visit-preferences">
        <h3 className="text-[12.5px] font-bold text-ink">本人の希望日時（送信時に入力・日本時間）</h3>
        {preferredSlots === null ? (
          <p role="alert" className="mt-1 text-[12px] text-[#8A2E2E]">希望日時を取得できませんでした。読み込み直してください（「希望なし」ではありません）。</p>
        ) : preferredSlots.length === 0 ? (
          <p className="mt-1 text-[12px] text-sub">希望日時の登録はありません（面接の希望や、希望日時の入力より前の受付など）。</p>
        ) : (
          <>
            <ul className="mt-1 grid gap-0.5 text-[12px] text-charcoal">
              {preferredSlots.map((iso, i) => <li key={iso}>第{i + 1}希望: {jst(iso)}</li>)}
            </ul>
            {!finished && (
              <button type="button" disabled={busy} onClick={importPreferredSlots} className="mt-1 min-h-[44px] text-left text-[12px] font-semibold text-ink underline">
                ③の候補欄（本人の候補）に取り込む
              </button>
            )}
          </>
        )}
      </div>

      {finished ? <p className="mt-3 rounded-lg bg-surface2 px-3 py-2 text-[12px] text-sub">この受付は終了しているため、調整の操作はできません。</p> : (
        <div className="mt-4 grid gap-5">
          {!d.salon_notified_at && (
            <div className="grid gap-2">
              <h3 className="text-[12.5px] font-bold text-ink">① サロンへ連絡する</h3>
              <input value={fSubject} onChange={(e) => setFSubject(e.target.value)} maxLength={120} aria-label="サロンへの連絡の件名" className={sel} />
              <textarea value={fBody} onChange={(e) => setFBody(e.target.value)} maxLength={4000} aria-label="サロンへの連絡の本文" className={ta} />
              {stylistSlotOptions.length > 0 && (
                <div className="grid gap-1 rounded-xl border border-line bg-surface2 p-3">
                  <p className="text-[11.5px] font-semibold text-ink">提示する候補日時（本人の候補から選ぶ・任意）</p>
                  <p className="text-[11px] text-sub">チェックした候補だけがサロンの受信画面に表示されます。選ばなければ候補日時は提示されません。</p>
                  {stylistSlotOptions.map((s) => (
                    <label key={s.id} className="flex min-h-[36px] items-center gap-2 text-[12px] text-charcoal">
                      <input type="checkbox" checked={fSelectedSlots.has(s.id)} disabled={busy}
                        onChange={(e) => setFSelectedSlots((prev) => { const next = new Set(prev); if (e.target.checked) next.add(s.id); else next.delete(s.id); return next; })} />
                      {jst(s.starts_at)}{s.note && <span className="text-sub">（{s.note}）</span>}
                    </label>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-sub">送るとサロンに通知され、希望の一覧にも表示されます。送る前にはサロンには見えません。</p>
              <button type="button" disabled={busy || !fRid || !fSubject.trim() || !fBody.trim()} className={btn}
                onClick={() => void forwardToSalon()}>サロンへ連絡する</button>
            </div>
          )}

          {d.salon_notified_at && (
            <div className="grid gap-2">
              <h3 className="text-[12.5px] font-bold text-ink">② サロンの回答を記録する</h3>
              <select value={resp} onChange={(e) => setResp(e.target.value as never)} className={sel} aria-label="サロンの回答">
                <option value="accepted">受け入れ可</option><option value="adjusting">調整中（条件の確認など）</option><option value="declined">対応不可</option>
              </select>
              <textarea value={respNote} onChange={(e) => setRespNote(e.target.value)} maxLength={1000} placeholder="回答の内容（運営の記録・相手には見えません）" aria-label="回答のメモ" className={ta} />
              <button type="button" disabled={busy} className={btn} onClick={() => void run(() => recordSalonResponse({ visitRequestId: d.id, response: resp, note: respNote.trim() || null }))}>回答を記録する</button>
            </div>
          )}

          <div className="grid gap-2">
            <h3 className="text-[12.5px] font-bold text-ink">③ 日程候補を記録する</h3>
            <select value={party} onChange={(e) => setParty(e.target.value as never)} className={sel} aria-label="候補を出した相手"><option value="stylist">本人（美容師）の候補</option><option value="salon">サロンの候補</option></select>
            {slotInputs.map((v, i) => (
              <input key={i} type="datetime-local" value={v} aria-label={`候補${i + 1}（日本時間）`} className={sel}
                onChange={(e) => setSlotInputs((a) => a.map((x, j) => (j === i ? e.target.value : x)))} />
            ))}
            {slotInputs.length < 5 && <button type="button" className="text-left text-[12px] text-sub underline" onClick={() => setSlotInputs((a) => [...a, ""])}>候補を追加する（最大5件）</button>}
            <input value={slotNote} onChange={(e) => setSlotNote(e.target.value)} maxLength={500} placeholder="補足（任意・例: 平日午前希望）" aria-label="候補の補足" className={sel} />
            <p className="text-[11px] text-sub">同じ相手の候補は、記録するたびに入れ替わります（空欄にして記録すると、その相手の候補を消せます）。</p>
            <button type="button" disabled={busy} className={btn}
              onClick={() => void run(() => recordVisitSlots({ visitRequestId: d.id, party, slots: slotInputs.filter(Boolean), note: slotNote.trim() || null }), () => setSlotInputs(["", ""]))}>候補を記録する</button>
          </div>

          {canTime && (
            <div className="grid gap-2">
              <h3 className="text-[12.5px] font-bold text-ink">④ 確定する時刻（日付は上の「状態を更新する」で確定）</h3>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="確定する時刻（日本時間）" className={sel} />
              <button type="button" disabled={busy || !time} className={btn} onClick={() => void run(() => setVisitTime({ visitRequestId: d.id, time }))}>時刻を保存する</button>
            </div>
          )}

          {canNotify && (
            <div className="grid gap-2">
              <h3 className="text-[12.5px] font-bold text-ink">⑤ 日時の確定を双方へ連絡する</h3>
              <input value={nSubject} onChange={(e) => setNSubject(e.target.value)} maxLength={120} aria-label="確定連絡の件名" className={sel} />
              <label className="text-[12px] text-sub">美容師へ<textarea value={nStylist} onChange={(e) => setNStylist(e.target.value)} maxLength={4000} className={ta + " mt-1"} /></label>
              <label className="text-[12px] text-sub">サロンへ<textarea value={nSalon} onChange={(e) => setNSalon(e.target.value)} maxLength={4000} className={ta + " mt-1"} /></label>
              <button type="button" disabled={busy || !nRidS || !nRidO} className={btn}
                onClick={() => void run(() => notifyVisitSchedule({ visitRequestId: d.id, ridStylist: nRidS, ridSalon: nRidO, subject: nSubject, bodyStylist: nStylist, bodySalon: nSalon }))}>双方へ連絡する</button>
            </div>
          )}
        </div>
      )}
      {msg && <p role="alert" className="mt-3 rounded-lg bg-[#F5E9E9] px-3 py-2 text-[12px] text-[#8A2E2E]">{msg}</p>}
    </section>
  );
}
