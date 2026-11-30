import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { determineAdminEntryPath } from "../lib/auth/post-auth-redirect";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const rpcClient = (r: { data?: unknown; error?: unknown } | "throw") => ({ rpc: async (fn?: string) => { if (fn === "admin_my_operator_state") return { data: { state: "none" }, error: null }; if (r === "throw") throw new Error("net"); return { data: r.data ?? null, error: r.error ?? null }; } }) as never;

test("管理者入口: 管理者だけ /admin へ。next は /admin 配下のみ許可。メールでは判定しない", async () => {
  assert.deepEqual(await determineAdminEntryPath(rpcClient({ data: true }), null), { ok: true, path: "/admin" });
  assert.deepEqual(await determineAdminEntryPath(rpcClient({ data: true }), "/admin/messages"), { ok: true, path: "/admin/messages" });
  for (const bad of ["/salon/mypage", "//evil.example", "/administrator", "https://evil.example/admin"]) assert.deepEqual(await determineAdminEntryPath(rpcClient({ data: true }), bad), { ok: true, path: "/admin" });
  assert.deepEqual(await determineAdminEntryPath(rpcClient({ data: false }), "/admin"), { ok: false, reason: "not_admin" });
  for (const r of [{ error: { message: "x" } }, { data: null }, { data: "yes" }, "throw"] as const) assert.deepEqual(await determineAdminEntryPath(rpcClient(r as never)), { ok: false, reason: "check_failed" });
  assert.doesNotMatch(strip(src("lib/auth/post-auth-redirect.ts")), /email|@beautyreach/i);
});

