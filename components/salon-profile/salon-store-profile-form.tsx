"use client";

import { SHAMPOO_OPTIONS } from "@/lib/profile/shampoo";
import Link from "next/link";
import { startTransition, useActionState, useRef, useState, useEffect, type FormEvent } from "react";
import { saveSalonStoreProfileAction } from "@/lib/salon/store-actions";
import { initialAuthActionState } from "@/lib/auth/types";
import { SalonVisibilityField } from "@/components/salon-profile/salon-visibility-field";
import { FormErrorBanner, FormSuccessBanner } from "@/components/auth/form-messages";
import { TextField } from "@/components/auth/text-field";
import { SelectField } from "@/components/profile/select-field";
import { TextareaField } from "@/components/profile/textarea-field";
import { PREFECTURES } from "@/lib/validation/profile-options";
import type { SalonVisibilityChoice } from "@/lib/salon/store-visibility";
import { StoreIntroField } from "@/components/salon-profile/store-intro-field";
import { DiagnosisRequiredNotice } from "@/components/salon/diagnosis-required-notice";
import { DIAGNOSIS_LABEL, diagnosisPath } from "@/lib/salon/store-diagnosis";
import { missingForPublish, publishMissingMessage } from "@/lib/salon/store-publish";
import { STORE_INTRO_MAX } from "@/lib/validation/salon-store-profile";

export type SalonStoreProfileFormInitialValues = {
  salonName: string;
  prefecture: string;
  city: string;
  streetAddress: string;
  /** 以前の「店舗のカルチャー・文化」欄の文章（読み取り専用。削除しない。公開表示は introUnified で切り替わる） */
  legacyCulture: string;
  /** 保存時に画面が読み込んでいた店舗紹介の版。他の画面での更新を上書きしないための照合に使う（未保存の店舗は null） */
  introRevision: number | null;
  /** 「統合済み」（旧文化欄の公開表示を止める印）か */
  introUnified: boolean;
  employeeSizeCode: string;
  shampooStyle?: string;
  targetSpecialties: string[];
  bio: string;
  hotpepperUrl: string;
  visibility: SalonVisibilityChoice;
};

type Props = {
  storeId: string;
  initialValues: SalonStoreProfileFormInitialValues;
  employeeSizeOptions: Array<{ code: string; label: string }>;
  /** 店舗名を読み取り専用にする（名称変更は申請→運営承認。機能フラグ）。表示する名称は店舗の登録名。 */
  nameLocked?: { name: string; requestHref: string } | null;
  /** サロン診断（文化・タイプ診断）が完了しているか。false=未完了（公開できない）／null=確認できない（画面では止めず、DBが判定）。 */
  diagnosisReady?: boolean | null;
};

/**
 * 店舗単位プロフィールフォーム（法人・複数店舗対応 Phase 3B）。
 *
 * ★既存components/salon-profile/salon-profile-form.tsxとは意図的に分けた
 * 別コンポーネント（既存Formの変更・共通化は行っていない）。理由:
 * 既存Formはサロンロゴ(AvatarUploader)・サロン写真(SalonPhotoUploader)・
 * 外部リンク(SalonLinksEditor)を含み、いずれもuser_id(auth.uid())を直接の
 * 所有キーとする既存機能（0014/0015）と強く結合している。これらは
 * salon_store_profilesに対応する列を持たず、Phase 3Bの対象外のため、
 * 既存Formへstore_idを後付けして無理に共通化するのではなく、店舗編集に
 * 必要な項目のみを持つ専用フォームとして新設した。
 */
