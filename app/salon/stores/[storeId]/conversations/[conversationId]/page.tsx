import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { loadConversation } from "@/lib/conversations/load";
import { CONV_STATUS_LABEL } from "@/lib/conversations/shared";
import { ConversationThread } from "@/components/conversations/conversation-thread";
import { ConversationActions } from "@/components/conversations/conversation-actions";

type Props = { params: Promise<{ storeId: string; conversationId: string }> };

export default async function StoreConversationPage({ params }: Props) {
  const { storeId, conversationId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/salon/stores/${storeId}/conversations/${conversationId}`);
  if (!(await hasCompletedRole(supabase, user.id, "salon"))) redirect("/onboarding/salon");

  const res = await loadConversation(supabase, conversationId);
  if (!res.ok) { if (res.reason === "not_found") notFound(); return <main className="mx-auto max-w-[560px] px-5 py-12"><p role="alert" className="text-[13px] text-[#8A2E2E]">{res.message}</p></main>; }
  const { header, messages } = res.data;
  if (header.side === "stylist" || header.store_id !== storeId) notFound(); // URLの店舗と会話の店舗が違えば開かない

  const base = `/salon/stores/${storeId}`;
  return (
    <main className="mx-auto max-w-[640px] px-5 pb-0 pt-8">
      <div className="flex items-center justify-between gap-3">
        <Link href={`${base}/conversations`} className="text-[13px] font-semibold text-sub underline">← 一覧</Link>
        <ConversationActions conversationId={header.conversation_id} storeId={storeId} side="salon" status={header.status} blocked={null} />
      </div>
      <p className="eyebrow mt-3">{header.store_name}</p>
      <h1 className="font-serif text-xl font-bold text-ink">{header.stylist_public_name}</h1>
      {header.status !== "open" && <p className="mt-1 text-[12px] font-semibold text-sub">{CONV_STATUS_LABEL[header.status]}</p>}
      <nav aria-label="関連" className="mt-3 flex flex-wrap gap-2 text-[11.5px]">
        <Link href={`${base}/interests`} className="rounded-full border border-line bg-surface px-3 py-1.5 font-semibold text-charcoal">見学・体験の希望</Link>
        <Link href={`${base}/candidates`} className="rounded-full border border-line bg-surface px-3 py-1.5 font-semibold text-charcoal">採用進捗</Link>
        <Link href={`${base}/offers`} className="rounded-full border border-line bg-surface px-3 py-1.5 font-semibold text-charcoal">給与オファー</Link>
      </nav>
      <p className="mt-2 text-[10.5px] leading-relaxed text-sub">表示されるのは、美容師が公開している表示名のみです。メッセージのやり取りは、非公開情報の開示にはなりません（氏名・年齢などは、従来どおりの開示条件に従います）。</p>
      <div className="mt-4">
        <ConversationThread conversationId={header.conversation_id} messages={messages} canSend={header.can_send} readOnly={header.read_only} initialRequestId={crypto.randomUUID()}
          closedNote={header.status === "stopped" ? "この会話は運営により停止されています。" : header.read_only ? null : "現在、この会話には送信できません。"} />
      </div>
    </main>
  );
}
