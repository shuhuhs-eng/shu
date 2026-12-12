import { AuthShell } from "@/components/auth/auth-shell";
import { NOINDEX_METADATA } from "@/lib/seo/metadata";

// 管理者専用ログイン入口の外枠。見た目は他のログイン入口と同じで、小見出しだけが異なる。
// 検索対象外（noindex）。巡回は robots.txt で禁止せず、noindex を読み取らせる。
export const metadata = NOINDEX_METADATA;

export default function AdminLoginLayout({ children }: { children: React.ReactNode }) {
  return <AuthShell eyebrow="Beauty Reach Admin">{children}</AuthShell>;
}
