import Link from "next/link";
import { diagnosisPath, type DiagnosisState } from "@/lib/salon/store-diagnosis";

/** 店舗ごとの「診断完了／診断未完了」。未完了のときは診断画面へのボタンを出す。state が null（取得できない）のときは何も出さない。 */
export function DiagnosisBadge({ storeId, state }: { storeId: string; state: DiagnosisState | null | undefined }) {
  if (!state) return null;
  return state === "ready" ? (
    <span data-testid="diagnosis-ready" className="rounded-full bg-[#EAF3EC] px-2.5 py-0.5 text-[10.5px] font-bold text-[#2E8B7F]">診断完了</span>
  ) : (
    <span className="inline-flex items-center gap-2">
      <span data-testid="diagnosis-incomplete" className="rounded-full bg-[#F8EBD9] px-2.5 py-0.5 text-[10.5px] font-bold text-[#8A5A1F]">診断未完了</span>
      <Link href={diagnosisPath(storeId)} className="inline-flex min-h-[44px] items-center text-[12px] font-semibold text-ink underline">診断をする ›</Link>
    </span>
  );
}
