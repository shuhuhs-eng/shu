import type { LegalDocument } from "./documents";
import type { LegalOperatorInfo } from "./config";
import type { LegalSnapshot } from "./snapshot";

/**
 * 規約・プライバシーポリシーの本文の下書き（責任者が画面で編集する）。DB: 0127（提案・未適用）。
 * ★ここは形式確認・整形・差分の要約・エラー文言だけ。権限・同時編集の照合・公開済みの版の不変性・再同意はDB（既存の 0047）。
 */
export type DraftSection = { heading: string; paragraphs: string[]; items: string[] };
export type DraftBody = { title: string; lead: string; sections: DraftSection[] };
export const LIMITS = { title: 100, lead: 5000, sections: 80, heading: 200, paragraphs: 60, paragraph: 5000, items: 60, item: 2000, version: 40 } as const;

/** 画面の入力（段落は空行で区切る・項目は1行ずつ）→ 保存する形。空の段落・項目は取り除く。 */
export function textToList(text: string, mode: "paragraphs" | "items"): string[] {
  const parts = mode === "paragraphs" ? text.replace(/\r\n?/g, "\n").split(/\n\s*\n/) : text.replace(/\r\n?/g, "\n").split("\n");
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}
export const listToText = (list: string[], mode: "paragraphs" | "items"): string => list.join(mode === "paragraphs" ? "\n\n" : "\n");

export function validateDraft(b: DraftBody): string | null {
  if (b.title.trim().length < 1 || b.title.trim().length > LIMITS.title) return `題名は1〜${LIMITS.title}文字で入力してください。`;
  if (b.lead.trim().length < 1 || b.lead.trim().length > LIMITS.lead) return `前文は1〜${LIMITS.lead}文字で入力してください。`;
  if (b.sections.length < 1 || b.sections.length > LIMITS.sections) return `条文は1〜${LIMITS.sections}件にしてください。`;
  for (const [i, s] of b.sections.entries()) {
    const n = i + 1;
    if (s.heading.trim().length < 1 || s.heading.trim().length > LIMITS.heading) return `第${n}項目の見出しは1〜${LIMITS.heading}文字で入力してください。`;
    if (s.paragraphs.length > LIMITS.paragraphs || s.items.length > LIMITS.items) return `第${n}項目の段落・箇条書きが多すぎます。`;
    if (s.paragraphs.some((p) => p.length > LIMITS.paragraph) || s.items.some((p) => p.length > LIMITS.item)) return `第${n}項目に長すぎる段落・箇条書きがあります。`;
    if (s.paragraphs.length === 0 && s.items.length === 0) return `第${n}項目（${s.heading.trim()}）の本文が空です。`;
  }
  return null;
}
export const normalizeBody = (b: DraftBody): DraftBody => ({ title: b.title.trim(), lead: b.lead.trim(), sections: b.sections.map((s) => ({ heading: s.heading.trim(), paragraphs: s.paragraphs.map((p) => p.trim()).filter(Boolean), items: s.items.map((p) => p.trim()).filter(Boolean) })) });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
export function parseBody(v: unknown): DraftBody | null {
  if (!isObj(v) || typeof v.title !== "string" || typeof v.lead !== "string" || !Array.isArray(v.sections)) return null;
  const sections: DraftSection[] = [];
  for (const s of v.sections) { if (!isObj(s) || typeof s.heading !== "string" || !strs(s.paragraphs) || !strs(s.items ?? [])) return null; sections.push({ heading: s.heading, paragraphs: s.paragraphs, items: (s.items ?? []) as string[] }); }
  return { title: v.title, lead: v.lead, sections };
}
export type DraftRow = { exists: true; body: DraftBody; revision: number; base_version: string | null; updated_at: string; updated_by_email: string | null } | { exists: false };
export function parseDraftRow(v: unknown): DraftRow | null {
  if (!isObj(v)) return null;
  if (v.exists === false) return { exists: false };
  const body = parseBody(v); if (!body || v.exists !== true || typeof v.revision !== "number") return null;
  return { exists: true, body, revision: v.revision, base_version: typeof v.base_version === "string" ? v.base_version : null, updated_at: String(v.updated_at ?? ""), updated_by_email: typeof v.updated_by_email === "string" ? v.updated_by_email : null };
}
export const bodyFromCode = (d: LegalDocument): DraftBody => ({ title: d.title, lead: d.lead, sections: d.sections.map((s) => ({ heading: s.heading, paragraphs: [...s.paragraphs], items: [...(s.items ?? [])] })) });

