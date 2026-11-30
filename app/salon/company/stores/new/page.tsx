import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { multiStoreRegistrationEnabled } from "@/lib/billing/hire-flags";
import { getRegisterableOrganization } from "@/lib/stores/actions";
import { StoreRegisterForm } from "@/components/salon-company/store-register-form";

export const metadata = { title: "店舗の追加" };

export default async function NewStoresPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/salon/company/stores/new");
  if (!(await hasCompletedRole(supabase, user.id, "salon"))) redirect("/onboarding/salon");
  const back = <Link href="/salon/company" className="text-[12.5px] text-sub underline">← 会社ダッシュボードへ</Link>;
  if (!multiStoreRegistrationEnabled()) return <main className="mx-auto max-w-[560px] px-5 py-12">{back}<p className="mt-4 text-[13px] text-sub">この機能はまだ有効になっていません。</p></main>;
  const org = await getRegisterableOrganization();
  if (!org) return <main className="mx-auto max-w-[560px] px-5 py-12">{back}<p className="mt-4 text-[13px] text-charcoal">店舗の登録ができるのは、会社のオーナーと管理者だけです。</p></main>;
  return (
    <main className="mx-auto max-w-[760px] px-5 py-12">
      {back}
      <p className="eyebrow mb-2 mt-5">会社・店舗管理</p>
      <h1 className="font-serif text-2xl font-bold text-ink">店舗の追加</h1>
      <p className="mt-3 text-[13px] leading-relaxed text-charcoal">{org.name} に店舗を追加します。店舗数の上限・追加料金はありません。</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-[12.5px] leading-relaxed text-sub">
        <li>追加した店舗は、プロフィールが完成するまで<strong>非公開</strong>です（美容師には表示されません）。</li>
        <li>プロフィール・写真・地域・文化診断は店舗ごとに設定します。</li>
        <li>スカウトの残数は会社全体で共有します。店舗を追加しても、初回スカウトは再付与されません。</li>
      </ul>
      <StoreRegisterForm orgId={org.id} />
    </main>
  );
}
