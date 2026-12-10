import { NextResponse } from "next/server";
import { verifyCronAuth } from "@/lib/cron/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { logError } from "@/lib/security/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function run(request: Request) {
  const auth = verifyCronAuth(request.headers.get("authorization"));
  if (auth === "not_configured") return NextResponse.json({ error: "cron_not_configured" }, { status: 500 });
  if (auth !== "ok") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const supabase = createServiceClient();
    const { error } = await supabase.rpc("service_visit_day_reminders");
    if (error) {
      logError("cron visit-day-reminders failed", new Error(error.code ?? "rpc_error"));
      return NextResponse.json({ error: "dispatch_failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    logError("cron visit-day-reminders failed", e);
    return NextResponse.json({ error: "dispatch_failed" }, { status: 500 });
  }
}
export const GET = run;
export const POST = run;
