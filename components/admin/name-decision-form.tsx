"use client";

import { useActionState } from "react";
import { decideNameChangeAction, type AdminNameState } from "@/lib/admin/name-actions";
import { NOTE_MAX } from "@/lib/names/names";

/** 申請の承認／却下。承認したときだけ名称が変わる。却下は理由が必須（申請者の画面に表示される）。 */
export function NameDecisionForm({ id, stale }: { id: string; stale: boolean }) {
  const [state, action, pending] = useActionState<AdminNameState, FormData>(decideNameChangeAction, {});
  if (state.success) return <p role="status" className="mt-2 rounded border border-green-300 bg-green-50 px-3 py-2 text-[12.5px] text-green-800">{state.success}</p>;
  return (
    <form action={action} className="mt-2 space-y-2">
      <input type="hidden" name="id" value={id} />
      <label className="block text-[12px] font-semibold">メモ（却下のときは必須・{NOTE_MAX}文字まで）<textarea name="note" maxLength={NOTE_MAX} rows={2} className="mt-1 w-full rounded border border-line bg-white px-3 py-2 text-[13px]" /></label>
      {state.error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{state.error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" name="decision" value="approve" disabled={pending || stale} className="min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white disabled:opacity-50">{pending ? "処理しています…" : "承認して名称を変更する"}</button>
        <button type="submit" name="decision" value="reject" disabled={pending} className="min-h-[44px] rounded-full border border-line px-5 text-[13px] font-semibold disabled:opacity-50">却下する</button>
        {stale && <span className="text-[12px] text-[#8A2E2E]">申請後に現在の名称が変わっているため、承認できません（却下してください）。</span>}
      </div>
    </form>
  );
}
