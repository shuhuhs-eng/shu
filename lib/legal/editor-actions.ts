"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { logError } from "@/lib/security/log";
import { legalEditorEnabled } from "@/lib/billing/hire-flags";
import { getLegalOperatorInfo, isLegalOperatorInfoComplete } from "./config";
import { serializeLegalSnapshot } from "./snapshot";
import { draftToSnapshot, isValidVersion, LEGAL_FAILED, mapLegalError, normalizeBody, parseBody, parseDraftRow, validateDraft } from "./draft";
import type { DraftBody, DraftRow } from "./draft";

type RpcResult = { data: unknown; error: { message: string; hint?: string | null } | null };
type Sb = Awaited<ReturnType<typeof createClient>>;
const callRpc = (sb: Sb, fn: string, args: object) => (sb as unknown as { rpc: (n: string, a: object) => PromiseLike<RpcResult> }).rpc.call(sb, fn, args);
const asObj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const OFF = "この機能はまだ有効になっていません。";
const NOT_RESP = "この操作は責任者のみ行えます。";
const typeOk = (t: unknown): t is "terms" | "privacy" => t === "terms" || t === "privacy";
const dateOk = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);

export type SaveResult = { success: true; revision: number } | { success: false; error: string };
/** 下書きの保存。本文の形式確認 → DBへ（責任者・同時編集の照合はDB）。公開はしない。 */
export async function saveLegalDraftAction(input: { type: string; body: DraftBody; expectedRevision: number | null; baseVersion: string | null }): Promise<SaveResult> {
  if (!legalEditorEnabled()) return { success: false, error: OFF };
  if (!typeOk(input.type)) return { success: false, error: "入力内容が正しくありません。" };
  const body = normalizeBody(input.body);
  const bad = validateDraft(body); if (bad) return { success: false, error: bad };
  const supabase = await createClient();
  if (!(await isPlatformAdmin(supabase))) return { success: false, error: NOT_RESP };
  const { data, error } = await callRpc(supabase, "admin_legal_draft_save", { p_type: input.type, p_title: body.title, p_lead: body.lead, p_sections: body.sections, p_expected_revision: input.expectedRevision, p_base_version: input.baseVersion });
  if (error) { logError("legalDraftSave.rpc", error); return { success: false, error: mapLegalError(error.message, error.hint) }; }
  const rev = asObj(data)?.revision;
  if (typeof rev !== "number") return { success: false, error: LEGAL_FAILED };
  revalidatePath("/admin/legal");
  return { success: true, revision: rev };
}

export type DiscardResult = { success: true } | { success: false; error: string };
export async function discardLegalDraftAction(input: { type: string; expectedRevision: number }): Promise<DiscardResult> {
  if (!legalEditorEnabled()) return { success: false, error: OFF };
  if (!typeOk(input.type) || !Number.isInteger(input.expectedRevision)) return { success: false, error: "入力内容が正しくありません。" };
  const supabase = await createClient();
  if (!(await isPlatformAdmin(supabase))) return { success: false, error: NOT_RESP };
  const { error } = await callRpc(supabase, "admin_legal_draft_discard", { p_type: input.type, p_expected_revision: input.expectedRevision });
  if (error) { logError("legalDraftDiscard.rpc", error); return { success: false, error: mapLegalError(error.message, error.hint) }; }
  revalidatePath("/admin/legal");
  return { success: true };
}

export type Impact = { currentVersion: string | null; acceptedCurrent: number; accountsTotal: number; versionsPublished: string[] };
export type PublishPreview = { success: true; version: string; effectiveDate: string; hash: string; revision: number; impact: Impact } | { success: false; error: string };

