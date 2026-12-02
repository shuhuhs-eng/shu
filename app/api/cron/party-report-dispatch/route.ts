import { NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/cron/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { logError } from "@/lib/security/log";

/**
 * 実施確認の依頼を作る（毎時。Vercel Cron）。認証: Authorization: Bearer <CRON_SECRET>。
 *  ・DBの service_party_report_dispatch が、予定日時の過ぎた見学・体験入店・面接／入社予定日の過ぎた入社／内定になった採用に、
 *    美容師とサロンへの確認依頼（アプリ内通知・メール）を1案件につき1回だけ作る。冪等で、多重実行しても二重に送られない。
 *  ・請求・決済・台帳には一切触れない（採用料の自動請求はOFFのまま）。0137が未適用のときはエラーを返すだけで何も変えない。
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function run(request: Request) {
  const auth = verifyCronAuth(request.headers.get("authorization"));
  if (auth === "not_configured") return NextResponse.json({ error: "cron_not_configured" }, { status: 500 });
  if (auth !== "ok") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const supabase = createServiceClient();
    const { data, error } = await (supabase.rpc as unknown as (f: string) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>)("service_party_report_dispatch");
    if (error) { logError("cron party-report-dispatch failed", new Error(error.code ?? "rpc_error")); return NextResponse.json({ error: "dispatch_failed" }, { status: 500 }); }
    return NextResponse.json({ ok: true, result: data });
  } catch (e) {
    logError("cron party-report-dispatch failed", e);
    return NextResponse.json({ error: "dispatch_failed" }, { status: 500 });
  }
}
export const GET = run;
export const POST = run;
