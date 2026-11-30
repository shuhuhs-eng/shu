"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { inviteLinkRedirect } from "@/lib/auth/invite-link";
import { getSiteUrl } from "@/lib/site-url";
import { salonAccountIssueEnabled } from "@/lib/billing/hire-flags";
import { isBotProtectionBypassed, CAPTCHA_REQUIRED_MESSAGE } from "@/lib/security/bot-protection";
import { cancelIssuance, classifyMailError, CreateUserError, issueSalonAccount, MailError, resendSetPassword, resumeIssuance, type IssueDeps, type IssueResult, type RpcFn } from "@/lib/admin/salon-issue";

/** 本部によるサロンアカウント発行の操作。SALON_ACCOUNT_ISSUE_ENABLED=1 のときだけ動く（既定オフ）。権限は各RPCが責任者のみで再確認する。 */
const OFF: IssueResult = { ok: false, message: "この機能はまだ有効になっていません。" };
async function deps(): Promise<IssueDeps> {
  const supabase = await createClient();
  const admin = createServiceClient().auth.admin;
  return {
    rpc: ((n, a) => (supabase as unknown as { rpc: RpcFn }).rpc(n, a)) as RpcFn,
    auth: {
      async createUser(email, meta, appMeta) {
        const { data, error } = await admin.createUser({ email, email_confirm: true, user_metadata: meta, app_metadata: appMeta });
        if (error || !data.user) {
          const code = (error as { code?: string } | null)?.code ?? null, status = (error as { status?: number } | null)?.status ?? null;
          console.error("[salon-issue] createUser failed", { code, status });
          throw new CreateUserError(code === "email_exists" || code === "user_already_exists" || /already (been )?registered/i.test(error?.message ?? "") ? "exists" : status === 429 || code === "over_request_rate_limit" ? "rate_limit" : status !== null && status >= 500 ? "server" : "other", code, status);
        }
        return { id: data.user.id };
      },
      // 作成の途中で止まったアカウントの引き継ぎ用（まれな経路）。メールが一致し、かつ「この発行の印」が付いたものだけを返す。
      async findByEmail(email) {
        for (let page = 1; page <= 20; page++) {
          const { data, error } = await admin.listUsers({ page, perPage: 1000 });
          if (error) return null;
          const u = data.users.find((x) => (x.email ?? "").toLowerCase() === email);
          if (u) { const r = (u.app_metadata as Record<string, unknown> | undefined)?.salon_issue_request_id; return { id: u.id, requestId: typeof r === "string" ? r : null }; }
          if (data.users.length < 1000) return null;
        }
        return null;
      },
      async deleteUser(id) { const { error } = await admin.deleteUser(id); if (error) throw new Error("auth_delete_failed"); },
      async isUnused(id) { const { data, error } = await admin.getUserById(id); if (error || !data.user) return false; return !data.user.last_sign_in_at; },
    },
    // 管理者のブラウザのセッション・Cookieは使わない（PKCEの検証子が管理者側に残り、本人のリンクが失敗していた）。
    // セッションを持たない implicit 方式のクライアントで依頼し、リンクは /auth/set-password#... で届く。
    mailer: { async sendSetPassword(email, captchaToken) {
      const stateless = createStatelessClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const { error } = await stateless.auth.resetPasswordForEmail(email, { redirectTo: inviteLinkRedirect(getSiteUrl()), captchaToken });
      if (error) throw new MailError(classifyMailError(error));
    } },
  };
}
/** ★本番のSupabaseはAuth CAPTCHAが有効。パスワード設定メールの依頼にも Turnstile のトークンが必要（検証はSupabase側。トークンは1回限り）。
 *   トークンが無い送信は、何も始める前に止める（途中まで進んでメールだけ失敗する、を避ける）。開発の明示フラグがあるときだけ省略できる。 */
function captchaOf(t: unknown): { ok: true; token: string | undefined } | { ok: false } {
  const v = typeof t === "string" ? t.trim() : "";
  if (v && v.length <= 2048) return { ok: true, token: v };
  return isBotProtectionBypassed() ? { ok: true, token: undefined } : { ok: false };
}
const NO_CAPTCHA: IssueResult = { ok: false, message: CAPTCHA_REQUIRED_MESSAGE };
export async function issueSalonAccountAction(input: { requestId: string; email: string; displayName: string; plan: string; captchaToken?: string; supersedes?: string }): Promise<IssueResult> {
  if (!salonAccountIssueEnabled()) return OFF;
  const c = captchaOf(input.captchaToken); if (!c.ok) return NO_CAPTCHA;
  const r = await issueSalonAccount(await deps(), { ...input, captchaToken: c.token }); revalidatePath("/admin/salons/issue"); return r;
}
export async function resumeIssuanceAction(input: { requestId: string; captchaToken?: string }): Promise<IssueResult> {
  if (!salonAccountIssueEnabled()) return OFF;
  const c = captchaOf(input.captchaToken); if (!c.ok) return NO_CAPTCHA;
  const r = await resumeIssuance(await deps(), input.requestId, c.token); revalidatePath("/admin/salons/issue"); return r;
}
export async function resendSetPasswordAction(input: { requestId: string; captchaToken?: string }): Promise<IssueResult> {
  if (!salonAccountIssueEnabled()) return OFF;
  const c = captchaOf(input.captchaToken); if (!c.ok) return NO_CAPTCHA;
  return resendSetPassword(await deps(), input.requestId, c.token);
}
export async function cancelIssuanceAction(input: { requestId: string; reason: string }): Promise<IssueResult> {
  if (!salonAccountIssueEnabled()) return OFF;
  const r = await cancelIssuance(await deps(), input); revalidatePath("/admin/salons/issue"); return r;
}
