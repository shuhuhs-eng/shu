import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { loadStoreConversations } from "@/lib/conversations/load";
import { isUuid, salonConversationPath } from "@/lib/conversations/shared";
import { StorePageShell } from "@/components/store-activity/store-page-shell";
import { ConversationList } from "@/components/conversations/conversation-list";

type Props = { params: Promise<{ storeId: string }> };

/** 店舗単位のメッセージ一覧。アクセス権は layout と同じく salon_stores のRLSで確認する。 */
export default async function StoreConversationsPage({ params }: Props) {
  const { storeId } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/salon/stores/${storeId}/conversations`);
  if (!(await hasCompletedRole(supabase, user.id, "salon"))) redirect("/onboarding/salon");
  if (!isUuid(storeId)) redirect("/salon/company");
  const { data: store, error } = await supabase.from("salon_stores").select("id,store_name").eq("id", storeId).maybeSingle();
  if (error || !store) redirect("/salon/company");
  const list = await loadStoreConversations(supabase, storeId);
  return (
    <StorePageShell storeId={storeId} storeName={store.store_name} eyebrow="メッセージ" description="この店舗の美容師との過去のメッセージです（閲覧のみ）。今後の連絡は運営が間に入って行います。">
      {!list.ok ? <p role="alert" className="mt-8 rounded-2xl border border-line bg-surface p-6 text-center text-[13px] text-[#8A2E2E]">{list.message}</p>
        : <ConversationList rows={list.data} titleOf={(r) => r.stylist_public_name ?? "美容師"} hrefOf={(r) => salonConversationPath(storeId, r.conversation_id)} />}
    </StorePageShell>
  );
}