/** 保存済みの下書き（DBの内容。画面の入力ではない）から、公開される完成本文のハッシュと影響を返す。DB変更なし。 */
type Built = { ok: true; text: string; hash: string; revision: number; title: string } | { ok: false; error: string };
async function buildFromSavedDraft(supabase: Sb, type: "terms" | "privacy", version: string, effectiveDate: string): Promise<Built> {
  const { data: d, error: e1 } = await callRpc(supabase, "admin_legal_draft_get", { p_type: type });
  if (e1) { logError("legalPublish.draftGet", e1); return { ok: false, error: mapLegalError(e1.message, e1.hint) } as const; }
  const row: DraftRow | null = parseDraftRow(d);
  if (!row || !row.exists) return { ok: false, error: "保存された下書きがありません。先に保存してください。" };
  const body = parseBody(row.body); const bad = body ? validateDraft(body) : "下書きの形式が正しくありません。"; if (!body || bad) return { ok: false, error: bad ?? LEGAL_FAILED };
  const operator = getLegalOperatorInfo();
  if (!isLegalOperatorInfoComplete(operator)) return { ok: false, error: "運営者の名称・所在地・問い合わせ先の設定が未完了のため、公開できません。" };
  const snapshot = draftToSnapshot(type, version, body, operator, effectiveDate);
  if (!snapshot) return { ok: false, error: "公開する本文を作成できませんでした。" };
  const text = serializeLegalSnapshot(snapshot);
  return { ok: true, text, hash: createHash("sha256").update(text, "utf8").digest("hex"), revision: row.revision, title: body.title };
}

export async function previewLegalDraftPublishAction(input: { type: string; version: string; effectiveDate: string }): Promise<PublishPreview> {
  if (!legalEditorEnabled()) return { success: false, error: OFF };
  if (!typeOk(input.type) || !dateOk(input.effectiveDate) || !isValidVersion(input.version)) return { success: false, error: "版番号（空白なし・40文字以内）と施行日を確認してください。" };
  const supabase = await createClient();
  if (!(await isPlatformAdmin(supabase))) return { success: false, error: NOT_RESP };
  const b = await buildFromSavedDraft(supabase, input.type, input.version.trim(), input.effectiveDate);
  if (!b.ok) return { success: false, error: b.error };
  const { data, error } = await callRpc(supabase, "admin_legal_publish_impact", { p_type: input.type });
  const o = asObj(data);
  if (error || !o) { if (error) logError("legalPublish.impact", error); return { success: false, error: error ? mapLegalError(error.message, error.hint) : LEGAL_FAILED }; }
  return { success: true, version: input.version.trim(), effectiveDate: input.effectiveDate, hash: b.hash, revision: b.revision, impact: { currentVersion: typeof o.current_version === "string" ? o.current_version : null, acceptedCurrent: Number(o.accepted_current ?? 0), accountsTotal: Number(o.accounts_total ?? 0), versionsPublished: [] } };
}

export type PublishResult = { success: true; message: string } | { success: false; error: string };
/** 確認した内容（ハッシュ）と、いま保存されている下書きが同じときだけ公開する。公開後の版は変更・削除できない。公開で全ユーザーの再同意が必要になる（0047の仕組み）。 */
export async function publishLegalDraftAction(input: { type: string; version: string; effectiveDate: string; confirmedHash: string }): Promise<PublishResult> {
  if (!legalEditorEnabled()) return { success: false, error: OFF };
  if (!typeOk(input.type) || !dateOk(input.effectiveDate) || !isValidVersion(input.version) || !/^[0-9a-f]{64}$/.test(input.confirmedHash)) return { success: false, error: "入力内容を確認してください。" };
  const supabase = await createClient();
  if (!(await isPlatformAdmin(supabase))) return { success: false, error: NOT_RESP };
  const version = input.version.trim();
  const b = await buildFromSavedDraft(supabase, input.type, version, input.effectiveDate);
  if (!b.ok) return { success: false, error: b.error };
  if (b.hash !== input.confirmedHash) return { success: false, error: "確認後に下書きが更新されました。もう一度、公開内容を確認してください。" };
  const { error } = await callRpc(supabase, "admin_publish_legal_document", { p_document_type: input.type, p_version: version, p_title: b.title, p_content_snapshot: b.text, p_effective_at: `${input.effectiveDate}T00:00:00+09:00` });
  if (error) { logError("legalPublishDraft.rpc", error); return { success: false, error: mapLegalError(error.message, error.hint) }; }
  revalidatePath("/admin/legal"); revalidatePath("/terms"); revalidatePath("/privacy");
  return { success: true, message: "公開しました。施行日以降、全ユーザーに新しい版への同意を求めます。過去の版と同意の記録はそのまま残ります。" };
}
