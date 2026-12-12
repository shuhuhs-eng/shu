import type { Metadata } from "next";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { firstSearchParam, type SearchParams } from "@/lib/auth/search-param";

// サロン用ログイン入口。既存のLoginForm（認証ロジックは共通）をmode="salon"で使う。
export const metadata: Metadata = { title: "サロンログイン" };

export default async function SalonLoginPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  return <LoginForm mode="salon" next={firstSearchParam(sp.next)} resetSuccess={firstSearchParam(sp.reset) === "success"} />;
}
