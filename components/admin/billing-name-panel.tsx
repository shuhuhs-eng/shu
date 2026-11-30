import { outcomeLabel, renameEffect, stateLabel } from "@/lib/names/billing";
import type { BillingNameStatus } from "@/lib/names/billing";

/** 会社名と請求先の正式名称の突き合わせ（運営用の表示のみ。変更はしない）。 */
export function BillingNamePanel({ status, compact = false }: { status: BillingNameStatus; compact?: boolean }) {
  const warn = status.state !== "match";
  return (
    <div className={`rounded-xl border p-3 text-[12px] ${warn ? "border-[#B8860B]/50 bg-[#B8860B]/10" : "border-line bg-surface"}`} data-testid="billing-name-panel">
      <p className="font-semibold text-ink">請求書の宛名（請求先の正式名称）：{stateLabel[status.state]}</p>
      <p className="mt-1">会社名：{status.company_name}／請求先名：{status.billing_legal_name ?? "（未登録）"}</p>
      {!compact && <p className="mt-1 text-sub">請求書の宛名は法人の請求先名です（店舗名は取引明細のみ）。{renameEffect(status)}</p>}
      {compact && <p className="mt-1 text-sub">{renameEffect(status)}</p>}
      {status.last_sync && <p className="mt-1 text-sub">直近の会社名変更：{outcomeLabel[status.last_sync.outcome]}</p>}
    </div>
  );
}