test("ログイン処理: 入口はServer Actionで分ける。一般ログインは管理者を拒否しセッション破棄、管理者入口は is_platform_admin で判定", () => {
  const a = src("lib/auth/actions.ts");
  const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const ad = strip(a.slice(a.indexOf("export async function adminSignInAction("), a.indexOf("/**\n * 一般ログイン")));
  const gen = strip(a.slice(a.indexOf("export async function signInAction("), a.indexOf("export async function requestPasswordResetAction(")));
  // 管理者専用: is_platform_admin（determineAdminEntryPath）で判定。拒否時はこのセッションのみ破棄。フォーム値では分岐しない。
  assert.match(ad, /determineAdminEntryPath/); assert.match(ad, /redirect\(adminEntry\.path\)/); assert.match(ad, /discardThisSession/);
  assert.doesNotMatch(ad, /entryMode/);
  // 一般: 管理者は拒否（文言固定）、確認不能も拒否、いずれもセッション破棄。entryMode=admin 等のフォーム値で通れない。
  assert.match(gen, /getAdminStatus\(supabase\)/);
  assert.match(gen, /adminStatus === "admin"[\s\S]*?discardThisSession[\s\S]*?ADMIN_USE_ADMIN_LOGIN_MESSAGE/);
  assert.match(gen, /adminStatus === "error"[\s\S]*?discardThisSession/);
  assert.doesNotMatch(gen, /entryMode"\) === "admin"|determineAdminEntryPath|redirect\(adminEntry/);
  assert.ok(gen.indexOf("getAdminStatus") < gen.indexOf("safeInternalPath"), "管理者拒否は next の復帰より前");
  assert.doesNotMatch(a, /^export (const|let|var) /m, "\"use server\" のファイルは async 関数しかexportできない（ビルドエラーになる）");
  assert.match(a, /ADMIN_USE_ADMIN_LOGIN_MESSAGE = "管理者の方は、管理者ログインをご利用ください。"/);
  assert.match(a, /signOut\(\{ scope: "local" \}\)/);          // 他端末のセッションを巻き込まない
  assert.doesNotMatch(a.slice(a.indexOf("async function authenticateWithPassword"), a.indexOf("requestPasswordResetAction")), /auth\.signOut\(\)/);
  assert.match(src("app/(auth)/login/login-form.tsx"), /mode === "admin" \? adminSignInAction : signInAction/);
});

test("管理者専用ログイン画面: サロン名・店舗の入力なし、新規登録なし、共通のログイン処理を使う", () => {
  const f = src("app/(auth)/login/login-form.tsx");
  assert.match(f, /admin: \{[\s\S]*?heading: "管理者ログイン"[\s\S]*?signupHref: null/);
  assert.match(f, /mode === "stylist" \|\| mode === "admin" \? null/);
  const p = src("app/admin/login/page.tsx");
  assert.match(p, /<LoginForm mode="admin"/); assert.match(p, /getAdminStatus/);
  assert.doesNotMatch(strip(p), /store|organization|サロン名|店舗/i);
});

test("トップ: 「あなたのタイプ」見出し・30問診断の導線を維持し、サロン入口は小さく、管理者入口は文字リンク", () => {
  const h = strip(src("app/page.tsx"));
  assert.match(h, />あなたのタイプ<\/h2>/); assert.doesNotMatch(h, />美容師の方<\/h2>/);
  assert.match(h, /無料で美容師タイプ診断をする/); assert.match(h, /href="\/stylist\/diagnosis"/); assert.match(h, /あなたの才能が、[\s\S]{0,40}未来を変える。/); assert.match(h, /href="\/stylist\/login"/);
  assert.match(h, />\s*サロンの方のログインはこちら\s*</); assert.doesNotMatch(h, /美容師としてログイン|サロンとしてログイン/); assert.match(h, /href="\/salon\/login"/);
  assert.match(h, /href="\/signup\/salon"[\s\S]{0,120}新規登録（受付）/);   // 新規受付は別の導線
  assert.match(h, /href="\/admin\/login"[\s\S]{0,120}管理者の方はこちら/);
  assert.doesNotMatch(h, /サロンの方<\/h2>/);
  assert.match(h, /basis-\[calc\(25%/);   // PCは従来のおよそ半分の幅
  assert.doesNotMatch(h, /マイページ（管理画面へ）/);
});

test("ヘッダー: 管理者のみ「運営TOPへ」（ログアウトの左）。一般は「マイページ」。未ログインには出ない", () => {
  const h = src("app/page.tsx");
  const bar = h.slice(h.indexOf("{user && ("), h.indexOf("Hero行"));
  assert.match(bar, /isAdmin \? \([\s\S]*?href="\/admin"[\s\S]*?運営TOPへ/);
  assert.match(bar, /href="\/mypage"[\s\S]*?マイページ/);
  assert.ok(bar.indexOf("運営TOPへ") < bar.indexOf("signOutAction"), "運営TOPへ は ログアウトより左（前）");
  assert.match(h, /const adminStatus = user \? await getAdminStatus\(supabase\) : "not_admin"/);
});

test("アクセス制御は画面の表示だけに頼らない（/admin 配下の入口確認は従来どおり）", () => {
  assert.match(src("app/admin/layout.tsx"), /is_platform_admin/);
  assert.match(src("lib/admin/guard.ts"), /isPlatformAdmin/);
  assert.match(src("app/admin/page.tsx"), /if \(!isAdmin\) redirect\("\/mypage"\)/);
});

test("表示文言: トップの美容師ログインは「ログイン」、サロン入口は「サロンの方のログインはこちら」。ログイン画面の見出しは「ログイン」「サロンログイン」。管理者ログインは変更しない", () => {
  const h = strip(src("app/page.tsx"));
  assert.match(h, /href="\/stylist\/login"[\s\S]{0,400}?>\s*ログイン\s*<ArrowRight/);
  assert.match(h, /href="\/salon\/login"[\s\S]{0,400}?>\s*サロンの方のログインはこちら\s*<ArrowRight/);
  const f = src("app/(auth)/login/login-form.tsx");
  assert.match(f, /stylist: \{\s*heading: "ログイン"/); assert.match(f, /salon: \{\s*heading: "サロンログイン"/);
  assert.match(f, /heading: "管理者ログイン"/);
  assert.match(f, /heading: copy\?\.heading \?\? "ログイン"|\{copy\?\.heading \?\? "ログイン"\}/);
  for (const t of [h, strip(f), strip(src("app/stylist/login/page.tsx")), strip(src("app/salon/login/page.tsx")), strip(src("app/stylist/login/layout.tsx")), strip(src("app/salon/login/layout.tsx"))]) assert.doesNotMatch(t, /美容師としてログイン|サロンとしてログイン/);
  assert.match(h, /href="\/admin\/login"[\s\S]{0,120}管理者の方はこちら/);
});

test("PC: 大きなイラスト(xl)＋サロン入口は左下の小さな枠、lgは縮小イラスト＋右端", () => {
  const c = src("components/home/hero-character.tsx");
  assert.match(c, /h-\[375px\]/); assert.match(c, /xl:h-\[470px\]/);
  assert.match(c, /xl:bottom-\[-125px\]/);
  const p = src("app/page.tsx");
  assert.match(p, /xl:ml-0/);
  assert.match(p, /xl:basis-\[calc\(21%/);
  assert.match(p, /lg:whitespace-nowrap/);   // 狭いPC幅でも「サロンログイン」が1行
});

test("トップの表示出し分け: 美容師/サロン/管理者/未ログイン/確認失敗。非表示の枠は枠ごと出さない", () => {
  const h = strip(src("app/page.tsx"));
  // 役割は一つの view に集約。取得できなければ推測しない
  assert.match(h, /view = "check_failed"[\s\S]*?view = "admin"[\s\S]*?roleRow\?\.role === "stylist"[\s\S]*?view = "stylist"[\s\S]*?view = "salon"[\s\S]*?view = "no_role"/);
  assert.match(h, /const showStylistCard = view === "guest" \|\| view === "stylist"/);
  assert.match(h, /const showSalonEntry = view === "guest" \|\| view === "salon"/);
  // 枠ごと条件付き（空の枠・余白を残さない）。カード行そのものも両方なければ出さない
  assert.match(h, /\{\(showStylistCard \|\| showSalonEntry\) && \(/);
  assert.match(h, /\{showStylistCard && \(\s*<section/); assert.match(h, /\{showSalonEntry && \(\s*<aside/);
  // 美容師: 診断ボタンを出さず、マイページ導線は残す。初回案内は未ログインのみ
  assert.match(h, /\{view !== "stylist" && view !== "salon" && view !== "admin" && \(\s*<Link\s+href="\/stylist\/diagnosis"/);
  assert.match(h, /view === "stylist" \? \(\s*<Link\s+href="\/stylist\/mypage"/);
  // 旧「…アカウントでログインするとご利用いただけます」の案内は残っていない
  assert.doesNotMatch(h, /アカウントでログインするとご利用いただけます/);
  assert.doesNotMatch(h, /運営アカウントです。上の/);
  // サロン: サロンマイページへ。ヘッダーのマイページは user 全般に残る。管理者はヘッダーの「運営TOPへ」
  assert.match(h, /view === "salon" \? \(\s*<Link\s+href="\/salon\/mypage"/);
  assert.match(h, /href="\/mypage"[\s\S]*?マイページ/); assert.match(h, /href="\/admin"[\s\S]*?運営TOPへ/);
  // 初回案内（30問の診断から）は未ログイン側のログインリンクと同じブロックにだけある
  assert.equal((h.match(/初めての方は30問の診断から始めましょう/g) ?? []).length, 1);
  // 認証・アクセス制御は表示だけに頼らない（再診断は /stylist/mypage の「診断を受け直す」）
  assert.match(src("app/stylist/mypage/page.tsx"), /診断を受け直す/);
});

test("ホーム: 運営管理者でも、30問診断の案内（説明文・ボタン・特徴の行）を出さない。未ログイン・美容師の表示は維持", () => {
  const h = strip(src("app/page.tsx"));
  // サロンと同じ条件に運営管理者を追加（説明文・特徴の行）。美容師向けの表示条件は変えていない
  assert.equal((h.match(/\{view !== "salon" && view !== "admin" && \(/g) ?? []).length, 2);
  assert.match(h, /view !== "stylist" && view !== "salon" && view !== "admin" && \(\s*<Link\s+href="\/stylist\/diagnosis"/);
  // 診断機能そのもの（ページ）には手を入れていない
  assert.match(src("app/stylist/diagnosis/page.tsx"), /./);
  // 美容師カードとサロン入口は guest/stylist・guest/salon のまま（admin は出ない）
  assert.match(h, /const showStylistCard = view === "guest" \|\| view === "stylist"/);
  assert.match(h, /const showSalonEntry = view === "guest" \|\| view === "salon"/);
});

test("トップの文言（2026-11-30 指示）: 説明文・3つの特徴・8タイプ説明・H2と紹介文。H1・診断ボタン・リンク先は維持。説明の重複なし", () => {
  const h = strip(src("app/page.tsx")).replace(/\s+/g, "");
  const text = h.replace(/<[^>]*>/g, "");   // 表示される文章（タグ・改行の位置に依存しない）
  const has = (t: string) => text.includes(t.replace(/\s+/g, ""));
  assert.ok(has("30問の美容師タイプ診断で、自分の強みや市場価値の目安、相性の良いサロンの特徴を発見。転職を考えている方も、今の職場で活躍したい方も、自分らしい働き方を見つけるきっかけに。"));
  assert.ok(has("美容師としての強みや") && has("市場価値の目安が"));
  assert.ok(has("美容師としての強みや働き方の傾向を知るための8タイプ診断。自分の特徴を理解し、これからのキャリアやサロン選びに役立てられます。"));
  assert.match(src("app/page.tsx"), /<h2 id="about-heading"[^>]*>(?:<span className="inline-block">)?美容師タイプ診断から、(?:<\/span><span className="inline-block">)?自分に合ったサロンとの出会いへ(?:<\/span>)?<\/h2>/);
  for (const t of ["Beauty Reach（ビューティーリーチ）は、美容師のタイプ診断とサロンからのスカウトを通じて、新しい可能性を広げるマッチングサービスです。", "30問の診断で自分の強みや適性を知り、会員登録することでサロンからのスカウトを受け取れます。", "今すぐ転職を考えていない美容師さんも、自己分析や将来のキャリアを考えるきっかけとして利用できます。"]) assert.ok(has(t), t);
  // 旧文言は残さない／同じ文を2か所に置かない
  for (const old of ["客観的に評価", "あなたのタイプ・市場価値・相性の良いサロンが分かります", "Beauty Reachでマッチング", "30の質問に答えるだけで"]) assert.ok(!h.includes(old), old);
  assert.equal(h.split("美容師としての強みや働き方の傾向を知るための8タイプ診断").length - 1, 1);
  assert.match(src("app/page.tsx"), /あなたの才能が、/); assert.ok(has("無料で美容師タイプ診断をする")); assert.match(src("app/page.tsx"), /href="\/stylist\/diagnosis"/);
  assert.match(src("app/page.tsx"), /title: "無料美容師タイプ診断・自己分析・転職ならBeauty Reach"/);
});

test("メイン説明文の折り返し: 意味のまとまり（句読点まで）ごとに分け、まとまりの途中では改行しない。文章は不変", () => {
  const h = src("app/page.tsx");
  const lead = h.slice(h.lastIndexOf("<div", h.indexOf('data-testid="hero-lead"')), h.indexOf("</div>", h.indexOf('data-testid="hero-lead"')));
  const chunks = [...lead.matchAll(/<span className="block lg:inline-block">([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(chunks, ["30問の美容師タイプ診断で、", "自分の強みや市場価値の目安、", "相性の良いサロンの特徴を発見。", "転職を考えている方も、", "今の職場で活躍したい方も、", "自分らしい働き方を見つけるきっかけに。"]);
  assert.equal(chunks.join(""), "30問の美容師タイプ診断で、自分の強みや市場価値の目安、相性の良いサロンの特徴を発見。転職を考えている方も、今の職場で活躍したい方も、自分らしい働き方を見つけるきっかけに。");
  assert.equal((lead.match(/<p>/g) ?? []).length, 2);   // 「発見。」で段落を分ける
  assert.match(lead, /lg:max-w-\[78%\]/);
});

test("紹介文の折り返し: 意味のまとまりごとに分け、3段落。文章は不変（スマホは1まとまり1行・PCは幅に合わせて）", () => {
  const h = src("app/page.tsx");
  const st = h.lastIndexOf("<div", h.indexOf('data-testid="about-body"'));
  const body = h.slice(st, h.indexOf("</div>", st));
  const paras = [...body.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => [...m[1].matchAll(/<span className="block md:inline-block">([^<]+)<\/span>/g)].map((x) => x[1]));
  assert.deepEqual(paras, [
    ["Beauty Reach（ビューティーリーチ）は、", "美容師のタイプ診断とサロンからの", "スカウトを通じて、新しい可能性を広げる", "マッチングサービスです。"],
    ["30問の診断で自分の強みや適性を知り、", "会員登録することで", "サロンからのスカウトを受け取れます。"],
    ["今すぐ転職を考えていない美容師さんも、", "自己分析や将来のキャリアを考える", "きっかけとして利用できます。"],
  ]);
  assert.deepEqual(paras.map((p) => p.join("")), [
    "Beauty Reach（ビューティーリーチ）は、美容師のタイプ診断とサロンからのスカウトを通じて、新しい可能性を広げるマッチングサービスです。",
    "30問の診断で自分の強みや適性を知り、会員登録することでサロンからのスカウトを受け取れます。",
    "今すぐ転職を考えていない美容師さんも、自己分析や将来のキャリアを考えるきっかけとして利用できます。",
  ]);
  assert.match(body, /space-y-4/);
});

test("紹介文は、スマホでもPC・タブレットでも中央揃え（左揃えに戻さない）", () => {
  const h = src("app/page.tsx");
  const st = h.lastIndexOf("<div", h.indexOf('data-testid="about-body"'));
  const tag = h.slice(st, h.indexOf(">", st));
  assert.ok(/\btext-center\b/.test(tag) && !/text-left/.test(tag));
});
