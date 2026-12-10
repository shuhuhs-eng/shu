/**
 * 見学・体験勤務の希望日時（0139）。美容師がスカウト返信・店舗詳細から送る候補。
 * 入力は datetime-local（"YYYY-MM-DDTHH:mm"）で、日本時間として扱う（端末のタイムゾーンに依存しない）。
 * 画面（送信前の確認）とServer Action（DBへ渡す前）の両方で同じ判定を使う。最終防衛はDB（_validate_visit_preferences）。
 */
export const VISIT_PREFERENCE_INITIAL_SLOTS = 3;
export const VISIT_PREFERENCE_MAX_SLOTS = 5;

export const VISIT_PREFERENCE_ERRORS = {
  empty: "希望日時を1件以上入力してください。",
  tooMany: `希望日時は${VISIT_PREFERENCE_MAX_SLOTS}件まで入力できます。`,
  invalid: "希望日時の形式を確認してください。",
  past: "希望日時は、現在より後の日時を入力してください。",
  duplicate: "同じ希望日時が重複しています。",
} as const;
/** DB側の検証で拒否されたとき（画面の判定をすり抜けた場合）の文言。 */
export const INVALID_VISIT_PREFERENCES = "重複しない将来の希望日時を、1件以上入力してください。";

export type VisitPreferenceResult = { ok: true; slots: string[] } | { ok: false; error: string };

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::00)?$/;
const JST_OFFSET_MS = 9 * 3600 * 1000;

/** "YYYY-MM-DDTHH:mm"（日本時間）→ 時刻（ms）。存在しない日付（2/30など）はnull。 */
function jstLocalToMs(value: string): number | null {
  const m = LOCAL_RE.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const utc = Date.UTC(y, mo - 1, d, h, mi) - JST_OFFSET_MS;
  const back = new Date(utc + JST_OFFSET_MS);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d || back.getUTCHours() !== h || back.getUTCMinutes() !== mi) return null;
  return utc;
}

/** 時刻（ISO文字列）→ datetime-local用の日本時間表記（運営画面で候補欄へ取り込むときに使う）。 */
export function isoToJstLocal(iso: string): string {
  return new Date(new Date(iso).getTime() + JST_OFFSET_MS).toISOString().slice(0, 16);
}

/**
 * 空欄を除いたうえで、1〜5件・将来・重複なし・実在する日時かを確認し、
 * DBへ渡す形（"YYYY-MM-DDTHH:mm:00+09:00"）に揃える。
 */
export function parseVisitPreferences(values: readonly string[], now: number = Date.now()): VisitPreferenceResult {
  const filled = values.map((v) => (typeof v === "string" ? v.trim() : "")).filter((v) => v.length > 0);
  if (filled.length === 0) return { ok: false, error: VISIT_PREFERENCE_ERRORS.empty };
  if (filled.length > VISIT_PREFERENCE_MAX_SLOTS) return { ok: false, error: VISIT_PREFERENCE_ERRORS.tooMany };
  const seen = new Set<number>();
  const slots: string[] = [];
  for (const v of filled) {
    const ms = jstLocalToMs(v);
    if (ms === null) return { ok: false, error: VISIT_PREFERENCE_ERRORS.invalid };
    if (ms <= now) return { ok: false, error: VISIT_PREFERENCE_ERRORS.past };
    if (seen.has(ms)) return { ok: false, error: VISIT_PREFERENCE_ERRORS.duplicate };
    seen.add(ms);
    slots.push(`${v.slice(0, 16)}:00+09:00`);
  }
  return { ok: true, slots };
}

/** DB（_validate_visit_preferences）が拒否したときのエラーか。 */
export function isInvalidVisitPreferencesError(e: { message?: string } | null | undefined): boolean {
  return /invalid visit preferences/i.test(e?.message ?? "");
}

const DB_REASON_MESSAGES: ReadonlyArray<[RegExp, string]> = [
  [/: duplicate slots/i, VISIT_PREFERENCE_ERRORS.duplicate],
  [/: slot not in future/i, VISIT_PREFERENCE_ERRORS.past],
  [/: too many slots/i, VISIT_PREFERENCE_ERRORS.tooMany],
  [/: no slots/i, VISIT_PREFERENCE_ERRORS.empty],
  [/: invalid slot/i, VISIT_PREFERENCE_ERRORS.invalid],
];
/** DBが拒否した理由（'invalid visit preferences: …'）→ 画面と同じ文言。理由が無い・不明なら汎用の文言。 */
export function visitPreferencesDbErrorMessage(e: { message?: string } | null | undefined): string {
  const message = e?.message ?? "";
  return DB_REASON_MESSAGES.find(([re]) => re.test(message))?.[1] ?? INVALID_VISIT_PREFERENCES;
}
