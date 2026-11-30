/**
 * 採用契約（入社意思確認・内定・請求予定）・スカウト台帳・採用料の自動請求ジョブの機能フラグ（サーバー側のみ・既定オフ）。
 * DB草案 0109・0110（提案・未適用）が前提。適用（レビュー・承認後）より前に有効にしない。
 * ★自動請求はこのフラグとは別で、DBの設定 auto_charge_enabled（既定 false）と未決定事項が揃うまで動かない。
 * ★有効を表す値は '1' だけ（画面・サーバー処理・請求ジョブで共通。'true' など他の値はすべてオフ）。判定はこのファイルの flagEnabled だけで行う。
 */
export const flagEnabled = (v: string | undefined): boolean => v === "1";
export function hireBillingEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.HIRE_BILLING_ENABLED); }
export function scoutLedgerEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.SCOUT_LEDGER_ENABLED); }

/** 本部によるサロンアカウント発行（0117・提案・未適用）。メール送信・認証アカウント作成を伴うため、既定オフ。有効を表す値は '1' だけ。 */
export function salonAccountIssueEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.SALON_ACCOUNT_ISSUE_ENABLED); }
/** 見学・体験料／採用料の手動請求・入金管理（0118・提案・未適用）。既定オフ。採用料の自動請求（HIRE_BILLING_ENABLED・auto_charge_enabled）とは別。 */
export function manualBillingEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.MANUAL_BILLING_ENABLED); }

/** 会社の複数店舗登録（0122・提案・未適用）。既定オフ。有効を表す値は '1' だけ。店舗数の上限・追加料金は設けない。 */
export function multiStoreRegistrationEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.MULTI_STORE_REGISTRATION_ENABLED); }

/** カード必須化のON/OFF管理画面（0124・提案・未適用）。既定オフ。有効を表す値は '1' だけ。採用料の自動請求（auto_charge_enabled）はこの画面からは変更できない。 */
export function cardRequiredControlEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.CARD_REQUIRED_CONTROL_ENABLED); }

/** 会社名・店舗名の変更（サロン側は申請のみ→運営が承認。0126・提案・未適用）。既定オフ。有効を表す値は '1' だけ。オフの間は従来の画面のまま。 */
export function nameChangeControlEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.NAME_CHANGE_CONTROL_ENABLED); }
/** 店舗ごとの掲載／掲載停止・全店舗の一括停止（0126・提案・未適用）。既定オフ。有効を表す値は '1' だけ。 */
export function storeListingControlEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.STORE_LISTING_CONTROL_ENABLED); }

/** 規約・プライバシーポリシーの本文編集（下書き・プレビュー・公開。責任者のみ。0127・提案・未適用）。既定オフ。有効を表す値は '1' だけ。オフの間は従来の /admin/legal のまま。 */
export function legalEditorEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.LEGAL_EDITOR_ENABLED); }

/** 法人の利用停止・再開／完全削除の操作画面（運営責任者のみ。0130・提案・未適用）。既定オフ。有効を表す値は '1' だけ。停止そのものの強制はDB（フラグとは無関係）。 */
export function orgLifecycleControlEnabled(env: Record<string, string | undefined> = process.env): boolean { return flagEnabled(env.ORG_LIFECYCLE_CONTROL_ENABLED); }
