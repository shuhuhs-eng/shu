import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { loadStylistConversations } from "@/lib/conversations/load";
import { stylistConversationPath } from "@/lib/conversations/shared";
import { ConversationList } from "@/components/conversations/conversation-list";

/**
 * 美容師のメッセージ一覧。自分の会話だけ（DBが本人以外を返さない）。
 * ★0135: 直接メッセージは停止（新規の開始・送信なし）。過去の履歴は閲覧専用で残す。サロンとの連絡は運営を介する。
 */
export default async function StylistConversationsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/stylist/conversations");
  if (!(await hasCompletedRole(supabase, user.id, "stylist"))) redirect("/onboarding");

  const list = await loadStylistConversations(supabase);

  return (
    <main className="mx-auto max-w-[560px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach</span><hr className="h-px flex-1 border-0 bg-line" /></div>
      <Link href="/stylist/mypage" className="text-[13px] font-semibold text-sub underline">← マイページに戻る</Link>
      <p className="eyebrow mb-2 mt-5">メッセージ</p>
      <h1 className="font-serif text-2xl font-bold text-ink">サロンとのメッセージ</h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-charcoal">サロンとの直接のメッセージは停止しました。見学・体験入店・面接のご連絡や日程調整は、運営が間に入って行います。以前のやり取りは、ここで閲覧のみできます。</p>

      {!list.ok ? (
        <p role="alert" className="mt-8 rounded-2xl border border-line bg-surface p-6 text-center text-[13px] text-[#8A2E2E]">{list.message}</p>
      ) : (
        <ConversationList rows={list.data} titleOf={(r) => r.store_name ?? "サロン"} hrefOf={(r) => stylistConversationPath(r.conversation_id)} />
      )}

    </main>
  );
}
