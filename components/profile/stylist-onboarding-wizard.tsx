"use client";

import { SHAMPOO_OPTIONS } from "@/lib/profile/shampoo";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { saveProfileAction } from "@/lib/profile/actions";
import { initialAuthActionState } from "@/lib/auth/types";
import { FormErrorBanner } from "@/components/auth/form-messages";
import { TextField } from "@/components/auth/text-field";
import { SelectField } from "@/components/profile/select-field";
import { TextareaField } from "@/components/profile/textarea-field";
import { AvatarUploader } from "@/components/profile/avatar-uploader";
import { SnsLinksField } from "@/components/profile/sns-links-field";
import { ValuePrioritySelector } from "@/components/profile/value-priority-selector";
import { VisibilityField } from "@/components/profile/visibility-field";
import {
  PREFECTURES,
  SPECIALTY_OPTIONS,
  VALUE_PRIORITY_OPTIONS,
  AGE_BAND_LABELS,
  GENDER_LABELS,
  EMPLOYMENT_TYPE_LABELS,
  JOB_CHANGE_INTENT_LABELS,
} from "@/lib/validation/profile-options";
import { BirthDateField } from "@/components/profile/birth-date-field";
import { AgeDisplayModeField } from "@/components/profile/age-display-mode-field";
import { CareerPhaseField } from "@/components/profile/career-phase-field";
import { specialtiesError } from "@/lib/profile/specialties-rule";
import { SpecialtiesField } from "@/components/profile/specialties-field";
import { CAREER_PHASE_REQUIRED_MESSAGE } from "@/lib/student-diagnosis/career-phase";
import type { ProfileFormInitialValues } from "@/components/profile/profile-form";

const STEP_LABELS = ["基本情報", "キャリア", "希望条件", "働き方・価値観"];
const TOTAL_STEPS = STEP_LABELS.length;

const toOptions = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

type Props = {
  userId: string;
  initialValues: ProfileFormInitialValues;
};

/**
 * 美容師オンボーディングの4ステップウィザード（docs/phase1-stylist-onboarding.md）。
 *
 * ・新規ルートは作らず、/onboarding 内の状態遷移としてステップを進める。
 * ・全ステップの入力欄を1つの<form>内に常にDOM上へ保持し（現在のステップ以外は
 *   hiddenクラスで非表示にするだけで、アンマウントしない）、最終ステップの
 *   「保存」でのみ既存の saveProfileAction を1回呼び出す。ステップごとの
 *   部分保存は行わない（DBへの書き込みは最終送信の1回のみ）。
 * ・保存成功後は /mypage へ遷移する。
 *
 * ★重要（過去の不具合と修正内容）:
 *   以前は各ステップの<fieldset>に対して reportValidity() を呼んで必須項目を
 *   チェックしていたが、<fieldset>要素は子孫フォームコントロールの妥当性を
 *   集約検証しない（<fieldset>自体は常に有効と判定される）ため、このチェックは
 *   実質的に機能していなかった。未入力のまま最終ステップまで進めてしまい、
 *   実際の送信（type="submit"）時に初めてブラウザ標準のフォーム全体検証が働き、
 *   非表示ステップ（display:none）の required なフィールドに引っかかって
 *   フォーカスできず、送信自体が警告のみで静かに中止される不具合があった
 *   （例: "An invalid form control with name='desiredSalaryRange' is not focusable"）。
 *
 *   対応として、
 *     1. 全フィールドからネイティブ required 属性を削除する
 *        （TextField/SelectFieldへ required={false} を明示）。
 *        これにより非表示フィールドがネイティブ検証に一切引っかからなくなる。
 *     2. 必須チェック自体は無くさず、validateStep() で各ステップの必須項目を
 *        FormDataから直接読み取ってJavaScriptで判定する方式に置き換える。
 *     3. 「次へ」押下時は現在のステップのみ検証する。
 *     4. 実際の送信（onSubmit）でも全ステップを対象に最終チェックを行い、
 *        問題があれば preventDefault() して該当ステップへ戻す
 *        （二重の安全網。通常は各ステップの「次へ」で既に検証済みのはず）。
 *     5. サーバー側の profileFormSchema（zod）による最終検証は変更していない
 *        （クライアント側チェックはUXのためのものであり、セキュリティ上の
 *        防御線は引き続きサーバー側のzod検証）。
 */
