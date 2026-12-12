import type { Metadata } from "next";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { firstSearchParam, type SearchParams } from "@/lib/auth/search-param";

// 美容師用ログイン入口。既存のLoginForm（認証ロジックは共通）をmode="stylist"で使う。
export const metadata: Metadata = { title: "美容師ログイン" };

export default async function StylistLoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  return <LoginForm mode="stylist" next={firstSearchParam(sp.next)} resetSuccess={firstSearchParam(sp.reset) === "success"} />;
}
