import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { readEmailState, EMAIL_CHANGE_NEXT } from "@/lib/auth/email-change";
import { EmailChangeForm } from "@/components/stylist/email-change-form";

/** 美容師: ログイン用メールアドレスの変更。パスワードで本人確認 → 新しいアドレスの認証が済むまで、現在のアドレスのまま。 */
export default async function StylistEmailPage({ searchParams }: { searchParams: Promise<{ changed?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(EMAIL_CHANGE_NEXT)}`);
  if (!(await hasCompletedRole(supabase as never, user.id, "stylist"))) redirect("/mypage");
  const { changed } = await searchParams;
  const st = readEmailState(user);
  return (
    <main className="mx-auto max-w-[560px] px-5 py-10">
      <Link href="/stylist/mypage" className="text-[13px] font-semibold text-sub underline">← マイページ</Link>
      <h1 className="mt-4 font-serif text-2xl font-bold text-ink">メールアドレスの変更</h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-charcoal">ログインに使うメールアドレスを変更します。新しいアドレスの確認が完了するまで、今のアドレスでログインできます。プロフィール・診断結果・スカウト・採用の履歴はそのまま引き継がれます。</p>
      <dl className="mt-4 rounded-2xl border border-line bg-surface p-4 text-[13px]">
        <dt className="text-sub">現在のメールアドレス</dt><dd data-testid="current-email" className="font-semibold text-ink">{st.current ?? "—"}</dd>
        {st.pending && (<><dt className="mt-3 text-sub">確認待ちの新しいメールアドレス</dt><dd data-testid="pending-email" className="font-semibold text-ink">{st.pending}</dd>
          <dd className="mt-1 text-[12px] text-charcoal">届いた確認メールのリンクを開くと切り替わります（現在のアドレスにも確認メールが届く場合は、両方のリンクが必要です）。それまでは現在のアドレスのままです。やり直す場合は、下のフォームからもう一度依頼してください。</dd></>)}
      </dl>
      {!st.pending && changed === "1" && <p role="status" className="mt-3 text-[12.5px] text-[#2E8B7F]">メールアドレスの変更が完了しました。次回から新しいメールアドレスでログインできます。</p>}
      <EmailChangeForm />
      <p className="mt-6 text-[11.5px] leading-relaxed text-sub">心当たりのない変更の確認メールが届いたときは、リンクを開かず、パスワードを変更してください。</p>
    </main>
  );
}
