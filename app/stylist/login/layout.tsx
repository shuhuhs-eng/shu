import { AuthShell } from "@/components/auth/auth-shell";
import { NOINDEX_METADATA } from "@/lib/seo/metadata";

// 美容師用ログイン入口の外枠（(auth)ルートグループの外にあるため、同じ AuthShell をここでも使う）。
// 検索対象外（noindex）。巡回は robots.txt で禁止せず、noindex を読み取らせる。
export const metadata = NOINDEX_METADATA;

export default function StylistLoginLayout({ children }: { children: React.ReactNode }) {
  return <AuthShell>{children}</AuthShell>;
}
