/** スタッフに開く画面の一覧（入口・表示）。権限の本体ではなく、画面の出し分けと対応表の根拠。各画面は requireAdminOperator、操作はDBの is_admin_operator() が確認する。 */
export const STAFF_MENU = [
  { href: "/admin/visit-requests", label: "見学・体験入店・面接の受付", lead: "受付・サロンへの連絡・日程調整・日時の確定と連絡・実施の確認" },
  { href: "/admin/offer-messages", label: "オファーの補足確認", lead: "サロンの補足メッセージの確認・修正・承認・差し戻し" },
  { href: "/admin/interests", label: "直接希望", lead: "直接の希望の一覧の確認（読み取りのみ）" },
  { href: "/admin/messages", label: "連絡", lead: "既存のやり取りの確認・返信・状態の変更" },
  { href: "/admin/conversation-reports", label: "メッセージの通報", lead: "通報された会話の確認・非表示・停止（閲覧と対応は監査に記録）" },
  { href: "/admin/interviews", label: "面接・進捗", lead: "面接の予定と進捗の確認（読み取りのみ）" },
  { href: "/admin/culture-readiness", label: "診断の状況", lead: "店舗の診断の状況の確認（読み取りのみ）" },
  { href: "/admin/manual", label: "運営マニュアル", lead: "運営の手順書（読み取りのみ）" },
] as const;
