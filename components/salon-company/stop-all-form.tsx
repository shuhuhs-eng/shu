"use client";

import Link from "next/link";
import { useActionState } from "react";
import { stopAllListingsAction, type NameState } from "@/lib/names/actions";

/** 一括停止の確認フォーム。確認画面で見せた「掲載中の店舗数」を一緒に送り、違っていたらDBが拒否する。 */
export function StopAllForm({ organizationId, expectedCount }: { organizationId: string; expectedCount: number }) {
  const [state, action, pending] = useActionState<NameState, FormData>(stopAllListingsAction, {});
  if (state.success) return <p role="status" className="mt-5 rounded border border-green-300 bg-green-50 px-3 py-2 text-[13px] text-green-800">{state.success} <Link className="underline" href="/salon/company">店舗一覧へ戻る</Link></p>;
  return (
    <form action={action} className="mt-5 space-y-3">
      <input type="hidden" name="organizationId" value={organizationId} /><input type="hidden" name="expectedCount" value={expectedCount} />
      <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" name="ack" value="yes" required className="mt-1" /><span>掲載中の <b>{expectedCount}店舗</b>すべてが、美容師に表示されなくなることを確認しました。</span></label>
      {state.error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{state.error}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || expectedCount === 0} className="min-h-[44px] rounded-full bg-[#8A2E2E] px-5 text-[13px] font-semibold text-white disabled:opacity-50">{pending ? "停止しています…" : "すべての店舗の掲載を停止する"}</button>
        <Link href="/salon/company" className="text-[12.5px] underline">キャンセル</Link>
      </div>
    </form>
  );
}
