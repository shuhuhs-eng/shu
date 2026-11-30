import Link from "next/link";
import { ArrowRight, ListChecks, BarChart3, Heart, UserRound, Store, Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getAdminStatus } from "@/lib/admin/is-admin";
import { signOutAction } from "@/lib/auth/actions";
import { SubmitButton } from "@/components/auth/submit-button";
import { LegalLinks } from "@/components/legal/legal-links";
import { HeroCharacter } from "@/components/home/hero-character";
import { HomeNotificationLink } from "@/components/notifications/home-notification-link";
import { getUnreadNotificationCount } from "@/lib/notifications/get-notifications";
import { publicPageMetadata } from "@/lib/seo/metadata";

export const metadata = publicPageMetadata({
  title: "無料美容師タイプ診断・自己分析・転職ならBeauty Reach",
  description: "美容師の強みや適性を30問で診断。Beauty Reach（ビューティーリーチ）は、美容師タイプや市場価値の目安を知り、自分に合ったサロンとの出会いにつなげるマッチングサービスです。転職を考えていない方も自己分析に活用できます。",
  path: "/",
});

/**
 * 「/」は常にBeauty Reachの一般TOPページを表示する（ログイン状態に関係なく）。
 *
 * ★変更点: 以前はログイン済みユーザーを「/」から user_roles を見て
 * /stylist/mypage・/salon/mypage へ自動リダイレクトしていた。これだと
 * 各マイページの「HOME」リンクを押しても「/」→即マイページへ戻され、
 * 本当のTOPページへ戻れなかった。今回、この自動リダイレクトを廃止し、
 * 「/」は常にTOPを表示するようにした。ログイン済みの場合は、TOP上部に
 * 小さく「◯◯マイページへ」ボタン（登録済みroleの分だけ）とログアウトを
 * 添える（TOP自体のデザインは変更しない）。
 *
 * ログイン後のrole別リダイレクト（/stylist/login→/stylist/mypage、
 * /salon/login→/salon/mypage）は lib/auth/actions.ts 側の
 * determineRoleEntryPath のままで、今回変更していない。
 */
