import { z } from "zod";
import { isRegistrationPlan, REGISTRATION_PLANS } from "@/lib/billing/scout-credit-rules";

/**
 * 本部によるサロンアカウントの発行（DB 0117 案）。依存は引数で渡す（試験では偽物、本番ではサーバー側の実物）。
 * 順序: 発行の記録(begin) → 認証アカウント作成 → ID記録(attach) → パスワード設定メールの送信。
 *  ・同じ requestId で何度でも再実行できる（記録済みなら続きから）。
 *  ・★登録料の決済は行わない（本部が直接徴収）。区分は、会社が作られたときに初回スカウト件数（通常10・キャンペーン5）の根拠として記録される。
 *  ・★実際の認証アカウント作成・メール送信は、実物の依存（サーバー側）を渡したときだけ。試験では偽物。
 */
export type RpcFn = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>;
export type IssueDeps = {
  rpc: RpcFn;
  auth: {
    createUser(email: string, meta: Record<string, unknown>, appMeta: Record<string, unknown>): Promise<{ id: string }>; deleteUser(id: string): Promise<void>; isUnused(id: string): Promise<boolean>;
    /** メールアドレスで既存の認証アカウントを探す（作成の途中で止まった場合の引き継ぎ用）。発行の印（app_metadata）も返す。 */
    findByEmail(email: string): Promise<{ id: string; requestId: string | null } | null>;
  };
  mailer: { sendSetPassword(email: string, captchaToken?: string): Promise<void> };
};
/** requestId: 実際に使った発行の記録ID（入力訂正で引き継いだ場合は元のID）。superseded: 訂正前の発行の取消が済んだ。retryAfterSec: 再試行できるまでの目安（秒）。 */
export type IssueResult = { ok: boolean; message: string; settled?: boolean; requestId?: string; superseded?: boolean; retryAfterSec?: number };

/** アカウント作成の失敗の種類（メール重複は引き継ぎ判定に使う）。 */
export class CreateUserError extends Error { constructor(readonly kind: "exists" | "rate_limit" | "server" | "other", readonly code: string | null = null, readonly status: number | null = null) { super(`create_user_${kind}`); } }

