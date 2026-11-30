import { cardRequiredPath, getSalonCardGate, isCardGatedPath } from "@/lib/billing/salon-card-gate";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { hasCompanyLevelRole } from "@/lib/hiring/permissions";
import { canViewCompanyBilling } from "@/lib/billing/permissions";
import { checkLegalAcceptance, isLegalGatedPath, legalGateDecision } from "@/lib/legal/gate";

/** ログイン必須のルート（本人のみ表示すべきページ）。前方一致で判定する。 */
const AUTH_REQUIRED_PREFIXES = [
  "/onboarding",
  "/legal/accept",
  "/update-password",
  // 旧URL（リダイレクトシム）。役割別新URLへ移行後も、直接アクセスされた
  // 場合の保護として残す。
  "/profile/edit",
  "/mypage",
  "/salon-culture",
  // 役割別ルーティング分離後の新URL。
  "/stylist/mypage",
  "/stylist/profile",
  "/stylist/preference",
  "/stylist/salons",
  "/stylist/scouts",
  "/stylist/offers",
  "/stylist/applications",
  "/stylist/account",
  "/salon/mypage",
  "/salon/profile",
  "/salon/culture",
  "/salon/company/hiring",
  "/salon/company/billing",
  "/salon/company/billing-profile",
  "/salon/company/contract",
  "/salon/company/analytics",
];

/** 未ログインのときだけ表示するルート。ログイン済みならトップへ戻す。 */
const GUEST_ONLY_PATHS = [
  "/login",
  "/signup",
  "/signup/salon",
  "/reset-password",
  // 役割別ログイン入口の分離。
  "/stylist/login",
  "/salon/login",
];

/**
 * ★「1 auth user = 1 role」方針でのrole別ルート制御。
 * stylist roleを完了済みのユーザーはsalon専用ルートへ、salon roleを完了済みの
 * ユーザーはstylist専用ルートへアクセスできない（該当ロールのマイページへ
 * 安全にredirectする）。
 *
 * /stylist/diagnosis・/diagnosis/salon をここに含めているが、この制御は
 * `if (user)` の中でのみ適用する（下記参照）ため、未ログインユーザー向けの
 * 診断プレビュー導線（現在正常）には一切影響しない。
 * /stylist/mypage 等は既存のAUTH_REQUIRED_PREFIXES判定で未ログイン時は
 * 既にログインへリダイレクトされているため、ここに到達する時点で
 * 必ずログイン済みである。
 */
const STYLIST_ONLY_PREFIXES = ["/stylist/mypage", "/stylist/profile", "/stylist/diagnosis", "/stylist/preference", "/stylist/salons", "/stylist/scouts", "/stylist/offers", "/stylist/applications", "/stylist/account"];
const SALON_ONLY_PREFIXES = ["/salon/mypage", "/salon/profile", "/salon/culture", "/diagnosis/salon", "/salon/company/hiring", "/salon/company/billing", "/salon/company/billing-profile", "/salon/company/contract", "/salon/company/analytics"];

/**
 * 会社レベルの役割（company_owner / company_admin / recruiting_admin / area_manager）
 * が必要なルート。店舗レベルの役割だけの担当者は /salon/company へ戻す。
 * ページ側（server guard）でも同じ判定を重ねる。
 */
const COMPANY_LEVEL_PREFIXES = ["/salon/company/hiring", "/salon/company/analytics"];

/**
 * 成功報酬・請求情報のルート。company_owner / company_admin だけが入れる
 * （recruiting_admin / area_manager / store_manager / recruiter / viewer は入れない）。
 * ページ側（server guard）とDB（get_company_success_fees）でも同じ制限を重ねる。
 */
const COMPANY_BILLING_PREFIXES = ["/salon/company/billing", "/salon/company/billing-profile", "/salon/company/contract"];

/**
 * リクエストごとに Supabase セッションを更新し、あわせて以下のルート保護を行う。
 *   1. AUTH_REQUIRED_PREFIXES へ未ログインでアクセス → /login?next=<元のパス> へ
 *   2. STYLIST_ONLY_PREFIXES/SALON_ONLY_PREFIXES へ、逆roleを完了済みの
 *      ログイン中ユーザーがアクセス → 自分のroleのマイページへ
 *      （「1 auth user = 1 role」方針。role未確定・未ログインは対象外）
 *   3. GUEST_ONLY_PATHS へログイン済みでアクセス     → / へ
 *   4. /onboarding または /onboarding/salon へ、そのroleのオンボーディングを
 *      既に完了済みのユーザー、または「逆roleを既に持っている」ユーザーが
 *      アクセス → 該当roleのマイページへ（やり直し・二重role取得の防止）。
 */
