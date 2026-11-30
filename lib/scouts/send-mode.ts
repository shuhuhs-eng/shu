/**
 * スカウト送信方式の切替（責任者のみ）。DB: 0123（提案・未適用）の admin_scout_send_mode_status / _history / admin_scout_set_send_mode_v2。
 * 方式: legacy=従来方式（枠の数で判定）／ledger=台帳方式（台帳の残高で判定）／paused=一時停止（送信不可。再開すると停止前の方式に戻る）。
 * ★権限・拒否の最終判断はDB。ここは表示と入力の確認だけ。
 */
export type SendMode = "legacy" | "ledger" | "paused";
export const SEND_MODES: SendMode[] = ["legacy", "ledger", "paused"];
export const MODE_LABEL: Record<SendMode, string> = { legacy: "従来方式", ledger: "台帳方式", paused: "一時停止" };
export const MODE_DESC: Record<SendMode, string> = {
  legacy: "送信できる数を、これまでの月の無料枠＋追加枠で判定します。",
  ledger: "送信できる数を、スカウト台帳（無料分・購入分の残高）で判定します。送信と台帳の消費は同じ処理で行います。",
  paused: "すべてのスカウト送信を止めます。残高・履歴は動きません。再開すると、停止前の方式に戻ります。",
};
export const REASON_MAX = 200;

export type Snapshot = { ledger_entries: number; ledger_sum: number; ledger_paid_sum: number; ledger_free_sum: number; legacy_additional: number; legacy_free_limit: number; purchases: number; ledger_fp: string };
export type SendModeStatus = {
  mode: SendMode; resume_mode: "legacy" | "ledger" | null; effective_mode: "legacy" | "ledger"; epoch: number; changed_at: string | null; changed_by_email: string | null;
  snapshot: Snapshot; history_count: number; blockers: { consume_order_undecided: boolean; initial_grant_missing: boolean; cutover_blocked: boolean };
};
export type SendModeHistoryRow = { id: string; changed_at: string; changed_by_email: string | null; kind: "switch" | "pause" | "resume"; from_mode: SendMode; to_mode: SendMode; epoch_before: number; epoch_after: number; reason: string | null; via_screen: boolean; snapshot_before: Snapshot | null; snapshot_after: Snapshot };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const isMode = (v: unknown): v is SendMode => v === "legacy" || v === "ledger" || v === "paused";
export const isStatus = (v: unknown): v is SendModeStatus => isObj(v) && isMode(v.mode) && typeof v.epoch === "number" && isObj(v.snapshot) && isObj(v.blockers) && (v.effective_mode === "legacy" || v.effective_mode === "ledger");
export const isHistory = (v: unknown): v is SendModeHistoryRow[] => Array.isArray(v) && v.every((x) => isObj(x) && isMode(x.from_mode) && isMode(x.to_mode) && typeof x.id === "string");

