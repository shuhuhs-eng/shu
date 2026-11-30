"use client";

import { useActionState } from "react";
import { requestEmailChangeAction } from "@/lib/auth/email-change-actions";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import type { AuthActionState } from "@/lib/auth/types";

export function EmailChangeForm() {
  const [state, action, pending] = useActionState<AuthActionState, FormData>(requestEmailChangeAction, {});
  return (
    <form action={action} className="mt-4 space-y-3" data-testid="email-change-form">
      <label className="block text-[12.5px] text-ink">新しいメールアドレス
        <input name="newEmail" type="email" required autoComplete="email" maxLength={254} className="mt-1 block min-h-[44px] w-full rounded-lg border border-line bg-surface px-3 text-[14px]" />
      </label>
      <label className="block text-[12.5px] text-ink">現在のパスワード（本人確認）
        <input name="password" type="password" required autoComplete="current-password" maxLength={200} className="mt-1 block min-h-[44px] w-full rounded-lg border border-line bg-surface px-3 text-[14px]" />
      </label>
      <TurnstileWidget resetKey={state} />
      <button type="submit" disabled={pending} className="min-h-[44px] rounded-full bg-ink px-6 text-[13px] font-semibold text-white disabled:opacity-40">{pending ? "送信中…" : "確認メールを送る"}</button>
      {state.error && <p role="alert" className="text-[12.5px] text-[#8A2E2E]">{state.error}</p>}
      {state.success && <p role="status" className="text-[12.5px] text-[#2E8B7F]">{state.success}</p>}
    </form>
  );
}
