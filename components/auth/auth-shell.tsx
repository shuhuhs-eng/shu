import { LegalLinks } from "@/components/legal/legal-links";

type Props = {
  /** 上部の小見出し（管理者ログインだけ "Beauty Reach Admin"）。 */
  eyebrow?: string;
  children: React.ReactNode;
};

/** ログイン・新規登録・パスワード再設定の各画面に共通の外枠（中央寄せのカード＋規約リンク）。 */
export function AuthShell({ eyebrow = "Beauty Reach", children }: Props) {
  return (
    <main className="mx-auto flex min-h-screen max-w-[440px] flex-col justify-center px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5">
        <span className="eyebrow">{eyebrow}</span>
        <hr className="h-px flex-1 border-0 bg-line" />
      </div>
      <div className="rounded-2xl border border-line bg-surface p-6">{children}</div>
      <LegalLinks className="mt-5" />
    </main>
  );
}
