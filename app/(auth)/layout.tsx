import { AuthShell } from "@/components/auth/auth-shell";
import { NOINDEX_METADATA } from "@/lib/seo/metadata";

// ログイン・新規登録・パスワード再設定の外枠（役割別ログイン入口も同じ AuthShell を使う）。
// 検索対象外（noindex）。巡回は robots.txt で禁止せず、noindex を読み取らせる。
export const metadata = NOINDEX_METADATA;

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <AuthShell>{children}</AuthShell>;
}
