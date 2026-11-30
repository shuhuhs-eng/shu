import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { getAdminLegalDocuments } from "@/lib/legal/actions";
import { getLegalOperatorInfo, isLegalOperatorInfoComplete } from "@/lib/legal/config";
import { LEGAL_DOCUMENTS } from "@/lib/legal/documents";
import { bodyFromCode, parseDraftRow, suggestNextVersion } from "@/lib/legal/draft";
import type { DraftBody } from "@/lib/legal/draft";
import { parseLegalSnapshot } from "@/lib/legal/snapshot";
import { legalEditorEnabled } from "@/lib/billing/hire-flags";
import { jstToday } from "@/lib/billing/format";
import { LegalEditor } from "@/components/admin/legal-editor";

/** 本文の編集・プレビュー・保存・公開（責任者のみ）。フラグがオフ、または 0127 未適用のときは従来の画面へ戻す。 */
export default async function LegalEditPage({ params }: { params: Promise<{ type: string }> }) {
  const { type } = await params;
  if (type !== "terms" && type !== "privacy") notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/admin/legal/edit/${type}`);
  if (!(await isPlatformAdmin(supabase))) redirect("/mypage");
  if (!legalEditorEnabled()) redirect("/admin/legal");

  const { data: raw, error } = await (supabase as unknown as { rpc: (n: string, a: object) => PromiseLike<{ data: unknown; error: unknown }> }).rpc("admin_legal_draft_get", { p_type: type });
  const row = error ? null : parseDraftRow(raw);
  if (!row) return (
    <main className="mx-auto max-w-[760px] px-5 py-12"><p className="rounded-lg bg-[#C24545]/10 px-3 py-2 text-[12.5px] text-[#8A2E2E]">編集機能を利用できません（準備が完了していない可能性があります）。<a href="/admin/legal" className="underline">戻る</a></p></main>
  );

  const published = (await getAdminLegalDocuments()) ?? [];
  const rows = published.filter((p) => p.document_type === type);
  const current = rows.find((r) => r.is_current) ?? rows[0] ?? null;
  const snap = current ? parseLegalSnapshot(current.content_snapshot) : null;
  const publishedBody: DraftBody | null = snap ? { title: snap.title, lead: snap.lead, sections: snap.sections.map((s) => ({ heading: s.heading, paragraphs: s.paragraphs, items: s.items })) } : null;
  const initial = row.exists ? row.body : (publishedBody ?? bodyFromCode(LEGAL_DOCUMENTS[type]));
  const operator = getLegalOperatorInfo();

  return (
    <LegalEditor
      type={type} initial={initial} revision={row.exists ? row.revision : null} baseVersion={row.exists ? row.base_version : (current?.version ?? null)}
      hasDraft={row.exists} seededFrom={row.exists ? "draft" : publishedBody ? "published" : "code"}
      publishedBody={publishedBody} currentVersion={current?.version ?? null}
      suggestedVersion={suggestNextVersion(rows.map((r) => r.version))} existingVersions={rows.map((r) => r.version)}
      defaultDate={jstToday()} operatorComplete={isLegalOperatorInfoComplete(operator)}
      operator={{ name: operator.name ?? "（未設定）", address: operator.address ?? "（未設定）", contact: operator.contactEmail ?? "（未設定）" }}
    />
  );
}
