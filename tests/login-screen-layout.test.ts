import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthShell } from "../components/auth/auth-shell";
import { firstSearchParam } from "../lib/auth/search-param";

const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const LAYOUTS = ["app/(auth)/layout.tsx", "app/stylist/login/layout.tsx", "app/salon/login/layout.tsx", "app/admin/login/layout.tsx"];
const PAGES = {
  "app/(auth)/login/page.tsx": "ログイン",
  "app/stylist/login/page.tsx": "美容師ログイン",
  "app/salon/login/page.tsx": "サロンログイン",
  "app/admin/login/page.tsx": "管理者ログイン",
} as const;

test("ログイン画面の外枠は1つの共通部品（AuthShell）。検索対象外の指定は各layoutに残す", () => {
  for (const f of LAYOUTS) {
    const s = src(f);
    assert.match(s, /<AuthShell/, f);
    assert.match(s, /export const metadata = NOINDEX_METADATA/, f);
    assert.doesNotMatch(s, /<main/, `${f}: 外枠の複製を残さない`);
  }
  assert.match(src("app/admin/login/layout.tsx"), /eyebrow="Beauty Reach Admin"/);
  const html = renderToStaticMarkup(createElement(AuthShell as (p: { eyebrow?: string }) => React.ReactNode, { eyebrow: "Beauty Reach Admin" }, "本文"));
  assert.match(html, /^<main/);
  assert.ok(html.includes("Beauty Reach Admin") && html.includes("本文"));
});

test("ログイン画面: URLの値はサーバーで読んでフォームへ渡す（空のカードが一瞬出る Suspense 待ちをなくす）", () => {
  assert.doesNotMatch(src("app/(auth)/login/login-form.tsx"), /useSearchParams/);
  for (const f of Object.keys(PAGES)) {
    const s = src(f);
    assert.doesNotMatch(s, /Suspense/, f);
    assert.match(s, /firstSearchParam\(sp\.next\)/, f);
    assert.match(s, /resetSuccess=\{firstSearchParam\(sp\.reset\) === "success"\}/, f);
  }
  assert.match(src("app/admin/login/page.tsx"), /<LoginForm mode="admin"/);
});

test("ログイン画面ごとにページタイトルを付ける", () => {
  for (const [f, title] of Object.entries(PAGES)) {
    assert.match(src(f), new RegExp(`export const metadata: Metadata = \\{ title: "${title}" \\}`), f);
  }
});

test("管理者ログインの戻り先の表記は日本語", () => {
  const s = src("app/(auth)/login/login-form.tsx");
  assert.match(s, /crossLinkHref: "\/",\s*crossLinkLabel: "トップページへ戻る"/);
  assert.ok(!s.includes('crossLinkLabel: "HOME"'));
});

test("入力欄の枠線は背景と見分けられる色（sub）。フォーカス中はリングで示す。テキスト・選択・複数行で揃える", () => {
  for (const f of ["components/auth/text-field.tsx", "components/profile/select-field.tsx", "components/profile/textarea-field.tsx"]) {
    const s = src(f);
    assert.match(s, /border border-sub /, f);
    assert.match(s, /focus:border-ink focus:ring-1 focus:ring-ink/, f);
    assert.ok(!s.includes("border border-line bg-surface"), f);
  }
});

test("firstSearchParam: 文字列はそのまま、配列は先頭、無ければ空文字", () => {
  assert.equal(firstSearchParam("/stylist/mypage"), "/stylist/mypage");
  assert.equal(firstSearchParam(["a", "b"]), "a");
  assert.equal(firstSearchParam(undefined), "");
});