/** パスワード設定メールの送信失敗（Supabase Auth の応答を分類したもの。メールアドレス・トークンは含めない）。 */
export type MailFailure = { kind: "captcha" | "rate_limit" | "cooldown" | "invalid" | "smtp" | "other"; code: string | null; status: number | null; retryAfterSec: number | null };
export class MailError extends Error { constructor(readonly failure: MailFailure) { super(`mail_${failure.kind}`); } }
export function classifyMailError(e: { code?: string | null; status?: number | null; message?: string | null }): MailFailure {
  const code = e.code ?? null, status = e.status ?? null, msg = e.message ?? "";
  const m = /after\s+(\d+)\s+seconds?/i.exec(msg);
  const retryAfterSec = m ? Number(m[1]) : null;
  const base = { code, status, retryAfterSec };
  if (code === "captcha_failed" || /captcha/i.test(msg)) return { kind: "captcha", ...base };
  if (code === "over_email_send_rate_limit" || /email rate limit/i.test(msg)) return { kind: "rate_limit", ...base, retryAfterSec: retryAfterSec ?? 3600 };
  if (retryAfterSec !== null || /for security purposes/i.test(msg) || code === "over_request_rate_limit" || status === 429) return { kind: "cooldown", ...base, retryAfterSec: retryAfterSec ?? 60 };
  if (code === "email_address_invalid" || code === "validation_failed" || /invalid.*email|email.*invalid/i.test(msg)) return { kind: "invalid", ...base };
  if (/error sending|smtp|unexpected_failure/i.test(msg) || (status !== null && status >= 500)) return { kind: "smtp", ...base };
  return { kind: "other", ...base };
}
const waitText = (sec: number) => (sec >= 3600 ? "約1時間後" : sec >= 120 ? `約${Math.ceil(sec / 60)}分後` : `約${Math.max(1, Math.ceil(sec))}秒後`);
/** 画面に出す日本語の原因と、再試行できる時間。 */
export function mailFailureMessage(f: MailFailure): string {
  switch (f.kind) {
    case "captcha": return "ロボットでないことの確認（CAPTCHA）が通らず、メールを送れませんでした。確認の表示が完了してから、もう一度お試しください（確認は1回ごとに使い切りです）。";
    case "rate_limit": return `メール送信の上限（Supabaseの送信回数制限）に達しています。${waitText(f.retryAfterSec ?? 3600)}に再送できます。頻繁に発生する場合は、SupabaseのSMTP設定（独自SMTP）と送信上限を確認してください。`;
    case "cooldown": return `同じ宛先への連続送信は制限されています。${waitText(f.retryAfterSec ?? 60)}にもう一度お試しください。`;
    case "invalid": return "メールアドレスの形式が受け付けられませんでした。入力を訂正して、もう一度実行してください。";
    case "smtp": return "メールサーバー（SMTP）への送信に失敗しました。数分おいて再送してください。続く場合は、SupabaseのSMTP設定を確認してください。";
    default: return `メールを送れませんでした（原因を特定できません${f.code ? `：コード ${f.code}` : ""}）。時間をおいて再送してください。`;
  }
}
/** 認証サービスが5xx（多くは、アカウント作成時のDBトリガーの失敗＝『Database error creating new user』）を返したとき。何も作られておらず、記録だけが残っている。 */
export function createServerErrorMessage(e: CreateUserError): string {
  return `認証サービスがアカウント作成時にエラーを返しました（状態 ${e.status ?? "不明"}${e.code ? `／コード ${e.code}` : ""}）。アカウントは作られておらず、発行の記録だけが残っています（重複や二重付与は起きません）。原因を取り除いてから「続きから再開」を押してください。主な原因は、アカウント作成時のDB処理（トリガー）の失敗です（Postgresログに salon registration is by invitation only／hint: salon_signup_guard があれば、サロン登録ガードが拒否しています。DBの修正 0131 の適用状況を確認してください）。Supabaseのダッシュボードの Logs（Auth／Postgres）で、直前のエラー（例: salon registration is by invitation only）を確認してください。`;
}
const mailFailureOf = (e: unknown): MailFailure => (e instanceof MailError ? e.failure : { kind: "other", code: null, status: null, retryAfterSec: null });

const schema = z.object({
  requestId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email().max(254),
  displayName: z.string().trim().min(1).max(100),
  plan: z.string().refine(isRegistrationPlan),
  captchaToken: z.string().max(2048).optional(),
  supersedes: z.string().uuid().optional(),
});
const asObj = (d: unknown): Record<string, unknown> => (typeof d === "object" && d !== null && !Array.isArray(d) ? (d as Record<string, unknown>) : {});

export function issueErrorMessage(m: string | undefined): string {
  const s = m ?? "";
  if (s.includes("already exists for this email")) return "このメールアドレスのアカウントは既にあります。発行できません。";
  if (s.includes("open issuance already exists")) return "このメールアドレスは、発行の手続き中です。一覧から再送または取消をしてください。";
  if (s.includes("different content")) return "同じ操作の内容が変わっています。画面を更新してやり直してください。";
  if (s.includes("responsible only") || s.includes("insufficient permission")) return "この操作は責任者のみ行えます。";
  if (s.includes("invalid email")) return "メールアドレスを正しく入力してください。";
  if (s.includes("already linked")) return "会社の登録が済んでいるため、取り消せません。";
  if (s.includes("issuance is not pending")) return "この発行は既にアカウント作成済み、または取り消されています。一覧で状態を確認してください。";
  if (s.includes("issuance not found")) return "対象の発行の記録が見つかりません。";
  if (s.includes("invalid salon name")) return "サロン名は1〜100文字で入力してください。";
  if (s.includes("issuance was cancelled")) return "この発行は取り消されています。新しく発行してください。";
  if (s.includes("account does not match") || s.includes("different account")) return "作成済みのアカウントが発行の記録と一致しません。運営の技術担当に確認してください。";
  if (s.includes("unknown registration class")) return "登録区分が正しくありません。";
  return "処理を完了できませんでした。時間をおいて、もう一度お試しください。";
}

