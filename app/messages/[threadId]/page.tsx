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
import { calculateStoreStylistMatch } from "@/lib/matching/actions";
import { SCOUT_RESPONSE_LABELS } from "@/lib/scouts/options";
import { MATCH_AXIS_LABELS } from "@/lib/matching/types";
import { signPublicStylistAvatars } from "@/lib/scouts/public-stylists";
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
  const profile = profileRes.ok ? profileRes.data : null;
  const stylistProfile = inboxProfileToViewData(profile);
  const match = profile && typeof profile.storeId === "string" && typeof profile.stylistId === "string"
    ? await calculateStoreStylistMatch(profile.storeId, profile.stylistId) : null;
  if (stylistProfile && profile && typeof profile.stylistId === "string" && typeof profile.avatarPath === "string") {
    const urls = await signPublicStylistAvatars(supabase, [{ stylist_user_id: profile.stylistId, avatar_path: profile.avatarPath }]);
    stylistProfile.avatarUrl = urls.get(profile.stylistId) ?? null;
  }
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
          <div className="mt-3 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1"><StylistPublicView data={stylistProfile} /></div>
            {match?.available && <p className="shrink-0 rounded-full bg-[#EAF3EC] px-3 py-1.5 font-bold text-[#2E8B7F]">相性 {match.overall_score}%</p>}
          </div>
          {match?.available ? (
            <details className="mt-4 border-t border-line pt-3">
              <summary className="cursor-pointer text-[13px] font-semibold underline">8つの軸で見る</summary>
              <ul className="mt-3 space-y-2">
                {(Object.keys(MATCH_AXIS_LABELS) as (keyof typeof MATCH_AXIS_LABELS)[]).map((axis) => (
                  <li key={axis} className="flex items-center justify-between gap-3 text-[12px]">
                    <span>{MATCH_AXIS_LABELS[axis]}</span><span>{match.axis_scores[axis]}%</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : <p className="mt-3 text-[12px] text-sub">この店舗との相性は算出されていません。</p>}
          {profile && typeof profile.scoutCount === "number" && profile.scoutCount > 0 && (
            <div className="mt-4 rounded-lg border border-line bg-surface2 p-3 text-[12px]">
              <p>この店舗からのスカウトは{profile.scoutCount}件です。
                {typeof profile.lastScoutAt === "string" && <> 最終送信 {new Date(profile.lastScoutAt).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" })}</>}
              </p>
              {typeof profile.lastResponse === "string" && <p>直近の回答状況：{SCOUT_RESPONSE_LABELS[profile.lastResponse] ?? "不明"}</p>}
            </div>
          )}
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