export default async function Home() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // ★「1 auth user = 1 role」方針: getUserRoles()（複数role時代のSet方式）
  // ではなく、単一roleを返すgetUserRole()を使う。DB側にもuser_roles.user_idの
  // unique制約を追加済み（0008_user_roles_single_role.sql）だが、アプリ側の
  // ロジックでも「同時に両方trueにはならない」ことを構造的に保証するため、
  // hasStylist/hasSalonをこの単一role値から導出する（以降のJSX・デザインは
  // 一切変更していない）。
  // ★表示の出し分け（ログイン状態ごと）。権限・役割を取得できなかったときは、別の役割と推測して枠を出さない。
  //   guest        … 未ログイン: 現在のトップ構成（美容師の診断枠＋サロン入口＋管理者入口）
  //   stylist      … 美容師: 「あなたのタイプ」＋マイページ導線のみ。サロンの枠・診断ボタン・初回案内は出さない（再診断はマイページから）
  //   salon        … サロン: 「サロンマイページへ」のみ。「あなたのタイプ」・美容師向け案内は出さない
  //   admin        … 管理者: 通常の美容師・サロン向け枠は出さず、ヘッダーの「運営TOPへ」
  //   check_failed … 運営権限／役割を確認できない: どの役割の枠も出さず、再読み込みを案内
  //   no_role      … 役割が未登録（オンボーディング前など）: どちらの枠も出さない（ヘッダーの「マイページ」から振り分け）
  // これは表示の整理のみ。アクセス制御は middleware・各ページ・DBのRPCが従来どおり行う。
  // ★運営者かどうかは is_platform_admin()（確認できなかったときは "error"）。運営者は美容師・サロンのマイページへ
  // 誘導せず、共通の「マイページ」（/mypage）から /admin へ進める。確認できないときは role の導線を出さず、再読み込みを案内する。
  const adminStatus = user ? await getAdminStatus(supabase) : "not_admin";
  const isAdmin = adminStatus === "admin";
  let view: "guest" | "stylist" | "salon" | "admin" | "check_failed" | "no_role" = "guest";
  if (user) {
    if (adminStatus === "error") view = "check_failed";
    else if (isAdmin) view = "admin";
    else {
      const { data: roleRow, error: roleError } = await supabase.from("user_roles").select("role").eq("user_id", user.id).maybeSingle();
      if (roleError) view = "check_failed";
      else if (roleRow?.role === "stylist") view = "stylist";
      else if (roleRow?.role === "salon") view = "salon";
      else view = "no_role";
    }
  }
  const adminCheckFailed = view === "check_failed";
  // 美容師・サロンのログイン中だけ、ヘッダーの通知ベルに出す未読件数（マイページと同じ数え方）。
  const unreadNotifications = user && (view === "stylist" || view === "salon") ? await getUnreadNotificationCount(supabase, user.id) : null;
  const showStylistCard = view === "guest" || view === "stylist";
  const showSalonEntry = view === "guest" || view === "salon";

  // ★確定デザイン仕様（Claude指示用.png）に忠実に実装した一般TOP。
  // ★レスポンシブ: lg（1024px）以上はブランド訴求(左)＋キャラクター領域(右)の
  // 2カラムHero、それ未満は縦1カラム（ロゴ→キャラクター領域→見出し→説明→
  // CTA→3メリット→美容師カード→サロンカードの順）。
  // ★PC版レイアウト修正（今回の対象）。左寄り・右側の巨大な空白BOX・
  // カード見切れ・ロゴ過大を解消する。機能・ログイン処理は上部のまま
  // 一切変更していない。
  //
  // Heroキャラクター: PC画面右側の空きスペースへ配置する想定パス。
  // このファイルがまだ public/images/ に存在しなくても、HeroCharacter
  // コンポーネントが読み込み失敗を検知して自動的に何も描画しないため、
  // ページ全体がエラーになることはない。画像を配置すれば自動的に表示される。
  // 左側コンテンツ（ロゴ・見出し・CTA・3メリット・下部カード）の幅・
  // margin・高さには一切影響しないよう、position: absolute で重ねて
  // 配置する（PCのみ。スマホ表示は次工程で調整するため今回は対象外）。
  const HERO_CHARACTER_SRC: string | null = "/images/beauty-reach-guide.png";

  return (
    <main
      className="relative px-5 pt-20 pb-8 sm:px-6 md:px-10 lg:px-10 lg:pt-16 lg:pb-4"
      style={{ background: "linear-gradient(180deg, #FCFBF9 0%, #F6F3EE 100%)" }}
    >
      {/* ★重要: 右上のログイン状態UI（ログアウト）は、TOP本体の
          通常フローから完全に分離する。position:absoluteで重ねて配置するため、
          これが表示されるかどうかで main・Hero の margin/padding/開始位置が
          一切変化しない。mainの pt-20 / lg:pt-16 は「ログアウト時に空の領域を
          確保する」ためのものではなく、現在のログイン中の見た目（バー＋余白の
          高さ分）を基準にした固定値であり、user の有無に関わらず常に同じ値。
          ★「美容師マイページへ」「サロンマイページへ」は、下部の美容師/サロン
          カード内に同じ導線が既にあり重複していたため、ここでは削除した
          （ログイン判定・role判定・hasStylist/hasSalonの算出方法・カード側の
          実装・ログアウト機能自体は変更していない）。 */}
      {user && (
        <div className="absolute right-5 top-4 z-10 flex flex-wrap items-center justify-end gap-2 text-[11px] sm:right-6 sm:top-5 md:right-10 lg:right-10 lg:top-5 lg:text-[12.5px]">
          {adminCheckFailed ? (
            <Link href="/" className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-sub lg:text-[12.5px]">
              権限を確認できませんでした（再読み込み）
            </Link>
          ) : isAdmin ? (
            // 管理者としてログイン中のみ表示（未ログイン・ログアウト後・一般の美容師/サロンには出さない）。ログアウトの左。
            <Link href="/admin" className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-ink lg:text-[12.5px]">
              運営TOPへ
            </Link>
          ) : view === "stylist" || view === "salon" ? (
            // 美容師・サロン: ログアウトの左は「マイページ」ではなく通知ベル（マイページへの導線は下部カード・本文内に残る）。
            <HomeNotificationLink role={view} unread={unreadNotifications} />
          ) : (
            // 役割が未登録（オンボーディング前など）: 従来どおり共通の「マイページ」から振り分ける。
            <Link href="/mypage" className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-ink lg:text-[12.5px]">
              マイページ
            </Link>
          )}
          <form action={signOutAction}>
            <SubmitButton pendingText="...">
              <span className="rounded-full px-3 py-1.5 text-[11px] font-semibold text-sub underline lg:text-[12.5px]">
                ログアウト
              </span>
            </SubmitButton>
          </form>
        </div>
      )}

      {/* Hero行。左側コンテンツ（ロゴ・見出し・CTA・3メリット）の幅・
          レイアウトは既存のまま一切変更しない（lg:max-w-[860px]、非flex、
          通常フロー内での開始位置も不変）。Hero行自体の高さも変更しない
          （min-heightは追加しない＝下部カードの開始位置は従来のまま）。
          ★キャラクターを完成イメージに近い大きさで見せるため、Hero行の
          「CSSボックスとしての高さ」を広げるのではなく、absolute配置の
          キャラクターがこの行の表示領域から視覚的にはみ出す方式にする。
          overflow-visible を明示し（デフォルトでもvisibleだが、意図を
          明確にするため）、上（ログインUI方向）にも下（カード方向）にも
          はみ出せるようにする。キャラクターの重なり順は
          components/home/hero-character.tsx 側のz-indexで、
          「右上ログインUI＞キャラクター」「下部カード＞キャラクター」
          となるよう調整している（カード行に relative z-10 を付与）。
          コンテンツ幅は1320px前後で中央配置する（margin-leftに寄せない）。 */}
      <div className="mx-auto w-full max-w-[1320px]">
        {/* ★PCの最小高さ（lg:min-h-[350px]）: キャラクターは Hero行の下端を基準に absolute 配置されるため、行の高さが
            内容で決まると、運営ログイン時（30問の案内・CTA・3メリットを非表示にするため行が低くなる）に
            キャラクターの頭が画面上端で切れていた。通常のHOME（未ログイン等）の行の高さ（約350px）を最小値として
            固定し、どの表示でも頭が上端から約5px下（通常HOMEと同じ位置）に収まるようにする。通常時の高さは変わらない。
            スマホ（lg未満）はキャラクターが通常フローなので対象外。 */}
        <div className="relative overflow-visible lg:min-h-[350px]">
          <div className="lg:max-w-[860px]">
            <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
              {/* ロゴ: 画像ではなくCSS/HTMLで組んだ横長ロゴ（BRマーク＋ワードマーク）。
                  黄色みの強い金色画像から、ブロンズ〜カッパー系の単色グラデーションへ
                  変更した。タグラインもこのブロック内に統合し、縦方向を大幅に圧縮する
                  （画像ロゴ比で高さを半分以下にした。項目1の余白圧縮に直結）。 */}
              <div className="flex items-center gap-3 lg:gap-4">
                <div
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl lg:h-[76px] lg:w-[76px]"
                  style={{ background: "linear-gradient(135deg, #A66A3F 0%, #7A4B2A 100%)" }}
                >
                  <span className="font-serif text-[20px] font-bold text-white lg:text-[27px]">BR</span>
                </div>
                <div className="text-left">
                  <p
                    className="font-serif font-bold leading-none tracking-wide text-[21px] lg:text-[30px]"
                    style={{ color: "#8B5E34" }}
                  >
                    BEAUTY REACH
                  </p>
                  <p className="eyebrow mt-1.5" style={{ color: "#9A6A3A" }}>
                    美容師の市場価値診断＆マッチング
                  </p>
                </div>
              </div>

              {/* Heroキャラクター(スマホ用)。今回はPCのみを対象とするため、
                  スマホ表示は次工程で調整する（意図的に非表示のまま）。 */}

              <h1 className="mt-5 font-serif font-bold leading-[1.3] text-ink text-[28px] sm:text-[32px] lg:mt-4 lg:text-[38px] lg:leading-[1.15]">
                あなたの才能が、
                <br />
                未来を変える。
              </h1>

              {/* 説明文はPC専用・スマホ専用に分離している。
                  ・PC(lg:): 現在の文言・改行を1文字も変更していない。
                  ・スマホ: 各行を <br/> ではなく明示的な block の <span>
                    にすることで、ブラウザの自動折り返しに依存せず、
                    393px幅でも必ずこの3行構成が維持されるようにした
                    （各spanの中身自体は353px程度の利用可能幅に対して
                    十分短いため、span内で再度折り返されることもない）。
                  ★正直な注記: スマホ3行目「相性の良いサロンが分かります。」
                  は、PCで表示している文言「あなたに合うサロンが分かります。」
                  とは異なる言い回しです。ご指示を文字どおり実装しています。 */}
              {view !== "salon" && view !== "admin" && (<>
              {/* メイン説明文: 意味のまとまり（句読点まで）ごとに折り返す。スマホはまとまりごとに1行、PCは広めの幅で、まとまりの途中では改行しない。文章は変更していない。 */}
              <div className="mt-3 space-y-2 text-[14px] leading-[1.8] text-charcoal lg:mt-1.5 lg:max-w-[78%] lg:space-y-1 lg:text-[13px] lg:leading-[1.55]" data-testid="hero-lead">
                <p>
                  <span className="block lg:inline-block">30問の美容師タイプ診断で、</span>
                  <span className="block lg:inline-block">自分の強みや市場価値の目安、</span>
                  <span className="block lg:inline-block">相性の良いサロンの特徴を発見。</span>
                </p>
                <p>
                  <span className="block lg:inline-block">転職を考えている方も、</span>
                  <span className="block lg:inline-block">今の職場で活躍したい方も、</span>
                  <span className="block lg:inline-block">自分らしい働き方を見つけるきっかけに。</span>
                </p>
              </div>
              </>)}

              {/* Heroキャラクター。
                  ・PC: components/home/hero-character.tsx 内の absolute 配置
                    （right-65/bottom--125/z-1、Hero行からの視覚的なはみ出し）
                    をそのまま使用。呼び出し位置をここへ移動しても、absolute
                    配置はDOM順序に依存しないため、PCの見た目は一切変わらない。
                  ・スマホ: 新規に通常フロー内表示を追加した。説明文とCTAの
                    間に、案内役として認識できるサイズ（180〜230px程度）で
                    中央配置する。PC用のabsolute値は流用していない。
                  画像が存在しない場合はHeroCharacterが自動的に何も描画しない。 */}
              {HERO_CHARACTER_SRC && <HeroCharacter src={HERO_CHARACTER_SRC} alt="" />}

              {/* ★最重要CTA。横幅を活かし、高さは抑える。 */}
              {/* 美容師でログイン中は出さない（再診断はマイページの「診断を受け直す」から）。未ログイン等は従来どおり。 */}
              {view !== "stylist" && view !== "salon" && view !== "admin" && (
                <Link
                  href="/stylist/diagnosis"
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-full px-6 text-center font-bold text-surface shadow-md py-4 text-[16px] lg:mt-2.5 lg:w-[78%] lg:h-[54px] lg:py-0 lg:text-[15px]"
                  style={{ backgroundColor: "#8B5E34" }}
                >
                  <Sparkles size={17} />
                  無料で美容師タイプ診断をする
                  <ArrowRight size={17} />
                </Link>
              )}

              {view !== "salon" && view !== "admin" && (
              <div className="mt-5 grid w-full grid-cols-3 gap-2 lg:mt-2.5 lg:w-[78%] lg:gap-3">
                <div className="flex flex-col items-center gap-1.5 text-center lg:gap-1">
                  <ListChecks size={19} style={{ color: "#8A6D3B" }} />
                  <p className="text-[10.5px] leading-tight text-sub lg:text-[11px] lg:leading-[1.35]">
                    30問で簡単診断
                    <br />
                    約5分で完了
                  </p>
                </div>
                <div className="flex flex-col items-center gap-1.5 text-center lg:gap-1">
                  <BarChart3 size={19} style={{ color: "#8A6D3B" }} />
                  <p className="text-[10.5px] leading-tight text-sub lg:text-[11px] lg:leading-[1.35]">
                    美容師としての強みや
                    <br />
                    市場価値の目安が
                    <br className="lg:hidden" />
                    わかる
                  </p>
                </div>
                <div className="flex flex-col items-center gap-1.5 text-center lg:gap-1">
                  <Heart size={19} style={{ color: "#8A6D3B" }} />
                  <p className="text-[10.5px] leading-tight text-sub lg:text-[11px] lg:leading-[1.35]">
                    相性の良いサロンと
                    <br />
                    マッチング
                  </p>
                </div>
              </div>
              )}
            </div>
          </div>
        </div>

        {/* カード行: Heroの下、ページ幅のほぼ100%を使って美容師/サロンを
            横並びに配置する。高さは揃え、文字・ボタンは縮小しすぎない。 */}
        {(showStylistCard || showSalonEntry) && (
        <div className="relative z-10 mt-10 space-y-4 sm:flex sm:items-stretch sm:gap-5 sm:space-y-0 lg:mt-4 lg:gap-6">
          {showStylistCard && (
          <section
            className="rounded-[24px] p-5 shadow-sm sm:flex sm:flex-none sm:basis-[calc(50%-0.625rem)] sm:flex-col lg:basis-[calc(50%-0.75rem)] lg:p-4"
            style={{ backgroundColor: "#F2EEFA" }}
          >
            <div className="flex items-center gap-3">
              <span
                className="flex h-10 w-10 items-center justify-center rounded-full lg:h-9 lg:w-9"
                style={{ backgroundColor: "#E1D6F4" }}
              >
                <UserRound size={19} style={{ color: "#6E4AA6" }} />
              </span>
              <div>
                <h2 className="font-serif text-[18px] font-bold text-ink lg:text-[16.5px]">あなたのタイプ</h2>
                <span
                  className="inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                  style={{ backgroundColor: "#E1D6F4", color: "#6E4AA6" }}
                >
                  8タイプ診断
                </span>
              </div>
            </div>
            <p className="mt-2.5 text-[13.5px] leading-relaxed text-charcoal lg:mt-2 lg:text-[12.5px] lg:leading-snug">
              美容師としての強みや働き方の傾向を知るための8タイプ診断。自分の特徴を理解し、これからのキャリアやサロン選びに役立てられます。
            </p>
            <div className="sm:mt-auto">
              {view === "stylist" ? (
                <Link
                  href="/stylist/mypage"
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full px-6 py-3.5 text-[14.5px] font-semibold text-surface lg:mt-2.5 lg:py-2.5 lg:text-[13.5px]"
                  style={{ backgroundColor: "#6E4AA6" }}
                >
                  マイページ
                  <ArrowRight size={15} />
                </Link>
              ) : (
                <>
                  <Link
                    href="/stylist/login"
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full px-6 py-3.5 text-[14.5px] font-semibold text-surface lg:mt-2.5 lg:py-2.5 lg:text-[13.5px]"
                    style={{ backgroundColor: "#6E4AA6" }}
                  >
                    ログイン
                    <ArrowRight size={15} />
                  </Link>
                  <p className="mt-2 text-center text-[12px] text-sub lg:mt-1 lg:text-[11px]">
                    初めての方は30問の診断から始めましょう
                  </p>
                </>
              )}
            </div>
          </section>
          )}

          {/* サロンの方の入口: 以前の大きな緑の枠を、コンパクトな入口に変更（PCは従来の約半分の幅、スマホは幅いっぱいで高さ・文字・余白を控えめに）。
              ログイン（既存サロン）と新規登録（初めてのサロン）は別の導線として分けて表示する。 */}
          {showSalonEntry && (
          <aside
            aria-label="サロンの方の入口"
            className={`rounded-2xl border border-line bg-surface p-3 sm:flex sm:flex-none sm:basis-[calc(25%-0.3125rem)] sm:flex-col sm:self-center lg:basis-[calc(25%-0.375rem)] lg:self-end ${view === "salon" ? "sm:ml-0" : "sm:ml-auto xl:ml-0 xl:basis-[calc(21%-0.375rem)]"}`}
          >
            {view === "salon" ? (
              <Link
                href="/salon/mypage"
                className="flex min-h-[44px] w-full items-center justify-center gap-1 rounded-full px-4 py-2 text-[13px] font-semibold text-surface lg:text-[12.5px]"
                style={{ backgroundColor: "#2E8B7F" }}
              >
                サロンマイページへ
                <ArrowRight size={14} />
              </Link>
            ) : (
              <>
                <Link
                  href="/salon/login"
                  className="flex min-h-[44px] w-full items-center justify-center gap-1 rounded-full border px-2 py-2 text-center text-[12.5px] font-semibold leading-tight lg:whitespace-nowrap lg:text-[11.5px] xl:text-[12px]"
                  style={{ borderColor: "#2E8B7F", backgroundColor: "#EAF3EC", color: "#2E8B7F" }}
                >
                  サロンの方のログインはこちら
                  <ArrowRight size={13} className="shrink-0" />
                </Link>
                <p className="mt-2 text-center text-[11px] leading-snug text-sub">
                  初めてのサロンの方は
                  <Link href="/signup/salon" className="inline-flex min-h-[32px] items-center px-0.5 underline">
                    新規登録（受付）
                  </Link>
                </p>
                <p className="mt-1 text-center text-[10.5px] text-sub">
                  <Link href="/admin/login" className="inline-flex min-h-[32px] items-center px-1 underline">
                    管理者の方はこちら
                  </Link>
                </p>
              </>
            )}
          </aside>
          )}
        </div>
        )}

        {/* 紹介セクション（検索エンジン・初めての人向けの説明）。 */}
        <section className="mt-12 text-center lg:mt-10" aria-labelledby="about-heading">
          <div className="flex items-center justify-center gap-4">
            <hr className="hidden h-px w-10 shrink-0 border-0 sm:block" style={{ backgroundColor: "#8A6D3B" }} />
            <h2 id="about-heading" className="font-serif text-[15px] font-semibold leading-snug text-ink"><span className="inline-block">美容師タイプ診断から、</span><span className="inline-block">自分に合ったサロンとの出会いへ</span></h2>
            <hr className="hidden h-px w-10 shrink-0 border-0 sm:block" style={{ backgroundColor: "#8A6D3B" }} />
          </div>
          {/* 紹介文: スマホは意味のまとまりごとに改行、PC・タブレットは幅に合わせて、まとまりの途中では改行しない。文章は変更していない。 */}
          <div className="mx-auto mt-5 max-w-[640px] space-y-4 text-center text-[13px] leading-[1.9] text-charcoal md:space-y-5 md:text-left" data-testid="about-body">
            <p>
              <span className="block md:inline-block">Beauty Reach（ビューティーリーチ）は、</span>
              <span className="block md:inline-block">美容師のタイプ診断とサロンからの</span>
              <span className="block md:inline-block">スカウトを通じて、新しい可能性を広げる</span>
              <span className="block md:inline-block">マッチングサービスです。</span>
            </p>
            <p>
              <span className="block md:inline-block">30問の診断で自分の強みや適性を知り、</span>
              <span className="block md:inline-block">会員登録することで</span>
              <span className="block md:inline-block">サロンからのスカウトを受け取れます。</span>
            </p>
            <p>
              <span className="block md:inline-block">今すぐ転職を考えていない美容師さんも、</span>
              <span className="block md:inline-block">自己分析や将来のキャリアを考える</span>
              <span className="block md:inline-block">きっかけとして利用できます。</span>
            </p>
          </div>
        </section>
      </div>
      <LegalLinks className="mt-10" />
    </main>
  );
}
