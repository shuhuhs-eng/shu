"use client";

import { useActionState } from "react";
import { setStoreListingAction, type NameState } from "@/lib/names/actions";

/** 店舗ごとの「掲載する／掲載を停止する」。他の店舗には影響しない。停止してもプロフィール・履歴は削除されない。権限・プロフィール完成・カード登録の判定はDB。 */
export function StoreListingButton({ storeId, storeName, listed }: { storeId: string; storeName: string; listed: boolean }) {
  const [state, action, pending] = useActionState<NameState, FormData>(setStoreListingAction, {});
  const to = listed ? "unlist" : "list";
  return (
    <form action={action} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <input type="hidden" name="storeId" value={storeId} />
      <input type="hidden" name="to" value={to} />
      <button type="submit" disabled={pending} aria-label={`${storeName}の掲載を${listed ? "停止する" : "再開する"}`}
        className={`min-h-[44px] rounded-full border px-4 text-[12.5px] font-semibold disabled:opacity-50 ${listed ? "border-line bg-surface text-ink" : "border-ink bg-ink text-white"}`}>
        {pending ? "処理しています…" : listed ? "掲載を停止する" : "掲載する"}
      </button>
      {state.error && <span role="alert" className="text-[12px] text-[#8A2E2E]">{state.error}</span>}
      {state.success && <span role="status" className="text-[12px] text-sub">{state.success}</span>}
    </form>
  );
}
