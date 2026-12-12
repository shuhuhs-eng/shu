/** 店舗側の履歴画面で使う表示用ヘルパー（サーバーのタイムゾーンに依存しないよう日本時間で表示する）。 */
export function formatJstDateTime(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const SCOUT_READ_LABELS: Record<string, string> = {
  unread: "未読",
  read: "既読",
};
