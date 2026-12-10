import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { StylistPublicView } from "@/components/profile/stylist-public-view";
import { StatusPanel } from "@/components/error-panel";
import { initialVisibility } from "@/lib/profile/get-initial-values";
import { ageOn, decadeOf, readOwnAgeDisplayMode, readOwnBirthDate, todayJst } from "@/lib/profile/birth-date";
import { readPublicExtendedStatus } from "@/lib/profile/public-extended";
import { readOwnCareerPhase } from "@/lib/student-diagnosis/career-phase";
import { CareerPhaseOwnView } from "@/components/student-diagnosis/career-phase-own-view";
import { getAvatarSignedUrl } from "@/lib/storage/avatar";
import type { SnsLink } from "@/types/database";

/**
 * サロン向けプレビュー。本人が保存した内容を、サロン側の一覧と同じ部品（StylistPublicView）で表示する。
 * 読むのは本人の行だけ（本人のRLSの範囲）。氏名・性別・年代・生年月日・希望年収帯は表示しない。
 * 画像・雇用形態・Instagram・大切にしたいこと・年齢は、DBが0070（草案・未適用）に対応しているときだけ
 * サロン側にも出るため、プレビューも同じ条件（生年月日列を読めるか）で出し分け、実際のサロン表示と揃える。
 * 公開／非公開の状態を明示し、非公開のときは「サロンには表示されない」ことを示す。
 */
