"use client";

import { useActionState, useEffect, useState } from "react";
import { requestNameChangeAction, withdrawNameChangeAction } from "@/lib/names/actions";
import type { NameState } from "@/lib/names/actions";
import { NAME_MAX, REASON_MAX } from "@/lib/names/names";

export type NameTarget = { value: string; label: string; currentName: string };

/** 名称変更の申請。サロン側では名称を直接変更できない。申請しても、運営が承認するまで名称は変わらない。 */
export function NameChangeForm({ targets }: { targets: NameTarget[] }) {
  const [state, action, pending] = useActionState<NameState, FormData>(requestNameChangeAction, {});
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [target, setTarget] = useState(targets[0]?.value ?? "");
  useEffect(() => { if (state.success) setRequestId(crypto.randomUUID()); }, [state]);   // 次の申請は新しい申請ID（同じIDの再送は二重登録されない）
  const cur = targets.find((t) => t.value === target);
  const box = "mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-[14px] text-ink";
  return (
    <form action={action} className="mt-4 space-y-3 rounded-2xl border border-line bg-surface p-4">
      <input type="hidden" name="requestId" value={requestId} />
      <label className="block text-[12.5px] font-semibold">変更する対象
        <select name="target" value={target} onChange={(e) => setTarget(e.target.value)} className={box}>{targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
      </label>
      <p className="text-[12.5px] text-sub">現在の名称: <b className="text-ink">{cur?.currentName ?? "—"}</b></p>
      <label className="block text-[12.5px] font-semibold">変更後の名称（{NAME_MAX}文字まで）<input name="newName" required maxLength={NAME_MAX} className={box} autoComplete="off" /></label>
      <label className="block text-[12.5px] font-semibold">変更の理由（必須・{REASON_MAX}文字まで）<textarea name="reason" required maxLength={REASON_MAX} rows={2} className={box} /></label>
      {state.error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{state.error}</p>}
      {state.success && <p role="status" className="rounded border border-green-300 bg-green-50 px-3 py-2 text-[12.5px] text-green-800">{state.success}</p>}
      <button type="submit" disabled={pending || targets.length === 0} className="min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white disabled:opacity-50">{pending ? "送信しています…" : "名称変更を申請する"}</button>
    </form>
  );
}

export function WithdrawButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<NameState, FormData>(withdrawNameChangeAction, {});
  return (
    <form action={action} className="mt-2 flex items-center gap-3"><input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="min-h-[44px] rounded-full border border-line px-4 text-[12.5px] font-semibold disabled:opacity-50">{pending ? "処理しています…" : "申請を取り下げる"}</button>
      {state.error && <span role="alert" className="text-[12px] text-[#8A2E2E]">{state.error}</span>}
    </form>
  );
}
