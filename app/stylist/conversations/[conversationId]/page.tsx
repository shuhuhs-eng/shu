import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { loadConversation } from "@/lib/conversations/load";
import { CONV_STATUS_LABEL } from "@/lib/conversations/shared";
import { ConversationThread } from "@/components/conversations/conversation-thread";
import { ConversationActions } from "@/components/conversations/conversation-actions";

export default async function StylistConversationPage({ params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/stylist/conversations/${conversationId}`);
  if (!(await hasCompletedRole(supabase, user.id, "stylist"))) redirect("/onboarding");

  const res = await loadConversation(supabase, conversationId);
  if (!res.ok) { if (res.reason === "not_found") notFound(); return <main className="mx-auto max-w-[560px] px-5 py-12"><p role="alert" className="text-[13px] text-[#8A2E2E]">{res.message}</p></main>; }
  const { header, messages } = res.data;
  if (header.side !== "stylist") notFound();

  return (
    <main className="mx-auto max-w-[560px] px-5 pb-0 pt-8">
      <div className="flex items-center justify-between gap-3">
        <Link href="/stylist/conversations" className="text-[13px] font-semibold text-sub underline">← 一覧</Link>
        <ConversationActions conversationId={header.conversation_id} storeId={header.store_id} side="stylist" status={header.status} blocked={header.is_blocked_by_me} />
      </div>
      <h1 className="mt-3 font-serif text-xl font-bold text-ink">{header.store_name}</h1>
      {header.status !== "open" && <p className="mt-1 text-[12px] font-semibold text-sub">{CONV_STATUS_LABEL[header.status]}{header.status === "closed" && "（メッセージを送ると再開します）"}</p>}
      <nav aria-label="関連" className="mt-3 flex flex-wrap gap-2 text-[11.5px]">
        <Link href="/stylist/scouts" className="rounded-full border border-line bg-surface px-3 py-1.5 font-semibold text-charcoal">届いたスカウト</Link>
        <Link href="/stylist/applications" className="rounded-full border border-line bg-surface px-3 py-1.5 font-semibold text-charcoal">採用の進捗</Link>
        <Link href="/stylist/offers" className="rounded-full border border-line bg-surface px-3 py-1.5 font-semibold text-charcoal">給与条件</Link>
      </nav>
      <p className="mt-2 text-[10.5px] leading-relaxed text-sub">サロンには、あなたの公開用の表示名だけが表示されます。メッセージを送っても、非公開の個人情報が開示されることはありません。</p>
      <div className="mt-4">
        <ConversationThread conversationId={header.conversation_id} messages={messages} canSend={header.can_send} readOnly={false} initialRequestId={crypto.randomUUID()}
          closedNote={header.status === "stopped" ? "この会話は運営により停止されています。" : null} />
      </div>
    </main>
  );
}
