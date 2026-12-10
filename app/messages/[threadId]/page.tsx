import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { inboxGet, inboxGetVisitSlots, inboxGetVisitStylistProfile } from "@/lib/messages/rpc";
import { requestIdFrom } from "@/lib/messages/shared";
import { inboxReplyAction } from "@/lib/messages/actions";
import { MessageForm } from "@/components/messages/message-form";
import { ErrorBox } from "@/components/admin/directory-ui";
import { BackToMypage } from "@/components/messages/back-to-mypage";
import { ThreadMessages } from "@/components/messages/thread-view";
import { VisitSlotPicker } from "@/components/messages/visit-slot-picker";
import { StylistPublicView } from "@/components/profile/stylist-public-view";
import { inboxProfileToViewData } from "@/lib/scouts/public-view-data";

/** 運営からの連絡の詳細と返信。運営内部メモ・記録は、DBが返さないためここには出ない。権限がない・存在しない・内部のみの連絡は同じ「見つかりません」。 */
export default async function MessageThreadPage({ params }: { params: Promise<{ threadId: string }> }) {
  const { threadId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/messages/${threadId}`)}`);
  const res = await inboxGet(supabase, threadId);
  if (!res.ok) return <main className="mx-auto max-w-[720px] px-5 py-10"><div className="flex flex-wrap items-center gap-x-5"><BackToMypage /><Link href="/messages" className="inline-flex min-h-[44px] items-center text-[13px] font-semibold text-sub underline">← 連絡一覧</Link></div><ErrorBox reason={res.reason === "not_found" ? "not_found" : "error"} /></main>;
  const t = res.data;
  const rid = requestIdFrom(undefined);
  // 候補日時（0138）。available:falseのときは何も表示しない（0138未適用・旧スレッドでも壊れない）。
  // 見学・体験勤務の取次ぎ（0139）: サロン宛ての連絡なら、その案件の美容師の公開プロフィールを受信者本人の権限で取得する。
  // 該当しない連絡（美容師宛て・案件なし・非公開）はnullで、何も表示しない。連絡先・別案件の情報はDBが返さず、表示側でも項目を限定する。
  const [slotsRes, profileRes] = await Promise.all([
    inboxGetVisitSlots(supabase, threadId),
    inboxGetVisitStylistProfile(supabase, threadId),
  ]);
  const stylistProfile = profileRes.ok ? inboxProfileToViewData(profileRes.data) : null;
  return (
    <main className="mx-auto max-w-[720px] px-5 py-10">
      <div className="flex flex-wrap items-center gap-x-5">
        <BackToMypage />
        <Link href="/messages" className="inline-flex min-h-[44px] items-center text-[13px] font-semibold text-sub underline">← 連絡一覧</Link>
      </div>
      <h1 className="mt-2 font-serif text-xl font-bold text-ink">{t.subject}</h1>
      {(t.organization_name || t.store_name) && <p className="mt-1 text-[12px] text-sub">{[t.organization_name, t.store_name].filter(Boolean).join(" / ")}</p>}
      {stylistProfile && (
        <section aria-labelledby="visit-stylist-h" className="mt-4 rounded-2xl border border-line bg-surface p-4" data-testid="visit-stylist-profile">
          <h2 id="visit-stylist-h" className="text-[13px] font-bold text-ink">ご希望をいただいた美容師のプロフィール（公開情報）</h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-sub">美容師への連絡は運営が取り次ぎます。ご不明な点は、この連絡に返信してください。</p>
          <div className="mt-3"><StylistPublicView data={stylistProfile} /></div>
        </section>
      )}
      {slotsRes.ok && t.can_reply && <VisitSlotPicker threadId={t.id} data={slotsRes.data} />}
      <ThreadMessages items={t.messages.map((m) => ({ id: m.id, body: m.body, at: m.created_at, label: m.author_label, tone: m.from_admin ? "admin" : "them" }))} />
      {t.can_reply ? (
        <MessageForm action={inboxReplyAction} initialRequestId={rid} hidden={{ thread_id: t.id }} submitLabel="返信する" placeholder="返信を入力" note="二重に押しても、同じ内容は1件だけ送られます。" />
      ) : <p className="mt-6 rounded-lg bg-surface2 px-3 py-2 text-[12.5px] text-sub">この連絡は完了しています。</p>}
    </main>
  );
}
