import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { storeListingControlEnabled } from "@/lib/billing/hire-flags";
import { getRegisterableOrganization } from "@/lib/stores/actions";
import { StopAllForm } from "@/components/salon-company/stop-all-form";
import { logError } from "@/lib/security/log";

/** すべての店舗の掲載を停止（確認画面）。法人オーナー／管理者のみ。ここでは何も変更しない（変更はフォーム送信でだけ。権限・件数の一致はDBが再確認する）。 */
export default async function StopAllListingsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/salon/company/stores/stop-all");
  if (!(await hasCompletedRole(supabase, user.id, "salon"))) redirect("/onboarding/salon");
  const wrap = (c: React.ReactNode) => <main className="mx-auto max-w-[560px] px-5 py-12"><h1 className="font-serif text-2xl font-bold text-ink">すべての店舗の掲載を停止する</h1>{c}</main>;
  if (!storeListingControlEnabled()) return wrap(<p className="mt-4 text-[13px] text-sub">この機能はまだ有効になっていません。</p>);
  const org = await getRegisterableOrganization();
  if (!org) return wrap(<p className="mt-4 text-[13px] text-charcoal">この操作は、会社のオーナー・管理者のみ行えます。</p>);
  const { data: stores, error } = await supabase.from("salon_stores").select("id, store_name").eq("organization_id", org.id).order("store_name");
  const ids = (stores ?? []).map((s) => s.id);
  const { data: sps, error: e2 } = ids.length ? await supabase.from("salon_store_profiles").select("store_id, visibility").in("store_id", ids) : { data: [], error: null };
  if (error || e2) { logError("stopAllPage.load", error ?? e2); return wrap(<p className="mt-4 text-[13px] text-charcoal">店舗の状態を取得できませんでした。画面を更新してもう一度お試しください。</p>); }
  const listedIds = new Set((sps ?? []).filter((p) => p.visibility === "PUBLIC").map((p) => p.store_id));
  const listed = (stores ?? []).filter((s) => listedIds.has(s.id));
  return wrap(
    <>
      <p className="mt-3 text-[13px] leading-relaxed text-charcoal">この画面では、まだ何も変更されていません。内容を確認してから実行してください。</p>
      <dl className="mt-5 grid grid-cols-[8rem_1fr] gap-y-2 text-[13px]"><dt className="text-sub">会社</dt><dd><b>{org.name}</b></dd><dt className="text-sub">掲載中の店舗</dt><dd><b>{listed.length}</b> / {(stores ?? []).length} 店舗</dd></dl>
      <h2 className="mt-6 text-[14px] font-semibold">実行すると起きること</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[12.5px] leading-relaxed text-charcoal">
        <li>掲載中の {listed.length} 店舗が、美容師の検索・一覧に表示されなくなります。</li>
        <li>店舗のプロフィール・履歴・スカウトの残高・契約・請求は削除も変更もされません。</li>
        <li>店舗ごとに、いつでも「掲載する」で再開できます（プロフィールが完成している店舗）。</li>
      </ul>
      {listed.length > 0 && <details className="mt-3 text-[12.5px]"><summary className="cursor-pointer">停止される店舗（{listed.length}店舗）</summary><ul className="mt-1 list-disc pl-5">{listed.map((s) => <li key={s.id}>{s.store_name}</li>)}</ul></details>}
      {listed.length === 0 ? <p className="mt-5 text-[13px] text-sub">現在、掲載中の店舗はありません。 <Link href="/salon/company" className="underline">店舗一覧へ戻る</Link></p> : <StopAllForm organizationId={org.id} expectedCount={listed.length} />}
    </>,
  );
}
