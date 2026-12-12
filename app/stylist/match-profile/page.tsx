import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { MatchProfileWizard } from "@/components/match-profile/match-profile-wizard";

export default async function StylistMatchProfilePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/stylist/match-profile");
  if (!(await hasCompletedRole(supabase, user.id, "stylist"))) redirect("/onboarding");
  const { data: profile } = await supabase.from("stylist_match_profiles").select("*").eq("stylist_user_id", user.id).maybeSingle();
  return <main className="mx-auto max-w-[560px] px-5 py-12">
    <div className="mb-7 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach</span><hr className="h-px flex-1 border-0 bg-line" /></div>
    <p className="eyebrow mb-2">オーダーメイドマッチ</p>
    <h1 className="font-serif text-2xl font-bold text-ink">転職で変えたいことと<br />あなたのキャリア</h1>
    <p className="mt-3 text-[13px] leading-relaxed text-charcoal">転職で変えたいことと、現在のキャリアに近いものを選んでください。</p>
    <div className="mt-8"><MatchProfileWizard initialProfile={profile ?? null} /></div>
    <Link href="/stylist/mypage" className="mt-6 block text-center text-[13px] text-sub underline">マイページに戻る</Link>
  </main>;
}
