import type { Metadata } from "next";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { firstSearchParam, type SearchParams } from "@/lib/auth/search-param";

// 共通ログイン入口。URLの値（next・reset）はサーバーで読んでフォームへ渡す。
export const metadata: Metadata = { title: "ログイン" };

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  return <LoginForm next={firstSearchParam(sp.next)} resetSuccess={firstSearchParam(sp.reset) === "success"} />;
}
