import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { loadSalonConversations } from "@/lib/conversations/load";
import { salonConversationPath } from "@/lib/conversations/shared";
import { ConversationList } from "@/components/conversations/conversation-list";

/** サロンのメッセージ一覧（見られる全店舗分。会社オーナー・管理者は全店舗、店舗担当者は担当店舗のみ＝DBが範囲を決める）。 */
export default async function SalonConversationsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/salon/conversations");
  if (!(await hasCompletedRole(supabase, user.id, "salon"))) redirect("/onboarding/salon");
  const list = await loadSalonConversations(supabase);
  return (
    <main className="mx-auto max-w-[640px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach</span><hr className="h-px flex-1 border-0 bg-line" /></div>
      <Link href="/salon/mypage" className="text-[13px] font-semibold text-sub underline">← マイページに戻る</Link>
      <p className="eyebrow mb-2 mt-5">メッセージ</p>
      <h1 className="font-serif text-2xl font-bold text-ink">美容師とのメッセージ</h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-charcoal">美容師からの前向きなスカウト返信・見学や体験入店の希望をきっかけに、やり取りできます。無料で、スカウト枠は消費しません。美容師の返信がないまま送れるのは、1会話あたり1日3件までです。</p>
      {!list.ok ? <p role="alert" className="mt-8 rounded-2xl border border-line bg-surface p-6 text-center text-[13px] text-[#8A2E2E]">{list.message}</p>
        : <ConversationList showStore rows={list.data} titleOf={(r) => r.stylist_public_name ?? "美容師"} hrefOf={(r) => salonConversationPath(r.store_id!, r.conversation_id)} />}
      <p className="mt-6 text-[11.5px] leading-relaxed text-sub">新しく始めるには、各店舗の「見学を希望してくれた美容師」「スカウト履歴」から、前向きな返信・希望のある美容師を選んでください。</p>
    </main>
  );
}
