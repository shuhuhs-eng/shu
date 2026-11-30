import Link from "next/link";
import { DIAGNOSIS_LABEL, diagnosisPath } from "@/lib/salon/store-diagnosis";

/** 診断が未完了の店舗に出す案内。診断前でもできること（検索・編集・途中保存・請求確認）は止めない。 */
export function DiagnosisRequiredNotice({ storeId, purpose }: { storeId: string; purpose: "scout" | "publish" | "both" }) {
  const what = purpose === "scout" ? "スカウトの送信" : purpose === "publish" ? "プロフィールの公開" : "プロフィールの公開とスカウトの送信";
  return (
    <div role="status" data-testid="diagnosis-required" className="mt-6 rounded-xl border border-line bg-surface2 px-4 py-3">
      <p className="text-[12.5px] font-semibold text-ink">{DIAGNOSIS_LABEL}が未完了です</p>
      <p className="mt-1 text-[12px] leading-relaxed text-charcoal">{what}には、{DIAGNOSIS_LABEL}の完了が必要です。プロフィールの編集・非公開での途中保存・美容師の検索・請求書の確認は、診断前でもできます。</p>
      <Link href={diagnosisPath(storeId)} className="mt-2 inline-flex min-h-[44px] items-center text-[13px] font-semibold text-ink underline">サロン診断へ進む ›</Link>
    </div>
  );
}