export default async function StylistProfilePreviewPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/stylist/profile/preview");

  const [{ data: pub, error }, { data: profile }, extStatus, careerPhase] = await Promise.all([
    supabase.from("stylist_profiles").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("profiles").select("avatar_path").eq("id", user.id).maybeSingle(),
    readPublicExtendedStatus(supabase),
    readOwnCareerPhase(supabase, user.id), // 本人の「いまの立場」。サロン向けの表示とは別に出す（0071未適用なら出さない）
  ]);
  // 追加表示が「いまサロンに出ているか」は、DBの機能フラグで判定する（生年月日の列の有無では判定しない）。
  const extended = extStatus === "enabled";
  const [birth, ageMode] = extended
    ? await Promise.all([readOwnBirthDate(supabase, user.id), readOwnAgeDisplayMode(supabase, user.id)])
    : ([{ status: "unsupported" }, { status: "unsupported" }] as const);
  const birthDate = birth.status === "ok" ? birth.birthDate : null;
  const mode = ageMode.status === "ok" ? ageMode.mode : null;
  const age = ageOn(birthDate, todayJst());
  // サロン向けの年齢の表記（選んだ方法のとおり。未登録・未選択は出ない＝推測しない）。承認前のサロンには、年代表示なら年代だけが出る。
  const ageLabel = age == null || mode == null ? null : mode === "exact" ? `${age}歳` : `${decadeOf(age)}代`;
  const heldReason = extended && (birth.status === "ok" || ageMode.status === "ok")
    ? birthDate == null ? "生年月日が未登録です" : mode == null ? "年齢の表示方法が未選択です" : null
    : null;
  const avatarUrl = extended ? await getAvatarSignedUrl(supabase, profile?.avatar_path ?? null) : null;
  const instagramHandle = ((pub?.sns_links ?? []) as SnsLink[]).find((l) => l.platform === "instagram")?.handle || null;

  const back = (
    <Link href="/stylist/profile" className="text-[12px] font-semibold text-sub underline shrink-0">
      プロフィール編集へ戻る
    </Link>
  );

  // 生年月日の読み込み失敗は「未対応」ではない。従来表示に切り替えず、エラーとして伝える。
  if (error || extStatus === "error" || birth.status === "error" || ageMode.status === "error") {
    return (
      <StatusPanel
        title="プレビューを表示できませんでした"
        action={
          <Link href="/stylist/profile/preview" className="flex w-full items-center justify-center rounded-full bg-ink px-6 py-4 text-[15px] font-semibold text-surface">
            もう一度試す
          </Link>
        }
      >
        <p>プロフィールを読み込めませんでした。通信状況を確認して、もう一度お試しください。</p>
      </StatusPanel>
    );
  }

  const visibility = pub ? initialVisibility(pub) : null;

  return (
    <main className="mx-auto max-w-[560px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5">
        <span className="eyebrow">Beauty Reach</span>
        <hr className="h-px flex-1 border-0 bg-line" />
        {back}
      </div>
      <h1 className="font-serif text-2xl font-bold text-ink">サロン向けプレビュー</h1>
      <p className="mt-3 text-[13.5px] leading-relaxed text-charcoal">保存済みの内容が、サロンにはこのように表示されます。</p>

      {!pub ? (
        <p className="mt-6 rounded-xl border border-line bg-surface2 px-4 py-3 text-[13px] text-charcoal">プロフィールがまだ保存されていません。プロフィールを保存すると、ここに表示されます。</p>
      ) : (
        <>
          <p
            role="status"
            className={`mt-5 rounded-xl border px-4 py-3 text-[13px] leading-relaxed ${visibility === "PUBLIC" ? "border-[#2E8B7F]/40 bg-[#2E8B7F]/[0.08] text-[#1F6B61]" : "border-line bg-surface2 text-charcoal"}`}
          >
            <span className="font-bold">{visibility === "PUBLIC" ? "【公開中】" : "【非公開】"}</span>
            {visibility === "PUBLIC" ? "サロンの一覧に表示され、スカウトを受け取れます。" : "サロンの一覧・検索には表示されません。下は、公開した場合の表示です。"}
          </p>

          {heldReason && (
            <p role="alert" className="mt-3 rounded-xl border border-[#C24545]/40 bg-[#C24545]/[0.06] px-4 py-3 text-[13px] leading-relaxed text-[#8A2E2E]">
              <span className="font-bold">【サロンには表示されていません】</span>
              {heldReason}。<Link href="/stylist/profile" className="underline">プロフィール編集</Link>で登録すると、サロン向けの一覧に表示されます。
            </p>
          )}

          <div className="mt-5 rounded-2xl border border-line bg-surface p-5">
            <StylistPublicView
              data={{
                publicName: pub.public_name,
                prefecture: pub.prefecture,
                currentPosition: pub.current_position,
                experienceYears: pub.experience_years,
                shampooStyle: pub.shampoo_style,
                desiredWorkLocation: pub.desired_work_location,
                jobChangeIntent: pub.job_change_intent,
                specialties: pub.specialties,
                bio: pub.bio,
                extended,
                avatarUrl,
                employmentType: pub.employment_type,
                instagramHandle,
                valuePriorities: pub.value_priorities,
                ageLabel,
              }}
            />
          </div>

          <p className="mt-4 text-[12px] leading-relaxed text-sub">
            氏名・性別・年代・生年月日・希望年収帯は、サロンには表示されません（保存済みの内容は削除されません）。
            {extended
              ? "年齢は、選んだ方法（実年齢または年代）でだけ表示されます。年代で表示している場合、実年齢の開示を依頼したサロンに承認すると、そのサロンにだけ実年齢が表示されます（承認の確認は「年齢の開示依頼」から）。"
              : "プロフィール画像・雇用形態・Instagram・大切にしたいこと・年齢は、現在サロンには表示されていません（サービスの更新前、または一時停止中）。表示が始まると、このプレビューにも同じ内容が出ます。"}
          </p>
        </>
      )}

      {careerPhase.status !== "unsupported" && <CareerPhaseOwnView load={careerPhase} />}

      <Link href="/stylist/profile" className="mt-6 flex min-h-[48px] w-full items-center justify-center rounded-full border border-line bg-surface px-6 py-3.5 text-[14px] font-semibold text-ink">
        プロフィールを編集する
      </Link>
    </main>
  );
}
