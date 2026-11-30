"use client";

import Link from "next/link";
import { useActionState } from "react";
import { setCardRequiredAction, type CardRequiredState } from "@/lib/admin/card-required-actions";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { REASON_MAX } from "@/lib/billing/card-required";

/** 確認画面の入力部。ONのときは影響の確認チェックが必要。見せた現在値・未登録の数を一緒に送り、違っていたらDBが拒否する。 */
export function CardRequiredForm({ to, expectedRequired, expectedMissing, missing }: { to: "on" | "off"; expectedRequired: boolean; expectedMissing: number; missing: number }) {
  const [state, action, pending] = useActionState<CardRequiredState, FormData>(setCardRequiredAction, {});
  const box = "mt-1 w-full rounded border border-line bg-white px-3 py-2 text-[13px]";
  if (state.success) return <p role="status" className="mt-5 rounded border border-green-300 bg-green-50 px-3 py-2 text-[13px] text-green-800">{state.success} <Link className="underline" href="/admin/card-required">状態の画面へ戻る</Link></p>;
  return (
    <form action={action} className="mt-5 space-y-3">
      <input type="hidden" name="to" value={to} /><input type="hidden" name="expectedRequired" value={String(expectedRequired)} /><input type="hidden" name="expectedMissing" value={expectedMissing} />
      <label className="block text-[12.5px] font-semibold">変更の理由（必須・{REASON_MAX}文字まで）<textarea name="reason" required maxLength={REASON_MAX} rows={2} className={box} /></label>
      {to === "on" && <label className="flex items-start gap-2 text-[12.5px]"><input type="checkbox" name="ackImpact" value="yes" required className="mt-1" /><span>カード未登録の <b>{missing}社</b>の業務が止まることを確認しました。</span></label>}
      <label className="block text-[12.5px] font-semibold">本人確認: あなたのログインパスワード<input name="password" type="password" required autoComplete="current-password" className={box} /></label>
      <TurnstileWidget resetKey={state} />
      {state.error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{state.error}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white disabled:opacity-50">{pending ? "変更しています…" : to === "on" ? "カード必須化をONにする" : "カード必須化をOFFにする"}</button>
        <Link href="/admin/card-required" className="text-[12.5px] underline">キャンセル</Link>
      </div>
    </form>
  );
}
