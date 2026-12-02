/**
 * 美容師×サロンの双方向メッセージ（0134）で、画面とサーバーが共有する純粋な部品。
 * ★送信ID（request id）は「フォームを描画した時点で1つ作り、成功を確認するまで同じ値」を使う。
 *   DBが (送信者, 送信ID) で重複を防ぐので、二重クリック・再送でもメッセージは1件。
 * ★メッセージは無料。スカウト残高・台帳・請求には一切関係しない。
 */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export const CONV_BODY_MAX = 2000;
export const REPORT_DETAIL_MAX = 500;

export type ConvSide = "stylist" | "salon";

export type ConversationRow = {
  conversation_id: string;
  store_id?: string;
  store_name?: string;
  stylist_public_name?: string;
  status: "open" | "closed" | "stopped";
  last_message_at: string | null;
  last_message_side: ConvSide | null;
  last_preview: string | null;
  unread: boolean;
  can_send: boolean;
};

export type ConversationHeader = {
  conversation_id: string;
  side: ConvSide | "salon_viewer";
  store_id: string;
  store_name: string;
  stylist_public_name: string;
  status: "open" | "closed" | "stopped";
  can_send: boolean;
  read_only: boolean;
  origin: "scout" | "interest";
  is_blocked_by_me: boolean | null;
};

export type ConversationMessage = {
  message_id: string;
  seq: number;
  sender_side: ConvSide;
  body: string | null;
  hidden: boolean;
  contact_warning: boolean;
  created_at: string;
  mine: boolean;
};

export const REPORT_REASONS = [
  { value: "spam", label: "迷惑な勧誘・宣伝" },
  { value: "harassment", label: "嫌がらせ・不快な内容" },
  { value: "solicitation", label: "不適切な誘い（外部への誘導など）" },
  { value: "fraud", label: "詐欺・なりすましの疑い" },
  { value: "other", label: "その他" },
] as const;
export const REPORT_REASON_LABEL: Record<string, string> = Object.fromEntries(REPORT_REASONS.map((r) => [r.value, r.label]));

export const CONV_STATUS_LABEL: Record<string, string> = { open: "やり取り中", closed: "終了", stopped: "運営により停止" };

export const CONTACT_WARNING_TEXT =
  "本文に電話番号・メールアドレス・SNSのIDやURLなどの連絡先が含まれているようです。連絡先の交換は、相手を十分に確認したうえで、ご自身の判断で行ってください。このまま送信しますか？";

export type TextResult = { ok: true; value: string } | { ok: false; error: string };
/** 本文の前後の空白を除き、空・長すぎを弾く（DBと同じ基準）。 */
export function parseConversationBody(raw: unknown): TextResult {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (v.length === 0) return { ok: false, error: "メッセージを入力してください。" };
  if (v.length > CONV_BODY_MAX) return { ok: false, error: `メッセージは${CONV_BODY_MAX}文字以内で入力してください。` };
  return { ok: true, value: v };
}

export const UNKNOWN_RESULT_MESSAGE =
  "結果を確認できませんでした。入力内容は残っています。通信を確認して、もう一度送信してください（二重に送られることはありません）。";

/** DBの例外文言を利用者向けの日本語へ。内部の詳細は出さない。ブロック・権限の理由は相手に明かさない。 */
export function mapConversationError(message: string | null | undefined): string {
  const m = String(message ?? "");
  if (m.includes("conv_rate_limited")) return "短時間に送れるメッセージの上限（1時間30件）に達しました。しばらくしてからお試しください。";
  if (m.includes("conv_room_limited")) return "この会話で1日に送れるメッセージの上限に達しました。明日以降にお試しください。";
  if (m.includes("conv_noreply_limit")) return "相手から返信があるまでに送れるメッセージは、1日3件までです。返信をお待ちください。";
  if (m.includes("conv_duplicate_body")) return "同じ内容を続けて送ることはできません。";
  if (m.includes("conv_bulk_body")) return "同じ内容を多くの相手へ送ることはできません。内容を見直してください。";
  if (m.includes("conv_invalid_body")) return `メッセージは1〜${CONV_BODY_MAX}文字で入力してください。`;
  if (m.includes("conv_stopped")) return "この会話は運営により停止されています。";
  if (m.includes("conv_read_only")) return "閲覧のみの権限のため、送信できません。";
  if (m.includes("conv_unavailable") || m.includes("conv_org_suspended") || m.includes("recruiting is paused")) return "現在、この会話には送信できません。";
  if (m.includes("conv_not_startable")) return "この相手とは、まだメッセージを始められません（美容師からのスカウトへの前向きな返信、または見学・体験入店の希望が必要です）。";
  if (m.includes("conv_not_found") || m.includes("login required")) return "会話が見つかりません。";
  if (m.includes("conv_report_not_open")) return "この通報は対応済み、または見つかりません。";
  if (m.includes("invalid reason")) return "通報の理由を選んでください。";
  if (m.includes("detail too long") || m.includes("note too long")) return `内容は${REPORT_DETAIL_MAX}文字以内で入力してください。`;
  if (m.includes("forbidden")) return "この操作を行う権限がありません。";
  return "処理を完了できませんでした。しばらくしてからもう一度お試しください。";
}

/** 会話画面の経路（通知・一覧・開始後の移動で共通）。 */
export const stylistConversationPath = (id: string) => `/stylist/conversations/${id}`;
export const salonConversationPath = (storeId: string, id: string) => `/salon/stores/${storeId}/conversations/${id}`;

/** 0135: 直接メッセージの停止の案内（会話画面の下部に表示）。 */
export const DIRECT_MESSAGING_STOPPED_NOTE = "直接のメッセージは停止しました。これは過去の履歴です（閲覧のみ）。見学・体験入店・面接のご連絡や日程調整は、運営が間に入って行います。";
/** 0135: 開始・送信を試みたときの案内（サーバー処理が返す）。 */
export const DIRECT_MESSAGING_STOPPED_MESSAGE = "直接のメッセージは停止しました。ご連絡や日程調整は、運営が間に入って行います。";
