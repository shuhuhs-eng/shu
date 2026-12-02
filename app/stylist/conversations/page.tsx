import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { loadStylistConversations, loadStylistStartable } from "@/lib/conversations/load";
import { stylistConversationPath } from "@/lib/conversations/shared";
import { ConversationList } from "@/components/conversations/conversation-list";
import { StartConversationButton } from "@/components/conversations/start-conversation-button";

/**
 * 美容師のメッセージ一覧。自分の会話だけ（DBが本人以外を返さない）。
 * ★会話は美容師の意思（前向きなスカウト返信・見学/体験の希望）から始まる。過去分は自動作成せず、下の「メッセージを始める」から開始する。
 */
export default async function StylistConversationsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/stylist/conversations");
  if (!(await hasCompletedRole(supabase, user.id, "stylist"))) redirect("/onboarding");

  const list = await loadStylistConversations(supabase);
  const startable = list.ok ? await loadStylistStartable(supabase, user.id, list.data.map((r) => r.store_id!).filter(Boolean)) : [];

  return (
    <main className="mx-auto max-w-[560px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach</span><hr className="h-px flex-1 border-0 bg-line" /></div>
      <Link href="/stylist/mypage" className="text-[13px] font-semibold text-sub underline">← マイページに戻る</Link>
      <p className="eyebrow mb-2 mt-5">メッセージ</p>
      <h1 className="font-serif text-2xl font-bold text-ink">サロンとのメッセージ</h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-charcoal">スカウトへの前向きな返信や、見学・体験入店の希望を送ったサロンと、何度でもやり取りできます。無料で、スカウト枠は消費しません。</p>

      {!list.ok ? (
        <p role="alert" className="mt-8 rounded-2xl border border-line bg-surface p-6 text-center text-[13px] text-[#8A2E2E]">{list.message}</p>
      ) : (
        <ConversationList rows={list.data} titleOf={(r) => r.store_name ?? "サロン"} hrefOf={(r) => stylistConversationPath(r.conversation_id)} />
      )}

      {startable.length > 0 && (
        <section className="mt-9" aria-labelledby="start-h">
          <h2 id="start-h" className="text-[14px] font-bold text-ink">メッセージを始める</h2>
          <p className="mt-1 text-[12px] leading-relaxed text-sub">過去に前向きな返信や希望を送ったサロンです。メッセージを始めても、個人情報の開示に同意したことにはなりません。</p>
          <ul className="mt-3 space-y-2.5">
            {startable.map((c) => (
              <li key={c.storeId} className="rounded-2xl border border-line bg-surface p-4">
                <p className="text-[14px] font-semibold text-ink">{c.label}</p>
                <p className="text-[11.5px] text-sub">{c.kindLabel}</p>
                <StartConversationButton origin={c.origin} sourceId={c.sourceId} label="メッセージを始める" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
