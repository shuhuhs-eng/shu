"use client";

import Link from "next/link";
import { useActionState } from "react";
import { setSendModeAction, type SendModeState } from "@/lib/admin/send-mode-actions";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { REASON_MAX, type SendMode } from "@/lib/scouts/send-mode";

/** 確認画面の入力部。理由（必須）と本人確認のパスワード。確認画面で見せた状態（方式・世代）を一緒に送り、違っていたらDBが拒否する。 */
export function SendModeForm({ to, expectedMode, expectedEpoch, disabled }: { to: SendMode; expectedMode: SendMode; expectedEpoch: number; disabled: boolean }) {
  const [state, action, pending] = useActionState<SendModeState, FormData>(setSendModeAction, {});
  const box = "mt-1 w-full rounded border border-line bg-white px-3 py-2 text-[13px]";
  if (state.success) return <p role="status" className="mt-5 rounded border border-green-300 bg-green-50 px-3 py-2 text-[13px] text-green-800">{state.success} <Link className="underline" href="/admin/scout-ledger">台帳の画面へ戻る</Link></p>;
  return (
    <form action={action} className="mt-5 space-y-3">
      <input type="hidden" name="to" value={to} /><input type="hidden" name="expectedMode" value={expectedMode} /><input type="hidden" name="expectedEpoch" value={expectedEpoch} />
      <label className="block text-[12.5px] font-semibold">変更の理由（必須・{REASON_MAX}文字まで）<textarea name="reason" required maxLength={REASON_MAX} rows={2} className={box} /></label>
      <label className="block text-[12.5px] font-semibold">本人確認: あなたのログインパスワード<input name="password" type="password" required autoComplete="current-password" className={box} /></label>
      <TurnstileWidget resetKey={state} />
      {state.error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{state.error}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || disabled} className="min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white disabled:opacity-50">{pending ? "変更しています…" : "この内容で変更する"}</button>
        <Link href="/admin/scout-ledger" className="text-[12.5px] underline">キャンセル</Link>
      </div>
    </form>
  );
}