export function StylistOnboardingWizard({ userId, initialValues }: Props) {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(saveProfileAction, initialAuthActionState);
  const submittingRef = useRef(false);
  useEffect(() => { if (!isPending) submittingRef.current = false; }, [isPending, state]);
  const [careerPhase, setCareerPhase] = useState<string>(initialValues.careerPhaseSupported ? (initialValues.careerPhase.phase ?? "") : "");
  const [step, setStep] = useState(1);
  const [stepError, setStepError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.success) {
      router.push("/stylist/mypage");
    }
  }, [state.success, router]);

  /**
   * 指定ステップの必須項目が埋まっているかを、現在のフォーム全体のFormDataから
   * 直接読み取って判定する（ネイティブHTML5バリデーションには一切依存しない）。
   * 問題があればエラーメッセージを、無ければnullを返す。
   */
  function validateStep(targetStep: number): string | null {
    if (!formRef.current) return null;
    const fd = new FormData(formRef.current);
    const get = (name: string) => String(fd.get(name) ?? "").trim();

    if (targetStep === 1) {
      if (!get("publicName")) return "公開名を入力してください";
      if (!get("prefecture")) return "都道府県を選択してください";
      if (!get("fullName")) return "氏名を入力してください";
      if (!get("ageBand")) return "年代を選択してください";
      if (!get("gender")) return "性別を選択してください";
      if (initialValues.birthDateSupported) {
        if (!get("birthDate")) return "生年月日を入力してください";
        if (!get("ageDisplayMode")) return "サロンへの年齢の表示方法を選択してください";
      }
      return null;
    }
    if (targetStep === 2) {
      if (!get("experienceYears")) return "美容師経験年数を入力してください（未経験は0年）";
      if (!get("shampooStyle")) return "対応できるシャンプー台を選択してください";
      // いまの立場は必須（未選択のまま次へ・保存へ進めない。最終的な検証はサーバーとDB）
      if (initialValues.careerPhaseSupported) {
        const cp = get("careerPhase");
        if (!cp) return CAREER_PHASE_REQUIRED_MESSAGE;
        if (cp === "new_graduate") {
          if (!get("graduationYear") || !get("graduationMonth")) return "卒業（予定）の年と月を選んでください。";
        }
        if (cp === "blank") {
          const bv = get("blankPeriodValue");
          if (bv && !/^[1-9]\d*$/.test(bv)) return "ブランク期間は、1以上の整数で入力してください。";
        }
      }
      // 得意技術は、いまの立場が「新卒」のときだけ任意（0件で進める）。それ以外は1つ以上が必須。
      const spErr = specialtiesError(get("careerPhase"), fd.getAll("specialties").length);
      if (spErr) return spErr;
      if (!get("employmentType")) return "現在の雇用形態を選択してください";
      return null;
    }
    if (targetStep === 3) {
      return null;
    }
    if (targetStep === 4) {
      if (fd.getAll("valuePriorities").length !== 3) return "重要な項目を3つ選択してください";
      return null;
    }
    return null;
  }

  function handleNext() {
    const error = validateStep(step);
    if (error) {
      setStepError(error);
      return;
    }
    setStepError(null);
    setStep((s) => Math.min(s + 1, TOTAL_STEPS));
  }

  function handleBack() {
    setStepError(null);
    setStep((s) => Math.max(s - 1, 1));
  }

  /**
   * 実際の送信時の最終防御。通常は各ステップの「次へ」で既に検証済みだが、
   * 念のため全ステップを対象に再チェックし、問題があれば送信を中止して
   * 該当ステップへ戻す。
   */
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    for (let s = 1; s <= TOTAL_STEPS; s++) {
      const error = validateStep(s);
      if (error) {
        e.preventDefault();
        setStep(s);
        setStepError(error);
        return;
      }
    }
    setStepError(null);
    // <form action> は完了後に入力欄を初期値へ戻す（React 19）ため、失敗すると入力内容が消える。
    // 自前で送信し、入力欄に触れない（失敗しても立場を含む入力が残る。プロフィール編集と同じ方式）。
    e.preventDefault();
    if (isPending || submittingRef.current) return; // 二重送信の防止
    submittingRef.current = true;
    const formData = new FormData(e.currentTarget);
    startTransition(() => {
      formAction(formData);
    });
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-8">
      <FormErrorBanner message={state.error} />

      <div className="mb-2">
        <div className="mb-2 flex items-center justify-between">
          <span className="eyebrow">
            ステップ {step} / {TOTAL_STEPS}：{STEP_LABELS[step - 1]}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface2">
          <div
            className="h-full rounded-full bg-ink transition-all"
            style={{ width: `${(step / TOTAL_STEPS) * 100}%` }}
          />
        </div>
      </div>

      {stepError && (
        <p role="alert" className="rounded-xl border border-[#C24545]/30 bg-[#C24545]/10 px-4 py-3 text-[13px] text-[#8A2E2E]">
          {stepError}
        </p>
      )}

      <fieldset disabled={isPending} className="contents border-0 p-0 m-0">
        <div>
          {/* ステップ1: 基本情報 */}
          <div className={step === 1 ? "space-y-4" : "hidden"}>
            <AvatarUploader
              userId={userId}
              initialPath={initialValues.avatarPath}
              initialSignedUrl={initialValues.avatarSignedUrl}
              errors={state.fieldErrors?.avatarPath}
            />
            <TextField
              id="publicName"
              name="publicName"
              label="公開名"
              required={false}
              defaultValue={initialValues.publicName}
              errors={state.fieldErrors?.publicName}
            />
            <SelectField
              id="prefecture"
              name="prefecture"
              label="都道府県"
              placeholder="選択してください"
              required={false}
              defaultValue={initialValues.prefecture}
              options={PREFECTURES.map((p) => ({ value: p, label: p }))}
              errors={state.fieldErrors?.prefecture}
            />
            <TextField
              id="fullName"
              name="fullName"
              label="氏名（サロンへ自動公開されません）"
              required={false}
              defaultValue={initialValues.fullName}
              errors={state.fieldErrors?.fullName}
            />
            <SelectField
              id="ageBand"
              name="ageBand"
              label="年代（サロンへ自動公開されません）"
              placeholder="選択してください"
              required={false}
              defaultValue={initialValues.ageBand}
              options={toOptions(AGE_BAND_LABELS)}
              errors={state.fieldErrors?.ageBand}
            />
            <SelectField
              id="gender"
              name="gender"
              label="性別（サロンへ自動公開されません）"
              placeholder="選択してください"
              required={false}
              defaultValue={initialValues.gender}
              options={toOptions(GENDER_LABELS)}
              errors={state.fieldErrors?.gender}
            />
            {initialValues.birthDateLoadFailed && (
              <p role="alert" className="rounded-xl border border-line bg-surface2 px-4 py-3 text-[12.5px] leading-relaxed text-charcoal">
                生年月日を読み込めませんでした。通信状況を確認して、ページを再読み込みしてください（この間、生年月日は変更されません）。
              </p>
            )}
            {initialValues.birthDateSupported && (
              <>
                <BirthDateField defaultValue={initialValues.birthDate} errors={state.fieldErrors?.birthDate} />
                <AgeDisplayModeField defaultValue={initialValues.ageDisplayMode} errors={state.fieldErrors?.ageDisplayMode} />
              </>
            )}
          </div>

          {/* ステップ2: キャリア */}
          <div className={step === 2 ? "space-y-4" : "hidden"}>
            {initialValues.careerPhaseLoadFailed && (
              <p role="alert" className="rounded-xl border border-line bg-surface2 px-4 py-3 text-[12.5px] leading-relaxed text-charcoal">
                いまの立場を読み込めませんでした。通信状況を確認して、ページを再読み込みしてください（この間、プロフィールは保存できません）。
              </p>
            )}
            {initialValues.careerPhaseSupported && (
              <>
                <CareerPhaseField defaultValue={initialValues.careerPhase} errors={state.fieldErrors} onPhaseChange={setCareerPhase} />
                <p className="text-[12px] leading-relaxed text-sub">この情報は現在サロン側には表示されません。</p>
              </>
            )}
            <TextField
              id="experienceYears"
              name="experienceYears"
              label="美容師経験年数（必須）"
              type="number"
              required
              placeholder="未経験の場合は 0"
              defaultValue={initialValues.experienceYears}
              errors={state.fieldErrors?.experienceYears}
            />
            <SelectField id="shampooStyle" name="shampooStyle" label="対応できるシャンプー台（必須）"
              placeholder="選択してください" options={[...SHAMPOO_OPTIONS]}
              defaultValue={initialValues.shampooStyle ?? ""} errors={state.fieldErrors?.shampooStyle} />

            <TextField
              id="currentPosition"
              name="currentPosition"
              label="現在の役職（任意）"
              required={false}
              defaultValue={initialValues.currentPosition}
              errors={state.fieldErrors?.currentPosition}
            />
            <SpecialtiesField
              options={SPECIALTY_OPTIONS}
              defaultValues={initialValues.specialties}
              errors={state.fieldErrors?.specialties}
              phase={careerPhase}
            />
            <SelectField
              id="employmentType"
              name="employmentType"
              label="現在の雇用形態"
              placeholder="選択してください"
              required={false}
              defaultValue={initialValues.employmentType}
              options={toOptions(EMPLOYMENT_TYPE_LABELS)}
              errors={state.fieldErrors?.employmentType}
            />
            <SnsLinksField defaultValues={initialValues.snsLinks} />
          </div>

          {/* ステップ3: 希望条件 */}
          <div className={step === 3 ? "space-y-4" : "hidden"}>
            <TextField
              id="desiredWorkLocation"
              name="desiredWorkLocation"
              label="希望勤務地（任意）"
              required={false}
              defaultValue={initialValues.desiredWorkLocation}
              errors={state.fieldErrors?.desiredWorkLocation}
            />
            <SelectField
              id="jobChangeIntent"
              name="jobChangeIntent"
              label="転職意欲"
              required={false}
              defaultValue={initialValues.jobChangeIntent}
              options={toOptions(JOB_CHANGE_INTENT_LABELS)}
              errors={state.fieldErrors?.jobChangeIntent}
            />
          </div>

          {/* ステップ4: 働き方・価値観 */}
          <div className={step === 4 ? "space-y-4" : "hidden"}>
            <ValuePrioritySelector
              name="valuePriorities"
              label="サロン選びで大切にしたいこと"
              options={VALUE_PRIORITY_OPTIONS}
              defaultValues={initialValues.valuePriorities}
              errors={state.fieldErrors?.valuePriorities}
            />
            <TextareaField
              id="bio"
              name="bio"
              label="自己紹介（任意）"
              defaultValue={initialValues.bio}
              maxLength={1000}
              errors={state.fieldErrors?.bio}
            />
            <VisibilityField defaultValue={initialValues.visibility} errors={state.fieldErrors?.visibility} />
            <p className="text-[12px] leading-relaxed text-sub">公開にすると、サービス内のスカウトを受け取れます。氏名・性別・年代は、公開にしてもサロンへ表示されません。</p>
            <p className="text-[12.5px] text-sub">入力内容は後からいつでも変更できます。</p>
          </div>
        </div>
      </fieldset>

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleBack}
          disabled={step === 1}
          className="text-[13px] font-semibold text-sub underline disabled:opacity-0"
        >
          戻る
        </button>

        {step < TOTAL_STEPS ? (
          <button
            type="button"
            onClick={handleNext}
            className="flex items-center justify-center rounded-full bg-ink px-8 py-3 text-[14px] font-semibold text-surface"
          >
            次へ
          </button>
        ) : (
          <button
            type="submit"
            disabled={isPending}
            aria-busy={isPending}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-ink px-6 py-4 text-[15px] font-semibold text-surface transition-opacity disabled:opacity-60"
          >
            {isPending ? "保存中..." : "プロフィールを保存して始める"}
          </button>
        )}
      </div>
    </form>
  );
}
