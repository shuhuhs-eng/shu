"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { CAREER_GOALS } from "@/lib/match-profile/options";
import { capArrayInput } from "@/lib/validation/bounded-array";
import type { Database } from "@/types/database";

const goalCodes = CAREER_GOALS.map((goal) => goal.code) as [string, ...string[]];
const inputSchema = z.object({
  primaryGoal: z.enum(goalCodes),
  secondaryGoals: capArrayInput(2, z.array(z.enum(goalCodes)).max(2)),
  careerStage: z.enum(["results_stylist", "growing_stylist", "assistant_newcomer"]),
}).refine((data) => !data.secondaryGoals.includes(data.primaryGoal), {
  message: "最優先とその他の希望が重複しています。",
});

type Input = z.infer<typeof inputSchema>;
type Row = Database["public"]["Tables"]["stylist_match_profiles"]["Row"];
export type SaveMatchProfileResult = { success: true; profile: Row } | { success: false; error: string };

export async function saveStylistMatchProfile(input: Input): Promise<SaveMatchProfileResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "入力内容をご確認ください。" };
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_stylist_match_profile_v2", {
    p_primary_goal: v.primaryGoal,
    p_secondary_goals: v.secondaryGoals,
    p_career_stage: v.careerStage,
    // ★実績に基づく給与オファー（実績の入力・資料確認）は廃止した。以下はDBの関数（save_stylist_match_profile_v2）が
    // まだ受け取る引数のため、常に「希望しない・未入力」を送る。DB側の整理（docs/0142-remove-salary-offers）で引数ごと消す。
    p_wants_performance_offer: false,
    p_evidence_period_months: null,
    p_avg_monthly_technical_sales: null,
    p_avg_monthly_retail_sales: null,
    p_avg_monthly_clients: null,
    p_avg_monthly_named_clients: null,
    p_average_ticket: null,
    p_repeat_rate: null,
    p_monthly_working_days: null,
    p_average_daily_hours: null,
    p_self_acquired_clients: null,
    p_expected_transfer_clients: null,
    p_assistant_usage: null,
  });
  if (error || !data) {
    console.error("[saveStylistMatchProfile] RPC failed", { message: error?.message, code: error?.code });
    return { success: false, error: "保存に失敗しました。もう一度お試しください。" };
  }
  return { success: true, profile: data };
}