type Row = Record<string, unknown>;
async function listRows(d: IssueDeps): Promise<{ rows: Row[] } | { error: string }> {
  const l = await d.rpc("admin_salon_issuances_list", { p_limit: 200 });
  if (l.error) return { error: issueErrorMessage(l.error.message) };
  return { rows: (Array.isArray(l.data) ? l.data : []).map(asObj) };
}
const isOpen = (r: Row) => r.status === "pending" || r.status === "issued";
/** 訂正前の発行を取り消す（未使用の認証アカウントがあれば削除）。対象が無い（まだ記録されていない）ときは何もしない。 */
async function supersede(d: IssueDeps, oldId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const r = await cancelIssuance(d, { requestId: oldId, reason: "入力の訂正のため、新しい内容で発行し直し" });
  if (r.ok || /issuance not found|見つかりません/.test(r.message)) return { ok: true };
  return { ok: false, message: `訂正前の発行を取り消せませんでした。${r.message}` };
}

export async function issueSalonAccount(d: IssueDeps, raw: { requestId: unknown; email: unknown; displayName: unknown; plan: unknown; captchaToken?: unknown; supersedes?: unknown }): Promise<IssueResult> {
  const p = schema.safeParse(raw);
  if (!p.success) return { ok: false, message: "メールアドレス・サロン名（100文字まで）・登録区分を正しく入力してください。" };
  const { email, displayName, plan, captchaToken, supersedes } = p.data;
  let requestId = p.data.requestId;
  const label = REGISTRATION_PLANS[plan as keyof typeof REGISTRATION_PLANS].label;
  let superseded = false;
  try {
    // ① 入力の訂正: 直前の（未完了の）発行を先に取り消す。誤ったアドレスに作ったアカウントを残さない（誤送信の防止）。
    if (supersedes && supersedes !== requestId) {
      const x = await supersede(d, supersedes);
      if (!x.ok) return { ok: false, message: x.message, requestId };
      superseded = true;
    }
    // ② 発行の記録（同じIDなら続きから）
    let b = await d.rpc("admin_salon_issue_begin", { p_request_id: requestId, p_email: email, p_display_name: displayName, p_plan: plan });
    if (b.error && (b.error.message ?? "").includes("open issuance already exists")) {
      // 同じメールの未完了の発行がある。内容が同じなら引き継ぎ、違う（訂正）なら取り消して新しい内容で作り直す。
      const l = await listRows(d); if ("error" in l) return { ok: false, message: l.error, requestId };
      const open = l.rows.find((r) => isOpen(r) && r.email === email);
      if (open && typeof open.request_id === "string") {
        if (open.display_name === displayName && open.plan_code === plan) requestId = open.request_id;
        else { const x = await supersede(d, open.request_id); if (!x.ok) return { ok: false, message: x.message, requestId }; superseded = true; }
        b = await d.rpc("admin_salon_issue_begin", { p_request_id: requestId, p_email: email, p_display_name: displayName, p_plan: plan });
      }
    }
    if (b.error) return { ok: false, message: issueErrorMessage(b.error.message), requestId, superseded };
    const status = String(asObj(b.data).status ?? "");
    if (status === "cancelled") return { ok: false, message: "この発行は取り消されています。新しく発行してください。", settled: true, requestId, superseded };
    if (status === "linked") return { ok: true, message: "既に会社の登録まで完了しています。", settled: true, requestId, superseded };
    let created: string | null = null, resumed = false;
    if (status === "pending") {
      // ③ 認証アカウント。作成の途中で止まっていた（アカウントはあるが記録前）場合は、同じ発行の印があるものだけ引き継ぐ（再作成・重複はしない）。
      let userId: string | null = null;
      // 2回目以降の実行（記録はあるが未完了）: 作成の途中で止まったアカウントが残っていないかを先に確認し、あれば引き継ぐ（作り直さない）。
      if (asObj(b.data).repeated === true) {
        const f0 = await d.auth.findByEmail(email);
        if (f0) {
          if (f0.requestId !== requestId) return { ok: false, message: "このメールアドレスのアカウントは既にあります（この発行で作ったものではありません）。発行できません。", requestId, superseded };
          userId = f0.id; resumed = true;
        }
      }
      // 登録ガード（0120/0131）用の、この発行だけの使い切りトークン。★認証サービスは app_metadata を INSERT の後に書くため、INSERT時点で届く user_metadata に入れる。
      // トークンはDBに保存された乱数で、責任者の操作（このサーバー）だけが取得できる。サイトの一般の新規登録からは知り得ない。0131 未適用のDBでは取得できず、トークンなしで続行する（ガードが閉じていればDBが拒否する）。
      let issueToken: string | undefined;
      if (userId === null) {
        const t = await d.rpc("admin_salon_issue_create_token", { p_request_id: requestId });
        const tk = asObj(t.data).token;
        if (!t.error && typeof tk === "string") issueToken = tk;
        else if (t.error && !/could not find the function|does not exist|PGRST202|42883/i.test(`${t.error.message ?? ""}`)) return { ok: false, message: issueErrorMessage(t.error.message), requestId, superseded };
      }
      for (let attempt = 0; userId === null; attempt++) {
        try {
          userId = (await d.auth.createUser(email, { role: "salon", display_name: displayName, issue_request_id: requestId, ...(issueToken ? { issue_token: issueToken } : {}) }, { salon_issue_request_id: requestId })).id;   // app_metadata は本人が書けない。DBのサロン登録ガード（0120）が照合する
          created = userId;
        } catch (e) {
          if (!(e instanceof CreateUserError)) throw e;
          if (e.kind === "server" && attempt === 0) { await new Promise((r) => setTimeout(r, 800)); continue; }   // 一時的な不調なら1回だけやり直す（作成は全か無かなので重複しない）
          if (e.kind === "rate_limit") return { ok: false, message: "アカウントの作成が混み合っています。1分ほどおいて、もう一度実行してください（記録は残っているので続きから再開できます）。", requestId, superseded, retryAfterSec: 60 };
          if (e.kind === "server") return { ok: false, requestId, superseded, message: createServerErrorMessage(e) };
          if (e.kind !== "exists") return { ok: false, message: "認証アカウントを作成できませんでした。時間をおいて、もう一度実行してください（記録は残っているので続きから再開できます）。", requestId, superseded };
          const found = await d.auth.findByEmail(email);
          if (!found || found.requestId !== requestId) return { ok: false, message: "このメールアドレスのアカウントは既にあります（この発行で作ったものではありません）。発行できません。", requestId, superseded };
          userId = found.id; resumed = true;
        }
      }
      const a = await d.rpc("admin_salon_issue_attach", { p_request_id: requestId, p_auth_user_id: userId });
      if (a.error) {
        // 記録できなかった、今回作った未使用のアカウントだけを片付ける（誰にも通知していない）。引き継いだものは消さない。片付けに失敗しても、次の再実行でDBの状態から続けられる。
        if (created) { try { await d.auth.deleteUser(created); } catch { /* 手動確認 */ } }
        return { ok: false, message: issueErrorMessage(a.error.message), requestId, superseded };
      }
    }
    // ④ メール。失敗してもアカウントは残す。再実行・再送はメールだけを送る（アカウントは作り直さない）。
    try { await d.mailer.sendSetPassword(email, captchaToken); } catch (e) {
      const f = mailFailureOf(e);
      console.error("[salon-issue] mail failed", { kind: f.kind, code: f.code, status: f.status });
      return { ok: false, settled: false, requestId, superseded, retryAfterSec: f.retryAfterSec ?? undefined, message: `アカウントは発行済みです（再作成は不要です）。ただし、パスワード設定のメールは送れていません。${mailFailureMessage(f)}（${label}）` };
    }
    return { ok: true, settled: true, requestId, superseded, message: `${label}として発行しました。${email} にパスワード設定のメールを送りました。登録料は本部が直接徴収します（この画面では決済しません）。${created && !resumed ? "" : "（続きの手続きを完了しました）"}` };
  } catch (e) {
    console.error("[salon-issue] failed", { name: e instanceof Error ? e.name : null });
    return { ok: false, message: issueErrorMessage(e instanceof Error ? e.message : undefined), requestId, superseded };
  }
}

