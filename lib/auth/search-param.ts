/** ページの searchParams の値（文字列・配列・未指定）を1つの文字列にする。配列は先頭、未指定は空文字。 */
export function firstSearchParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
