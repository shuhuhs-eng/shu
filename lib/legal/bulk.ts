import type { DraftBody, DraftSection } from "./draft";

/**
 * 全文一括入力（貼り付けた全文を、題名・前文・条（見出し＋本文）に自動で分割する）。画面の補助だけ。保存・公開の確認は従来どおり。
 *
 * 分割のルール（上から順に）:
 *  1. 見出しの行 … 「第1条（目的）」「第1条 目的」「第2条の2（…）」、なければ「1. 目的」「1、目的」「１．目的」、なければ「# 見出し」
 *     （条の見出しが1つでもあれば、「1.」で始まる行は項番号として本文に残す）。見出しは短い行（60文字以内・句点で終わらない）。
 *  2. 最初の見出しより前 … 1行目が短ければ題名、残りは前文。
 *  3. 本文 … 空行で段落を分ける。行頭が「・●○■」などの行は箇条書き、「(1)」「①」で始まる行も箇条書き（番号は残す）。
 *     「1.」「2.」の項番号は段落のまま残す。途中で折り返された行は前の段落につなぐ。
 *  注意: データの形が「段落→箇条書き」のため、箇条書きは各条の段落のあとにまとめて表示される。
 */
export type BulkParsed = { title: string | null; lead: string | null; sections: DraftSection[]; warnings: string[] };

const KANJI = "〇一二三四五六七八九十百千";
const NUM = `[0-9０-９${KANJI}]+`;
const ARTICLE = new RegExp(`^第\\s*${NUM}\\s*条(?:\\s*の\\s*${NUM})*`);
const NUMBERED = /^([0-9０-９]{1,3})\s*[.．、)）]\s*(\S.*)$/;
const BULLET = /^\s*[・●○■□▪◆◇\-－–•]\s*(\S.*)$/;
const SUBNUM = /^\s*((?:[（(][0-9０-９]{1,3}[）)])|[①-⑳㉑-㉟])\s*(\S.*)$/;
const MAX_HEADING = 60;

const norm = (t: string) => t.replace(/\r\n?/g, "\n").replace(/ /g, " ").replace(/[ \t　]+$/gm, "");
const looksLikeHeading = (s: string) => s.length >= 1 && s.length <= MAX_HEADING && !/[。．]$/.test(s);

type Line = { kind: "blank" } | { kind: "heading"; heading: string; rest: string } | { kind: "text"; text: string };

function classify(raw: string, mode: "article" | "numbered" | "hash" | "none"): Line {
  const s = raw.trim();
  if (s === "") return { kind: "blank" };
  if (mode === "article") {
    const m = ARTICLE.exec(s);
    if (m) {
      const rest = s.slice(m[0].length).trim();
      if (looksLikeHeading(s)) return { kind: "heading", heading: s, rest: "" };
      // 「第1条 本サービスは…。」のように見出しと本文が同じ行: 見出しは「第1条」だけ、本文は残り
      const paren = /^[（(][^）)]{1,40}[）)]/.exec(rest);
      if (paren) return { kind: "heading", heading: `${m[0].replace(/\s+/g, "")}${paren[0]}`, rest: rest.slice(paren[0].length).trim() };
      return { kind: "heading", heading: m[0].replace(/\s+/g, ""), rest };
    }
  } else if (mode === "numbered") {
    const m = NUMBERED.exec(s);
    if (m && looksLikeHeading(m[2])) return { kind: "heading", heading: `${m[1].normalize("NFKC")}. ${m[2].trim()}`, rest: "" };
  } else if (mode === "hash") {
    const m = /^#{1,6}\s+(\S.*)$/.exec(s);
    if (m) return { kind: "heading", heading: m[1].trim(), rest: "" };
  }
  return { kind: "text", text: s };
}

