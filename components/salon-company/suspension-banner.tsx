import Link from "next/link";
import { ORG_SUSPENDED_MESSAGE } from "@/lib/org/lifecycle";

/** 利用停止中の会社への案内（表示のみ。停止の強制はDB）。請求書の確認・お支払いへの導線は残す。 */
export function SuspensionBanner({ canViewBilling }: { canViewBilling: boolean }) {
  return (
    <div role="alert" data-testid="suspension-banner" className="mb-5 rounded-2xl border border-[#C24545]/50 bg-[#C24545]/10 px-4 py-3 text-[13px] leading-relaxed text-[#8A2E2E]">
      <p className="font-bold">この会社は利用停止中です</p>
      <p className="mt-1">{ORG_SUSPENDED_MESSAGE}</p>
      {canViewBilling && <p className="mt-2"><Link href="/salon/company/billing" className="underline">請求書の確認・お支払いへ</Link></p>}
    </div>
  );
}
