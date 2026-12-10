"use client";

import { VISIT_PREFERENCE_MAX_SLOTS } from "@/lib/interests/visit-preferences";

/**
 * 見学・体験勤務の希望日時の入力欄（0139）。スカウト返信と店舗詳細の両方で同じ部品を使う。
 * はじめは3枠（親が初期値を渡す）、最大5枠。空欄は送信時に除外する。入力は日本時間として扱う。
 */
export function VisitPreferenceFields({ values, onChange, disabled, error }: {
  values: string[];
  onChange: (values: string[]) => void;
  disabled: boolean;
  error?: string | null;
}) {
  return (
    <fieldset disabled={disabled} className="mt-3 space-y-2 rounded-xl border border-line bg-surface2 p-3" data-testid="visit-preference-fields">
      <legend className="px-1 text-[12.5px] font-semibold text-ink">希望日時（日本時間）</legend>
      <p className="text-[11.5px] leading-relaxed text-sub">
        1件以上入力してください（最大{VISIT_PREFERENCE_MAX_SLOTS}件・空欄は送信されません）。運営が確認して、サロンと日程を調整します。
      </p>
      {values.map((value, index) => (
        <label key={index} className="block text-[12px] text-charcoal">
          第{index + 1}希望
          <input
            type="datetime-local"
            value={value}
            onChange={(e) => onChange(values.map((prev, i) => (i === index ? e.target.value : prev)))}
            className="mt-1 block min-h-[44px] w-full min-w-0 rounded-lg border border-line bg-surface px-2 text-[16px]"
          />
        </label>
      ))}
      {values.length < VISIT_PREFERENCE_MAX_SLOTS && (
        <button type="button" onClick={() => onChange([...values, ""])} className="min-h-[44px] text-[12px] font-semibold text-ink underline">
          希望日時を追加する
        </button>
      )}
      {error && <p role="alert" className="text-[12px] text-[#8A2E2E]">{error}</p>}
    </fieldset>
  );
}