/** 次の版番号の提案（"1.2" → "1.3"、数字でなければ "1.0"）。既に公開済みの版と重複しない。 */
export function suggestNextVersion(existing: string[]): string {
  const nums = existing.map((v) => /^(\d+)\.(\d+)$/.exec(v)).filter((m): m is RegExpExecArray => m !== null).map((m) => [Number(m[1]), Number(m[2])] as const);
  if (nums.length === 0) return existing.includes("1.0") ? "2.0" : "1.0";
  const [maj, min] = nums.reduce((a, b) => (b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) ? b : a));
  let c = `${maj}.${min + 1}`; while (existing.includes(c)) c = `${maj}.${Number(c.split(".")[1]) + 1}`; return c;
}
export const isValidVersion = (v: string) => v.trim().length >= 1 && v.trim().length <= LIMITS.version && !/[\s/\\]/.test(v.trim());

export type BodyDiff = { leadChanged: boolean; titleChanged: boolean; added: string[]; removed: string[]; changed: string[]; identical: boolean };
export function diffBodies(prev: DraftBody | null, next: DraftBody): BodyDiff {
  if (!prev) return { leadChanged: true, titleChanged: true, added: next.sections.map((s) => s.heading), removed: [], changed: [], identical: false };
  const pm = new Map(prev.sections.map((s) => [s.heading, s])); const nm = new Map(next.sections.map((s) => [s.heading, s]));
  const added = next.sections.filter((s) => !pm.has(s.heading)).map((s) => s.heading);
  const removed = prev.sections.filter((s) => !nm.has(s.heading)).map((s) => s.heading);
  const changed = next.sections.filter((s) => { const p = pm.get(s.heading); return p !== undefined && JSON.stringify([p.paragraphs, p.items]) !== JSON.stringify([s.paragraphs, s.items]); }).map((s) => s.heading);
  const leadChanged = prev.lead !== next.lead, titleChanged = prev.title !== next.title;
  const orderChanged = added.length === 0 && removed.length === 0 && JSON.stringify(prev.sections.map((s) => s.heading)) !== JSON.stringify(next.sections.map((s) => s.heading));
  return { leadChanged, titleChanged, added, removed, changed, identical: !leadChanged && !titleChanged && !orderChanged && added.length + removed.length + changed.length === 0 };
}

/** 公開する「完成した本文」。運営者情報（環境設定）と施行日を入れる。 */
export function draftToSnapshot(type: "terms" | "privacy", version: string, body: DraftBody, operator: LegalOperatorInfo, effectiveDate: string): LegalSnapshot | null {
  if (!operator.name || !operator.address || !operator.contactEmail) return null;
  return { document_type: type, version: version.trim(), title: body.title, effective_date: effectiveDate, operator: { name: operator.name, address: operator.address, contact: operator.contactEmail }, lead: body.lead, sections: body.sections.map((s) => ({ heading: s.heading, paragraphs: s.paragraphs, items: s.items })) };
}

export const LEGAL_FAILED = "処理できませんでした。時間をおいて再度お試しください。";
export function mapLegalError(message: string, hint?: string | null): string {
  const m = `${hint ?? ""} ${message}`;
  if (/responsible only|admin access required/.test(m)) return "この操作は責任者のみ行えます。";
  if (/legal_draft_stale/.test(m)) return "他の画面で下書きが更新されています。画面を開き直して、最新の内容をご確認ください（この画面の内容は保存されていません）。";
  if (/legal_title/.test(m)) return `題名は1〜${LIMITS.title}文字で入力してください。`;
  if (/legal_lead/.test(m)) return `前文は1〜${LIMITS.lead}文字で入力してください。`;
  if (/legal_sections|invalid sections/.test(m)) return "条文の形式が正しくありません（見出し・段落の文字数や件数をご確認ください）。";
  if (/already published|version already/.test(m)) return "この版番号はすでに公開されています。新しい版番号を指定してください（公開済みの版は変更できません）。";
  return LEGAL_FAILED;
}