export function SalonStoreProfileForm({ storeId, initialValues, employeeSizeOptions, nameLocked = null, diagnosisReady = null }: Props) {
  const [state, formAction, isPending] = useActionState(
    saveSalonStoreProfileAction.bind(null, storeId),
    initialAuthActionState,
  );
  const submittingRef = useRef(false);
  const [clientMissing, setClientMissing] = useState<Array<{ key: string; label: string }>>([]);
  // 成功メッセージを消した（再編集を始めた）時点の state。同じ state の成功メッセージは再表示しない。
  const [dismissedFor, setDismissedFor] = useState<unknown>(null);

  // 送信が終わったら、二重送信のガードを外す。
  useEffect(() => {
    if (!isPending) submittingRef.current = false;
  }, [isPending, state]);

  // <form action> ではなく onSubmit から直接送る。<form action> は完了後に入力欄を初期値へ戻す（React 19）ため、
  // 保存に失敗したときに入力内容が消え、成功したときも画面の値が保存した値と食い違うことがある。
  // ここでは入力欄に触れない。保存に成功すると、再取得した保存済みの値でフィールドを作り直す（下の key）。
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isPending || submittingRef.current) return; // 二重送信の防止
    const formData = new FormData(e.currentTarget);
    // 公開で保存するときは、足りない項目名をその場で示す（サーバー側でも同じ確認をする）。非公開なら途中まででも保存できる。
    const miss = missingForPublish({
      salonName: nameLocked ? nameLocked.name : String(formData.get("salonName") ?? ""),
      prefecture: String(formData.get("prefecture") ?? ""), city: String(formData.get("city") ?? ""),
      streetAddress: String(formData.get("streetAddress") ?? ""), employeeSizeCode: String(formData.get("employeeSizeCode") ?? ""),
      bio: String(formData.get("bio") ?? ""), visibility: String(formData.get("visibility") ?? ""),
    }, { diagnosisReady });
    if (miss.length > 0) { setClientMissing(miss); return; }
    setClientMissing([]);
    submittingRef.current = true;
    startTransition(() => {
      formAction(formData);
    });
  }
  const dismissSuccess = () => {
    if (clientMissing.length > 0) setClientMissing([]);
    if (state.success) setDismissedFor(state);
  };
  // 保存中は成功も失敗も出さない。成功は、実際の保存成功のあとだけ。
  const successMessage = !isPending && state.success && dismissedFor !== state ? state.success : undefined;
  const errorMessage = isPending ? undefined : state.error;
  const fieldsKey = JSON.stringify(initialValues);
  const [overLimit, setOverLimit] = useState(false);

  return (
    <form onSubmit={handleSubmit} onChange={dismissSuccess} onInput={dismissSuccess} className="space-y-8">
      <FormErrorBanner message={clientMissing.length > 0 ? publishMissingMessage(clientMissing) : errorMessage} />
      {(clientMissing.some((m) => m.key === "diagnosis") || (errorMessage ?? "").includes(DIAGNOSIS_LABEL)) && (
        <Link href={diagnosisPath(storeId)} data-testid="diagnosis-link" className="-mt-4 inline-flex min-h-[44px] items-center text-[13px] font-semibold text-ink underline">サロン診断へ進む ›</Link>
      )}
      <FormSuccessBanner message={successMessage} />

      <fieldset disabled={isPending} key={fieldsKey} className="contents m-0 border-0 p-0">
        <div className="space-y-8">
          <section className="space-y-4">
            <h2 className="eyebrow">店舗プロフィール</h2>
            {nameLocked ? (
              <div>
                <p className="text-[13px] font-semibold text-ink">店舗名（屋号）【必須】</p>
                <p className="mt-1 rounded-xl border border-line bg-surface2 px-4 py-3 text-[14px] text-ink" data-testid="store-name-readonly">{nameLocked.name}</p>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-sub">店舗名はここでは変更できません。変更する場合は <Link href={nameLocked.requestHref} className="font-semibold underline">名称変更を申請</Link> してください（運営の承認後に変更されます）。</p>
              </div>
            ) : (
              <TextField
                id="salonName"
                name="salonName"
                label="店舗名（屋号）【必須】"
                defaultValue={initialValues.salonName}
                errors={state.fieldErrors?.salonName}
              />
            )}
            <SelectField
              id="prefecture"
              name="prefecture"
              label="都道府県【必須】"
              placeholder="選択してください"
              defaultValue={initialValues.prefecture}
              options={PREFECTURES.map((p) => ({ value: p, label: p }))}
              errors={state.fieldErrors?.prefecture}
            />
            <TextField
              id="city"
              name="city"
              label="市区町村【必須】"
              required={false}
              defaultValue={initialValues.city}
              errors={state.fieldErrors?.city}
            />
            <TextField
              id="streetAddress"
              name="streetAddress"
              label="番地・建物名【必須】"
              required={false}
              defaultValue={initialValues.streetAddress}
              errors={state.fieldErrors?.streetAddress}
            />
            <SelectField
              id="employeeSizeCode"
              name="employeeSizeCode"
              label="従業員数（規模）【必須】"
              placeholder="選択してください"
              required={false}
              defaultValue={initialValues.employeeSizeCode}
              options={employeeSizeOptions.map((e) => ({ value: e.code, label: e.label }))}
              errors={state.fieldErrors?.employeeSizeCode}
            />
            <SelectField id="shampooStyle" name="shampooStyle" label="シャンプー台（必須）"
              placeholder="選択してください" options={[...SHAMPOO_OPTIONS]}
              defaultValue={initialValues.shampooStyle ?? ""} errors={state.fieldErrors?.shampooStyle} />
            <TextField
              id="hotpepperUrl"
              name="hotpepperUrl"
              label="HOTPEPPER Beauty URL（任意）"
              required={false}
              defaultValue={initialValues.hotpepperUrl}
              errors={state.fieldErrors?.hotpepperUrl}
            />
            <StoreIntroField
              defaultBio={initialValues.bio}
              legacyCulture={initialValues.legacyCulture}
              unified={initialValues.introUnified}
              max={STORE_INTRO_MAX}
              errors={state.fieldErrors?.bio}
              onOverChange={setOverLimit}
            />
            {initialValues.introRevision != null && <input type="hidden" name="expectedRevision" value={initialValues.introRevision} />}
          </section>

          <section className="space-y-4">
            <h2 className="eyebrow">公開範囲</h2>
            <p className="text-[12px] leading-relaxed text-sub">公開するには【必須】の5項目と「店舗紹介（掲載時必須）」の計6項目の入力と、{DIAGNOSIS_LABEL}の完了が必要です。非公開のままなら、途中まででも保存できます。</p>
            {diagnosisReady === false && <DiagnosisRequiredNotice storeId={storeId} purpose="both" />}
            <SalonVisibilityField defaultValue={initialValues.visibility} errors={state.fieldErrors?.visibility} />
          </section>
        </div>
      </fieldset>

      <button
        type="submit"
        disabled={isPending || overLimit}
        aria-busy={isPending}
        className="flex w-full items-center justify-center gap-2 rounded-full bg-ink px-6 py-4 text-[15px] font-semibold text-surface transition-opacity disabled:opacity-60"
      >
        {isPending ? "保存中..." : "変更を保存"}
      </button>

      <Link href={`/salon/stores/${storeId}`} className="block text-center text-[13px] text-sub underline">
        店舗ワークスペースへ戻る
      </Link>
    </form>
  );
}