/** 発行の途中で止まったものを、記録済みの内容のまま続きから実行する（入力し直し不要）。 */
export async function resumeIssuance(d: IssueDeps, requestId: unknown, captchaToken?: string): Promise<IssueResult> {
  const id = z.string().uuid().safeParse(requestId);
  if (!id.success) return { ok: false, message: "対象を確認できませんでした。" };
  try {
    const l = await listRows(d); if ("error" in l) return { ok: false, message: l.error };
    const row = l.rows.find((r) => r.request_id === id.data);
    if (!row || !isOpen(row)) return { ok: false, message: "続きを実行できる状態ではありません（手続き中・発行済みのものだけ）。" };
    return issueSalonAccount(d, { requestId: id.data, email: row.email, displayName: row.display_name, plan: row.plan_code, captchaToken });
  } catch (e) { return { ok: false, message: issueErrorMessage(e instanceof Error ? e.message : undefined) }; }
}

/** パスワード設定メールの再送（メールだけ。アカウントは作り直さない）。宛先は画面の入力ではなく、DBの発行の記録（責任者だけが読める一覧）から取る。 */
export async function resendSetPassword(d: IssueDeps, requestId: unknown, captchaToken?: string): Promise<IssueResult> {
  const id = z.string().uuid().safeParse(requestId);
  if (!id.success) return { ok: false, message: "対象を確認できませんでした。" };
  try {
    const l = await listRows(d); if ("error" in l) return { ok: false, message: l.error };
    const row = l.rows.find((r) => r.request_id === id.data);
    if (!row || row.status !== "issued" || typeof row.email !== "string") return { ok: false, message: "再送できる状態ではありません（発行済み・会社の登録前のものだけ）。" };
    try { await d.mailer.sendSetPassword(row.email, captchaToken); } catch (e) {
      const f = mailFailureOf(e);
      console.error("[salon-issue] resend failed", { kind: f.kind, code: f.code, status: f.status });
      return { ok: false, retryAfterSec: f.retryAfterSec ?? undefined, message: `メールを再送できませんでした。${mailFailureMessage(f)}` };
    }
    return { ok: true, message: `${row.email} にパスワード設定のメールを再送しました。` };
  } catch (e) { return { ok: false, message: issueErrorMessage(e instanceof Error ? e.message : undefined) }; }
}

