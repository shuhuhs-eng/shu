import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { listOfferMessages } from "@/lib/offer-messages/actions";
import { OFFER_MESSAGE_STATUS_LABELS } from "@/lib/offer-messages/shared";
import { OfferMessageReviewForm } from "@/components/admin/offer-message-review-form";

type SP = Promise<Record<string, string | string[] | undefined>>;
const fmt = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * 運営: 給与オファーの補足メッセージの確認（0135）。金額・条件・成果条件はサロンから美容師へそのまま届き、ここで確認するのは「補足メッセージ（自由記入）」だけ。
 * 承認した文面だけが美容師に表示される。連絡先の記載などは直す・差し戻す。確認は監査に記録される。
 */
export default async function OfferMessagesPage({ searchParams }: { searchParams: SP }) {
  await requireAdminOperator("/admin/offer-messages");
  const sp = await searchParams;
  const st = sp.status === "approved" || sp.status === "rejected" ? sp.status : "pending";
  const res = await listOfferMessages(st);
  return (
    <main className="mx-auto max-w-[900px] px-5 py-10">
      <div className="mb-6 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach Admin</span><hr className="h-px flex-1 border-0 bg-line" /></div>
      <h1 className="font-serif text-2xl font-bold text-ink">オファーの補足メッセージ</h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-sub">サロンが給与オファーに添えた自由記入の文です。承認した文面だけが美容師に表示されます。金額・条件はこの確認の対象ではなく、すぐに美容師へ届きます。</p>
      <nav className="mt-4 flex flex-wrap gap-2 text-[12.5px]" aria-label="状態">
        {(["pending", "approved", "rejected"] as const).map((k) => <Link key={k} href={`/admin/offer-messages?status=${k}`} className={`inline-flex min-h-[44px] items-center rounded-full border px-4 font-semibold ${k === st ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink"}`}>{OFFER_MESSAGE_STATUS_LABELS[k]}</Link>)}
      </nav>
      {!res.ok ? <p role="alert" className="mt-8 rounded-2xl border border-line bg-surface p-6 text-center text-[13px] text-[#8A2E2E]">取得できませんでした。時間をおいて開き直してください（「0件」ではありません）。</p>
        : res.rows.length === 0 ? <p className="mt-8 rounded-2xl border border-line bg-surface p-8 text-center text-[13px] text-sub">該当する補足メッセージはありません。</p>
        : (
          <ul className="mt-6 space-y-3">
            {res.rows.map((r) => (
              <li key={r.offer_id} className="rounded-2xl border border-line bg-surface p-4">
                <p className="text-[14px] font-semibold text-ink">{r.store_name ?? "店舗"} → {r.stylist_public_name ?? "美容師"}</p>
                <p className="mt-1 text-[11px] text-sub">{fmt(r.created_at)} ／ {OFFER_MESSAGE_STATUS_LABELS[r.status]}{r.reviewed_at ? `（${fmt(r.reviewed_at)}）` : ""}</p>
                {r.status === "pending" ? <>
                  <p className="mt-2 whitespace-pre-wrap rounded-lg bg-surface2 p-3 text-[13px] leading-relaxed text-charcoal">{r.pending_text}</p>
                  <OfferMessageReviewForm offerId={r.offer_id} initialText={r.pending_text ?? ""} />
                </> : <p className="mt-2 whitespace-pre-wrap rounded-lg bg-surface2 p-3 text-[13px] leading-relaxed text-charcoal">{r.status === "approved" ? r.shown_text : "（美容師には表示されていません）"}</p>}
              </li>
            ))}
          </ul>
        )}
    </main>
  );
}