function detectMode(lines: string[]): "article" | "numbered" | "hash" | "none" {
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  if (nonEmpty.some((l) => ARTICLE.test(l))) return "article";
  if (nonEmpty.some((l) => /^#{1,6}\s+\S/.test(l))) return "hash";
  const numbered = nonEmpty.filter((l) => { const m = NUMBERED.exec(l); return m !== null && looksLikeHeading(m[2]); });
  return numbered.length >= 2 ? "numbered" : "none";
}

/** 1つの条の本文（行の並び）を、段落と箇条書きに分ける。 */
function parseBody(lines: string[]): { paragraphs: string[]; items: string[] } {
  const paragraphs: string[] = [], items: string[] = [];
  let cur: { type: "p" | "i"; text: string } | null = null;
  const flush = () => { if (cur && cur.text.trim()) (cur.type === "p" ? paragraphs : items).push(cur.text.trim()); cur = null; };
  for (const raw of lines) {
    const s = raw.trim();
    if (s === "") { flush(); continue; }
    const b = BULLET.exec(s), sub = SUBNUM.exec(s), num = NUMBERED.exec(s);
    if (b) { flush(); cur = { type: "i", text: b[1] }; }
    else if (sub) { flush(); cur = { type: "i", text: `${sub[1]} ${sub[2]}` }; }
    else if (num) { flush(); cur = { type: "p", text: `${num[1].normalize("NFKC")}. ${num[2]}` }; }
    else if (cur) cur.text += s;                       // 折り返された行は前の段落・項目につなぐ
    else cur = { type: "p", text: s };
  }
  flush();
  return { paragraphs, items };
}

export function parseFullText(input: string): BulkParsed {
  const text = norm(input).trim();
  const warnings: string[] = [];
  if (text === "") return { title: null, lead: null, sections: [], warnings: ["全文が入力されていません。"] };
  const rawLines = text.split("\n");
  const mode = detectMode(rawLines);
  const pre: string[] = [];
  const secs: { heading: string; lines: string[] }[] = [];
  let curSec: { heading: string; lines: string[] } | null = null;
  for (const raw of rawLines) {
    const c = classify(raw, mode);
    if (c.kind === "heading") { curSec = { heading: c.heading, lines: c.rest ? [c.rest] : [] }; secs.push(curSec); }
    else if (curSec) curSec.lines.push(c.kind === "blank" ? "" : c.text);
    else pre.push(c.kind === "blank" ? "" : c.text);
  }
  // 題名・前文（最初の見出しより前）
  let title: string | null = null, lead: string | null = null;
  const preLines = [...pre]; while (preLines.length && preLines[0] === "") preLines.shift();
  if (preLines.length) {
    const first = preLines[0];
    if (secs.length > 0 && looksLikeHeading(first) && first.length <= 50) { title = first; preLines.shift(); }
    const p = parseBody(preLines);
    const leadText = [...p.paragraphs, ...p.items].join("\n\n");
    lead = leadText || null;
  }
  const sections: DraftSection[] = secs.map((s) => ({ heading: s.heading, ...parseBody(s.lines) }));
  if (secs.length === 0) {
    // 見出しが見つからない: 全体を1つの項目にして、見出しの入力を促す
    const p = parseBody(rawLines);
    warnings.push("条番号・見出しが見つかりませんでした。全体を1つの項目にしました。見出しを入力するか、「第1条（目的）」のような見出し行を付けてください。");
    return { title: null, lead: null, sections: [{ heading: "本文", ...p }], warnings };
  }
  if (mode === "numbered") warnings.push("「1. 見出し」の形を見出しとして分割しました。条番号（第1条…）がある場合は、そちらを優先します。");
  if (mode === "hash") warnings.push("「# 見出し」の行を見出しとして分割しました。");
  const empty = sections.filter((s) => s.paragraphs.length === 0 && s.items.length === 0).map((s) => s.heading);
  if (empty.length) warnings.push(`本文が空の見出しがあります：${empty.slice(0, 5).join("、")}${empty.length > 5 ? " ほか" : ""}`);
  if (sections.some((s) => s.items.length > 0)) warnings.push("箇条書きは、各条の段落のあとにまとめて表示されます。");
  if (title === null && secs.length > 0) warnings.push("題名の行が見つからなかったため、題名は現在の内容のままです。");
  return { title, lead, sections, warnings };
}

/** 現在の内容を全文テキストにする（貼り付け→分割と往復できる形。見出しが「第1条（…）」の形なら元に戻る）。 */
export function bodyToFullText(b: DraftBody): string {
  const blocks = [b.title, b.lead];
  for (const s of b.sections) blocks.push([s.heading, [...s.paragraphs].join("\n\n"), s.items.map((i) => `・${i}`).join("\n")].filter((x) => x !== "").join("\n\n"));
  return blocks.filter((x) => x.trim() !== "").join("\n\n");
}