/** 画面の「現在の方式」表示。一時停止中は、再開後の方式も併記する。 */
export function currentLabel(s: Pick<SendModeStatus, "mode" | "resume_mode">): string {
  return s.mode === "paused" ? `${MODE_LABEL.paused}（再開すると${s.resume_mode ? MODE_LABEL[s.resume_mode] : "—"}）` : MODE_LABEL[s.mode];
}
/** 選べる切替先（今と同じ方式は出さない。一時停止中は「再開」と、もう一方の方式への切替）。 */
export function targetsFrom(s: Pick<SendModeStatus, "mode" | "resume_mode">): SendMode[] {
  return SEND_MODES.filter((m) => m !== s.mode);
}
export type ChangeKind = "pause" | "resume" | "switch";
export function changeKind(s: Pick<SendModeStatus, "mode" | "resume_mode">, to: SendMode): ChangeKind {
  if (to === "paused") return "pause";
  if (s.mode === "paused" && s.resume_mode === to) return "resume";
  return "switch";
}
/** 確認画面に出す「何が起きるか」。データを動かす切替（従来⇄台帳）と、動かさない切替（停止・再開）を分けて書く。 */
export function effectLines(s: SendModeStatus, to: SendMode): string[] {
  const k = changeKind(s, to); const sn = s.snapshot; const out: string[] = [];
  if (k === "pause") return ["すべてのスカウト送信が止まります（美容師への送信は「一時停止中」と表示され、拒否されます）。", "台帳・無料枠・追加枠の残高と履歴は変わりません。", `再開すると${MODE_LABEL[s.effective_mode]}に戻ります。`];
  if (k === "resume") return [`スカウト送信が再開され、${MODE_LABEL[to as "legacy" | "ledger"]}で判定します。`, "残高と履歴は変わりません（停止中に動かしていないため）。"];
  const from = s.effective_mode;
  if (from === "legacy" && to === "ledger") {
    out.push(`旧追加枠の未使用分（現在 合計${sn.legacy_additional}通）を、購入分として台帳へ1回だけ移し、旧追加枠を0にします（二重に使えません）。`);
    out.push("無料分は台帳の初回付与・月次の仕組みに従います。既存の台帳の行は一切変更されません（追記のみ）。");
    if (s.epoch === 0) out.push("★初めての切替です。旧追加枠・購入履歴・確定前の購入が残っていると、DBが止めます（移行の方針が未確定のため）。");
  } else if (from === "ledger" && to === "legacy") {
    out.push(`台帳の購入分の残高（現在 合計${sn.ledger_paid_sum}通）を台帳から出し、旧追加枠へ設定します。台帳には「移し替え」の行が追記されます（既存の行は変更されません）。`);
    out.push("台帳方式の間に増えた無料分は、従来方式では月の無料枠の仕組みに戻ります。");
  }
  out.push("切替の前後で、台帳＋旧追加枠の合計は変わりません（変更履歴に前後の指紋が残ります）。");
  return out;
}
/** 切替できない条件（DBが止める条件を、押す前に見せる）。 */
export function blockers(s: SendModeStatus, to: SendMode): string[] {
  if (changeKind(s, to) !== "switch" || to !== "ledger") return [];
  const b: string[] = [];
  if (s.blockers.consume_order_undecided) b.push("消費の順序（無料分・購入分）が未決定です。");
  if (s.blockers.initial_grant_missing) b.push("初回付与の数が未設定です。");
  if (s.epoch === 0 && s.blockers.cutover_blocked) b.push("旧追加枠・購入履歴・確定前の購入が残っているため、初回の切替はできません。");
  return b;
}

export type SetForm = { to: SendMode; expectedMode: SendMode; expectedEpoch: number; reason: string; password: string };
/** フォームの値の形式確認（権限・状態の確認はDB）。 */
export function parseSetForm(f: { get(k: string): unknown }): { ok: true; value: SetForm } | { ok: false; error: string } {
  const to = f.get("to"), em = f.get("expectedMode"), ee = Number(f.get("expectedEpoch")), reason = typeof f.get("reason") === "string" ? (f.get("reason") as string).trim() : "", password = typeof f.get("password") === "string" ? (f.get("password") as string) : "";
  if (!isMode(to) || !isMode(em) || !Number.isInteger(ee) || ee < 0) return { ok: false, error: "入力内容が正しくありません。画面を開き直してください。" };
  if (reason.length < 1) return { ok: false, error: "変更の理由を入力してください。" };
  if (reason.length > REASON_MAX) return { ok: false, error: `理由は${REASON_MAX}文字以内で入力してください。` };
  if (password.length < 1) return { ok: false, error: "本人確認のため、パスワードを入力してください。" };
  return { ok: true, value: { to, expectedMode: em, expectedEpoch: ee, reason, password } };
}
export const SET_FAILED = "方式を変更できませんでした。しばらくしてから再度お試しください。";
export function mapSetError(message: string): string {
  if (/responsible only|insufficient permission/.test(message)) return "この操作は責任者のみ行えます。";
  if (/changed by someone else/.test(message)) return "他の操作で方式が変わっています。確認画面を開き直して、現在の状態をご確認ください。";
  if (/reason required/.test(message)) return "変更の理由を入力してください（200文字以内）。";
  if (/cutover blocked/.test(message)) return "旧追加枠・購入履歴・確定前の購入が残っているため、初回の切替はできません。何も変更されていません。";
  if (/consume order and initial grant/.test(message)) return "消費の順序と初回付与の数が決まるまで、台帳方式には切り替えられません。何も変更されていません。";
  return SET_FAILED;
}
