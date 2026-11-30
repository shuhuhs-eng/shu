/**
 * サロンのカード必須化 ON/OFF（責任者のみ）。DB: 0124（提案・未適用）の admin_salon_card_required_status / admin_salon_card_required_set。
 * ★切替の本体・権限・変更履歴はDB（DB側の既存の課金設定の変更関数と変更履歴）。ここは表示と入力の形式確認だけ。
 * ★採用料の自動請求（auto_charge_enabled）は、この画面から変更できない（表示のみ）。
 */
export type CardRequiredChange = { id: number; changed_at: string; changed_by_email: string | null; old_value: string | null; new_value: string | null; note: string | null };
export type CardRequiredStatus = {
  required: boolean; auto_charge_enabled: string; orgs_total: number; orgs_ready: number; orgs_missing: number; members_blocked: number; missing_without_registrar: number;
  missing_sample: { name: string; members: number }[]; pending_checkouts: number; changes: CardRequiredChange[];
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const isCardStatus = (v: unknown): v is CardRequiredStatus => isObj(v) && typeof v.required === "boolean" && typeof v.orgs_missing === "number" && typeof v.orgs_total === "number" && Array.isArray(v.missing_sample) && Array.isArray(v.changes);
export const REASON_MAX = 200;
export const stateLabel = (required: boolean) => (required ? "ON（カード登録が必須）" : "OFF（カード登録は任意）");

/** 確認画面に出す「何が起きるか」。ONはカード未登録の会社の業務が止まる。OFFは止まっていた業務が戻る。 */
export function effectLines(s: CardRequiredStatus, to: boolean): string[] {
  if (to) {
    const out = [`カード未登録の ${s.orgs_missing}社（所属 ${s.members_blocked}名）は、スカウト・メッセージ・店舗プロフィールの保存など、サロンの業務ができなくなります（カード登録・請求先・契約の画面は使えます）。`,
      `カード登録済みの ${s.orgs_ready}社は、これまでどおり使えます。`, "新しく追加する店舗・会社も、カード登録が済むまで業務はできません。"];
    if (s.missing_without_registrar > 0) out.push(`★カードを登録できる人（オーナー／管理者）がいない会社が ${s.missing_without_registrar}社あります。この会社は自分で解除できないため、運営の個別対応が必要です。`);
    if (s.pending_checkouts > 0) out.push(`確定前のStripe決済が ${s.pending_checkouts}件あります（カード登録の反映が遅れる場合があります）。`);
    return out;
  }
  return ["カード未登録の会社も、サロンの業務ができるようになります（止まっていた業務が戻ります）。", "すでに登録されたカード情報・請求の情報は変わりません。"];
}
export type CardForm = { to: boolean; expectedRequired: boolean; expectedMissing: number; reason: string; password: string; ackImpact: boolean };
export function parseCardForm(f: { get(k: string): unknown }): { ok: true; value: CardForm } | { ok: false; error: string } {
  const to = f.get("to"), er = f.get("expectedRequired"), em = Number(f.get("expectedMissing"));
  const reason = typeof f.get("reason") === "string" ? (f.get("reason") as string).trim() : "", password = typeof f.get("password") === "string" ? (f.get("password") as string) : "";
  if ((to !== "on" && to !== "off") || (er !== "true" && er !== "false") || !Number.isInteger(em) || em < 0) return { ok: false, error: "入力内容が正しくありません。画面を開き直してください。" };
  if (reason.length < 1) return { ok: false, error: "変更の理由を入力してください。" };
  if (reason.length > REASON_MAX) return { ok: false, error: `理由は${REASON_MAX}文字以内で入力してください。` };
  if (to === "on" && f.get("ackImpact") !== "yes") return { ok: false, error: "影響を確認したことにチェックを入れてください。" };
  if (password.length < 1) return { ok: false, error: "本人確認のため、パスワードを入力してください。" };
  return { ok: true, value: { to: to === "on", expectedRequired: er === "true", expectedMissing: em, reason, password, ackImpact: f.get("ackImpact") === "yes" } };
}
export const CARD_SET_FAILED = "設定を変更できませんでした。しばらくしてから再度お試しください。";
export function mapCardError(message: string): string {
  if (/responsible only|insufficient permission/.test(message)) return "この操作は責任者のみ行えます。";
  if (/changed by someone else/.test(message)) return "他の操作で設定が変わっています。画面を開き直して、現在の状態をご確認ください。";
  if (/card impact changed/.test(message)) return "確認後にカード未登録の会社の数が変わりました。画面を開き直して、影響をもう一度ご確認ください。何も変更されていません。";
  if (/reason required/.test(message)) return "変更の理由を入力してください（200文字以内）。";
  return CARD_SET_FAILED;
}
