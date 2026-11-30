/**
 * 本部発行サロンの「パスワード設定メール」のリンク処理（純粋関数）。
 *
 * 背景: 以前は管理者のブラウザのセッション付きクライアントで resetPasswordForEmail を呼んでいたため、PKCE の
 * 検証子（code_verifier）が「発行した管理者のブラウザ」に残り、招待された本人が別の端末・ブラウザでリンクを開くと
 * /auth/callback?code= の交換が必ず失敗していた。
 * 現方式: サーバーが「セッションを持たない」クライアントでメールを依頼する。リンクの形は2通りを受け付ける。
 *  (A) 推奨・メールの自動スキャンに強い: {サイト}/auth/set-password?token_hash=...&type=recovery
 *      メールのテンプレートに {{ .TokenHash }} を入れた場合。リンクを開いただけ（スキャナの先読み）では何も消費せず、
 *      本人が確認ボタンを押したときに初めて verifyOtp で消費してセッションを作る。→ /update-password
 *  (B) 既定のテンプレートのまま: Supabase の確認URL（/auth/v1/verify?token=...）経由で
 *      {サイト}/auth/set-password#access_token=...&refresh_token=... に届く。★この確認URLは、メールの自動スキャン
 *      （Safe Links 等）が先に開くと、その時点でトークンが使用済みになる（このアプリのボタンより前に消費される）。
 *      スキャンされない宛先では動くが、スキャンされる宛先では失敗しうるため、本番は (A) のテンプレート設定を前提にする。
 */
export const INVITE_SET_PASSWORD_PATH = "/auth/set-password";
export const INVITE_NEXT_PATH = "/update-password";
const TOKEN_RE = /^[A-Za-z0-9._~+/=-]{10,4096}$/;
const TYPES = ["recovery", "invite", "magiclink"] as const;

export type InviteHash =
  | { ok: true; accessToken: string; refreshToken: string }
  | { ok: false; reason: "empty" | "error" | "malformed" | "wrong_type" };

export function parseInviteHash(hash: string): InviteHash {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return { ok: false, reason: "empty" };
  const p = new URLSearchParams(raw);
  if (p.get("error") || p.get("error_code") || p.get("error_description")) return { ok: false, reason: "error" };
  const at = p.get("access_token"), rt = p.get("refresh_token"), ty = p.get("type");
  if (!at || !rt || !TOKEN_RE.test(at) || !TOKEN_RE.test(rt)) return { ok: false, reason: "malformed" };
  if (!ty || !(TYPES as readonly string[]).includes(ty)) return { ok: false, reason: "wrong_type" };
  return { ok: true, accessToken: at, refreshToken: rt };
}

export function inviteLinkRedirect(siteUrl: string): string {
  return `${siteUrl.replace(/\/+$/, "")}${INVITE_SET_PASSWORD_PATH}`;
}

export const INVITE_LINK_ERROR = "このリンクは使えません（期限切れ、使用済み、または途中で切れています）。本部に、パスワード設定メールの再送を依頼してください。";

const HASH_RE = /^[A-Za-z0-9._-]{16,256}$/;
export type InviteQuery = { ok: true; tokenHash: string; type: "recovery" | "invite" } | { ok: false };
/** (A) のクエリ（?token_hash=…&type=recovery）。形式が違えば何も認証APIへ渡さない。 */
export function parseInviteQuery(search: string): InviteQuery {
  const p = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const t = p.get("token_hash"), ty = p.get("type");
  if (!t || !HASH_RE.test(t) || (ty !== "recovery" && ty !== "invite")) return { ok: false };
  return { ok: true, tokenHash: t, type: ty };
}
