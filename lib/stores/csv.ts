import { SHAMPOO_OPTIONS } from "@/lib/profile/shampoo";
/**
 * 店舗の一括登録用CSVの読み取り（純粋関数。DBには触れない）。
 * 列: 店舗名・都道府県・市区町村・住所（任意）・規模（任意。1_5 / 6_15 / 16_30 / 31_plus、または「1〜5名」などの表示名）。
 * 見出し行は日本語・英語どちらでもよい。UTF-8（BOMあり・なし）、改行はCRLF/LF、ダブルクォートで囲んだ値（カンマ・改行・"" を含められる）に対応。
 * ★ここでは形式だけを見る。重複・都道府県の正しさ・既存店舗との重複はDBの preview_salon_stores が確認する（最終判断はDB）。
 */
export const MAX_STORE_ROWS = 500;
export type StoreRowInput = { store_name: string; prefecture: string; city: string; street_address: string; employee_size_code: string; shampoo_style?: string };
export type CsvParseResult = { rows: StoreRowInput[]; error: string | null; lineNumbers: number[] };

const HEADERS: Record<string, keyof StoreRowInput> = {
  "店舗名": "store_name", "サロン名": "store_name", "store_name": "store_name", "name": "store_name",
  "都道府県": "prefecture", "prefecture": "prefecture",
  "市区町村": "city", "city": "city",
  "シャンプー台": "shampoo_style", "shampoo_style": "shampoo_style",
  "住所": "street_address", "番地": "street_address", "street_address": "street_address", "address": "street_address",
  "規模": "employee_size_code", "従業員規模": "employee_size_code", "employee_size_code": "employee_size_code", "size": "employee_size_code",
};
const SIZE_LABELS: Record<string, string> = {
  "1〜5名": "1_5", "1~5名": "1_5", "1-5名": "1_5", "6〜15名": "6_15", "6~15名": "6_15", "6-15名": "6_15",
  "16〜30名": "16_30", "16~30名": "16_30", "16-30名": "16_30", "31名以上": "31_plus",
};

/** RFC4180風の分割。ダブルクォート内のカンマ・改行・"" を扱う。閉じていないクォートは null。 */
export function splitCsv(text: string): { cells: string[][]; lines: number[] } | null {
  const src = text.replace(/^﻿/, "");
  const cells: string[][] = []; const lines: number[] = [];
  let row: string[] = []; let cur = ""; let inQ = false; let line = 1; let rowLine = 1; let any = false;
  const endRow = () => { row.push(cur); cur = ""; if (row.length > 1 || row[0].trim() !== "") { cells.push(row); lines.push(rowLine); } row = []; any = false; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQ) {
      if (c === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else { if (c === "\n") line++; cur += c; }
      continue;
    }
    if (c === '"' && cur === "") { inQ = true; any = true; }
    else if (c === ",") { row.push(cur); cur = ""; any = true; }
    else if (c === "\r") { /* CRLF の CR は読み飛ばす */ }
    else if (c === "\n") { endRow(); line++; rowLine = line; }
    else { cur += c; any = true; }
  }
  if (inQ) return null;
  if (any || cur !== "" || row.length > 0) endRow();
  return { cells, lines };
}

export function parseStoreCsv(text: string): CsvParseResult {
  const fail = (error: string): CsvParseResult => ({ rows: [], error, lineNumbers: [] });
  const sp = splitCsv(text);
  if (!sp) return fail("CSVの引用符（\"）が閉じていません。");
  if (sp.cells.length === 0) return fail("CSVが空です。");
  const head = sp.cells[0].map((h) => HEADERS[h.trim().toLowerCase()] ?? HEADERS[h.trim()] ?? null);
  const need: (keyof StoreRowInput)[] = ["store_name", "prefecture", "city"];
  const missing = need.filter((k) => !head.includes(k));
  if (missing.length > 0) return fail("見出し行に「店舗名・都道府県・市区町村」の列が必要です。");
  if (new Set(head.filter(Boolean)).size !== head.filter(Boolean).length) return fail("見出し行に同じ列が重複しています。");
  const body = sp.cells.slice(1);
  if (body.length === 0) return fail("見出し行の下に店舗の行がありません。");
  if (body.length > MAX_STORE_ROWS) return fail(`一度に登録できるのは${MAX_STORE_ROWS}店舗までです（${body.length}行あります）。ファイルを分けてください。`);
  const rows: StoreRowInput[] = [];
  for (const cells of body) {
    const r: StoreRowInput = { store_name: "", prefecture: "", city: "", street_address: "", employee_size_code: "" };
    head.forEach((k, i) => { if (k) r[k] = (cells[i] ?? "").trim(); });
    r.employee_size_code = SIZE_LABELS[r.employee_size_code] ?? r.employee_size_code;
    if (r.shampoo_style) r.shampoo_style = SHAMPOO_OPTIONS.find(({ label }) => label === r.shampoo_style)?.value ?? r.shampoo_style;
    rows.push(r);
  }
  return { rows, error: null, lineNumbers: sp.lines.slice(1) };
}

export const ROW_ERROR_LABEL: Record<string, string> = {
  invalid_row: "行の形式が正しくありません", name_required: "店舗名が空です", name_too_long: "店舗名が長すぎます（100文字まで）",
  prefecture_invalid: "都道府県が正しくありません（例: 東京都）", city_required: "市区町村が空です", city_too_long: "市区町村が長すぎます（100文字まで）",
  street_too_long: "住所が長すぎます（200文字まで）", size_invalid: "規模が正しくありません（1_5 / 6_15 / 16_30 / 31_plus）",
  duplicate_in_file: "同じファイル内に同名の店舗があります", duplicate_existing: "この会社に同名の店舗が既にあります",
};
export const CSV_TEMPLATE = "店舗名,都道府県,市区町村,住所,規模,シャンプー台\nミモザ 渋谷店,東京都,渋谷区,神南1-1-1,6_15,サイド\nミモザ 梅田店,大阪府,大阪市北区,,,両方可\n";
