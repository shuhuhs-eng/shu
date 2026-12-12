"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveStylistMatchProfile } from "@/lib/match-profile/actions";
import { CAREER_GOALS, CAREER_STAGES, type CareerStageCode } from "@/lib/match-profile/options";
import type { Database } from "@/types/database";

type Row = Database["public"]["Tables"]["stylist_match_profiles"]["Row"];

const TOTAL_STEPS = 2;

/**
 * オーダーメイドマッチの入力（2問）: 一番変えたいこと → 現在のキャリア段階。
 * ★実績に基づく給与オファー（実績の入力・資料提出）は廃止した（サロンからの直接の給与交渉は行わない）。
 */
export function MatchProfileWizard({ initialProfile }: { initialProfile: Row | null }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [primaryGoal, setPrimaryGoal] = useState(initialProfile?.primary_goal ?? "");
  const [secondaryGoals, setSecondaryGoals] = useState<string[]>(initialProfile?.secondary_goals ?? []);
  const [careerStage, setCareerStage] = useState<CareerStageCode | "">((initialProfile?.career_stage as CareerStageCode) ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLastStep = step === TOTAL_STEPS - 1;

  function toggleSecondary(code: string) {
    if (code === primaryGoal) return;
    setSecondaryGoals((current) => current.includes(code)
      ? current.filter((item) => item !== code)
      : current.length < 2 ? [...current, code] : current);
  }

  function next() {
    setError(null);
    if (step === 0 && !primaryGoal) return setError("一番変えたいことを選んでください。");
    if (step === 1 && !careerStage) return setError("現在のキャリア段階を選んでください。");
    if (isLastStep) return void save();
    setStep((current) => Math.min(current + 1, TOTAL_STEPS - 1));
  }

  async function save() {
    if (!primaryGoal || !careerStage) return;
    setSaving(true);
    setError(null);
    const result = await saveStylistMatchProfile({ primaryGoal, secondaryGoals, careerStage });
    setSaving(false);
    if (!result.success) return setError(result.error);
    router.push("/stylist/mypage");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 flex justify-between"><span className="eyebrow">{step + 1} / {TOTAL_STEPS}</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface2">
          <div className="h-full rounded-full bg-ink" style={{ width: `${((step + 1) / TOTAL_STEPS) * 100}%` }} />
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl border border-[#C24545]/30 bg-[#C24545]/10 px-4 py-3 text-[13px] text-[#8A2E2E]">{error}</p>}

      {step === 0 && <div>
        <h2 className="font-serif text-xl font-bold text-ink">今回の転職で、一番変えたいことは？</h2>
        <p className="mt-2 text-[12.5px] text-sub">最重要を1つ、そのほかに大切なことを2つまで選べます。</p>
        <div className="mt-5 grid gap-2">
          {CAREER_GOALS.map((goal) => {
            const primary = primaryGoal === goal.code;
            const secondary = secondaryGoals.includes(goal.code);
            return <div key={goal.code} className={`rounded-xl border p-3 ${primary || secondary ? "border-ink bg-surface2" : "border-line bg-surface"}`}>
              <button type="button" onClick={() => { setPrimaryGoal(goal.code); setSecondaryGoals((v) => v.filter((x) => x !== goal.code)); }} className="w-full text-left text-[13px] font-semibold text-ink">
                <span className="mr-2">{primary ? "●" : "○"}</span>{goal.label}
              </button>
              {!primary && <button type="button" onClick={() => toggleSecondary(goal.code)} className="mt-2 text-[11.5px] text-sub underline">
                {secondary ? "重要から外す" : "これも重要"}
              </button>}
            </div>;
          })}
        </div>
      </div>}

      {step === 1 && <div>
        <h2 className="font-serif text-xl font-bold text-ink">現在のキャリアに近いものは？</h2>
        <div className="mt-5 space-y-3">{CAREER_STAGES.map((stage) => <button key={stage.code} type="button" onClick={() => setCareerStage(stage.code)} className={`w-full rounded-xl border p-4 text-left ${careerStage === stage.code ? "border-ink bg-surface2" : "border-line bg-surface"}`}>
          <span className="text-[14px] font-bold text-ink">{stage.label}</span><span className="mt-1 block text-[12px] text-sub">{stage.note}</span>
        </button>)}</div>
      </div>}

      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || saving} className="text-[13px] font-semibold text-sub underline disabled:opacity-0">戻る</button>
        <button type="button" onClick={next} disabled={saving} className="rounded-full bg-ink px-8 py-3 text-[14px] font-semibold text-surface disabled:opacity-60">{saving ? "保存中..." : isLastStep ? "完了する" : "次へ"}</button>
      </div>
    </div>
  );
}