/** 取消。会社の登録前だけ。未使用（一度もログインしていない）の認証アカウントだけを削除する。 */
export async function cancelIssuance(d: IssueDeps, raw: { requestId: unknown; reason: unknown }): Promise<IssueResult> {
  const id = z.string().uuid().safeParse(raw.requestId), reason = z.string().trim().min(1).max(500).safeParse(raw.reason);
  if (!id.success || !reason.success) return { ok: false, message: "取消の理由を入力してください。" };
  try {
    const c = await d.rpc("admin_salon_issue_cancel", { p_request_id: id.data, p_reason: reason.data });
    if (c.error) return { ok: false, message: issueErrorMessage(c.error.message) };
    const uid = asObj(c.data).auth_user_id;
    if (typeof uid === "string" && !asObj(c.data).repeated) {
      let removed = false;
      try { if (await d.auth.isUnused(uid)) { await d.auth.deleteUser(uid); removed = true; } } catch { /* 手動確認 */ }
      return { ok: true, message: removed ? "発行を取り消し、未使用のアカウントを削除しました。" : "発行を取り消しました。アカウントは使用済みの可能性があるため削除していません（確認してください）。" };
    }
    return { ok: true, message: "発行を取り消しました。" };
  } catch (e) { return { ok: false, message: issueErrorMessage(e instanceof Error ? e.message : undefined) }; }
}
