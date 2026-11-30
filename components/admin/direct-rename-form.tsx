"use client";

import { useActionState } from "react";
import { directRenameAction, type AdminNameState } from "@/lib/admin/name-actions";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { NAME_MAX, REASON_MAX } from "@/lib/names/names";

/** 運営責任者による直接変更。理由とご本人のパスワードが必要。画面で見せた現在の名称と違えばDBが拒否する。 */
export function DirectRenameForm({ targetType, organizationId, storeId, currentName }: { targetType: "organization" | "store"; organizationId: string; storeId?: string; currentName: string }) {
  const [state, action, pending] = useActionState<AdminNameState, FormData>(directRenameAction, {});
  const box = "mt-1 w-full rounded border border-line bg-white px-3 py-2 text-[13px]";
  if (state.success) return <p role="status" className="mt-2 rounded border border-green-300 bg-green-50 px-3 py-2 text-[12.5px] text-green-800">{state.success}（画面を更新すると反映されます）</p>;
  return (
    <form action={action} className="mt-2 space-y-2 rounded-xl border border-line bg-surface p-3">
      <input type="hidden" name="targetType" value={targetType} /><input type="hidden" name="organizationId" value={organizationId} />
      {storeId && <input type="hidden" name="storeId" value={storeId} />}<input type="hidden" name="expectedName" value={currentName} />
      <p className="text-[12.5px]">{targetType === "organization" ? "会社名" : "店舗名"}: <b>{currentName}</b></p>
      <label className="block text-[12px] font-semibold">変更後の名称（{NAME_MAX}文字まで）<input name="newName" required maxLength={NAME_MAX} className={box} autoComplete="off" /></label>
      <label className="block text-[12px] font-semibold">変更の理由（必須・{REASON_MAX}文字まで）<textarea name="reason" required maxLength={REASON_MAX} rows={2} className={box} /></label>
      <label className="block text-[12px] font-semibold">本人確認: あなたのログインパスワード<input name="password" type="password" required autoComplete="current-password" className={box} /></label>
      <TurnstileWidget resetKey={state} />
      {state.error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{state.error}</p>}
      <button type="submit" disabled={pending} className="min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white disabled:opacity-50">{pending ? "変更しています…" : "直接変更する"}</button>
    </form>
  );
}