export async function updateSession(request: NextRequest) {
  const perfStart = performance.now();
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getUser() でトークンを検証・リフレッシュ（getSession ではなく getUser を使う）
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const perfAuthDone = performance.now();
  const { pathname } = request.nextUrl;

  const requiresAuth = AUTH_REQUIRED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  if (requiresAuth && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // ★規約・プライバシーポリシーへの同意（fail-closed）。ログイン済みユーザーがサービス本体へ入る際、
  // 現在の版に未同意なら同意画面へ、確認できなければ「確認できません」画面へ誘導する。
  // 規約・ログイン・認証・同意画面・API・静的ファイルは対象外なのでループしない。
  // 公開された版が無い間は同意不要（既存ユーザーを止めない）。
  // 同意状況の確認と、逆roleの確認（下のrole別ルート制御）は互いに依存しないので、並列に開始する
  // （以前は直列で、ページ表示前にDB往復を順番に待っていた）。判定の優先順（同意 → role）は変えない。
  const isStylistOnlyPath = STYLIST_ONLY_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isSalonOnlyPath = SALON_ONLY_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const needsLegalCheck = !!user && isLegalGatedPath(pathname);
  const [legalCheck, oppositeRoleDone] = await Promise.all([
    needsLegalCheck ? checkLegalAcceptance(supabase) : Promise.resolve(null),
    user && isStylistOnlyPath
      ? hasCompletedRole(supabase, user.id, "salon")
      : user && isSalonOnlyPath
        ? hasCompletedRole(supabase, user.id, "stylist")
        : Promise.resolve(false),
  ]);

  // ★規約・プライバシーポリシーへの同意（fail-closed）。ログイン済みユーザーがサービス本体へ入る際、
  // 現在の版に未同意なら同意画面へ、確認できなければ「確認できません」画面へ誘導する。
  // 規約・ログイン・認証・同意画面・API・静的ファイルは対象外なのでループしない。
  // 公開された版が無い間は同意不要（既存ユーザーを止めない）。
  if (user && legalCheck) {
    const decision = legalGateDecision(pathname, legalCheck);
    if (decision !== "allow") {
      const url = request.nextUrl.clone();
      url.pathname = decision === "accept" ? "/legal/accept" : "/legal/unavailable";
      url.search = "";
      url.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
      return NextResponse.redirect(url);
    }
  }

  const perfChecksDone = performance.now();

  // ★role別ルート制御（1 auth user = 1 role方針）。未ログインユーザーは
  // この制御の対象外（/stylist/diagnosis・/diagnosis/salonの未ログイン
  // 診断プレビュー導線を壊さないため）。
  if (user) {
    if (isStylistOnlyPath && oppositeRoleDone) {
      const url = request.nextUrl.clone();
      url.pathname = "/salon/mypage";
      url.search = "";
      return NextResponse.redirect(url);
    }

    if (isSalonOnlyPath && oppositeRoleDone) {
      const url = request.nextUrl.clone();
      url.pathname = "/stylist/mypage";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  // 会社横断ルートは、会社レベルの役割が無い担当者（店舗レベルの役割のみ）を弾く。
  if (
    user &&
    COMPANY_LEVEL_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) &&
    !(await hasCompanyLevelRole(supabase, user.id))
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/salon/company";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (
    user &&
    COMPANY_BILLING_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) &&
    !(await canViewCompanyBilling(supabase, user.id))
  ) {
    const url = request.nextUrl.clone();
    url.pathname = "/salon/company";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (GUEST_ONLY_PATHS.includes(pathname) && user) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // ★role別onboarding制御。以前は同じroleを完了済みの場合のみ弾いていたが、
  // 「1 auth user = 1 role」方針への転換に伴い、逆roleを既に持っている
  // 場合も弾く（二重role取得の防止）。どちらの場合も該当roleの
  // マイページへ直接redirectする（以前は"/"だった）。
  if (pathname === "/onboarding" && user) {
    if (await hasCompletedRole(supabase, user.id, "stylist")) {
      const url = request.nextUrl.clone();
      url.pathname = "/stylist/mypage";
      url.search = "";
      return NextResponse.redirect(url);
    }
    if (await hasCompletedRole(supabase, user.id, "salon")) {
      const url = request.nextUrl.clone();
      url.pathname = "/salon/mypage";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  if (pathname === "/onboarding/salon" && user) {
    if (await hasCompletedRole(supabase, user.id, "salon")) {
      const url = request.nextUrl.clone();
      url.pathname = "/salon/mypage";
      url.search = "";
      return NextResponse.redirect(url);
    }
    if (await hasCompletedRole(supabase, user.id, "stylist")) {
      const url = request.nextUrl.clone();
      url.pathname = "/stylist/mypage";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  // ★サロンのカード必須（決定済み。DBの設定 salon_card_required が true のときだけ有効（判定はDBのRPC））。カード未登録の会社に所属する担当者は、
  // 業務機能のパスから、カード登録（オーナー/管理者）または案内（それ以外）へ移す。登録・更新・請求先・契約・ログインは対象外。
  // 確認できないとき（RPC失敗）は止める（fail-closed）。サーバー側の書き込みは server action 側でも同じ判定で拒否する。
  if (user && isCardGatedPath(pathname)) {
    const gate = await getSalonCardGate(supabase);
    if (gate.blocked) {
      const target = cardRequiredPath(gate);
      const url = request.nextUrl.clone();
      const [path, query] = target.split("?");
      url.pathname = path;
      url.search = query ? `?${query}` : "";
      return NextResponse.redirect(url);
    }
  }

  // 処理時間の計測（個人情報・回答内容・トークンは含めない。経路名と所要ミリ秒、実行リージョンだけ）。
  // ブラウザの開発者ツール（Network > 該当リクエスト > Timing）の Server-Timing にも出る。
  const authMs = Math.round(perfAuthDone - perfStart);
  const checksMs = Math.round(perfChecksDone - perfAuthDone);
  const totalMs = Math.round(performance.now() - perfStart);
  response.headers.set("Server-Timing", `auth;dur=${authMs}, checks;dur=${checksMs}, middleware;dur=${totalMs}`);
  if (pathname === "/stylist/mypage" || pathname === "/diagnosis/result" || pathname === "/stylist/diagnosis") {
    console.info("[perf] middleware", { path: pathname, authMs, checksMs, totalMs, region: process.env.VERCEL_REGION ?? null });
  }
  return response;
}
