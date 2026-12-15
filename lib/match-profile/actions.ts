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
  const { data, error } = await supabase.rpc("save_stylist_match_profile_v3", {
    p_primary_goal: v.primaryGoal,
    p_secondary_goals: v.secondaryGoals,
    p_career_stage: v.careerStage,
  });
  if (error || !data) {
    console.error("[saveStylistMatchProfile] RPC failed", { message: error?.message, code: error?.code });
    return { success: false, error: "保存に失敗しました。もう一度お試しください。" };
  }
  return { success: true, profile: data };
}
