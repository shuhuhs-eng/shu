"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { LegalPage } from "@/components/legal/legal-page";
import { discardLegalDraftAction, previewLegalDraftPublishAction, publishLegalDraftAction, saveLegalDraftAction } from "@/lib/legal/editor-actions";
import type { Impact } from "@/lib/legal/editor-actions";
import { bodyToFullText, parseFullText } from "@/lib/legal/bulk";
import { diffBodies, isValidVersion, listToText, normalizeBody, textToList, validateDraft } from "@/lib/legal/draft";
import type { DraftBody } from "@/lib/legal/draft";

type Sec = { id: number; heading: string; paragraphs: string; items: string };
type Props = {
  type: "terms" | "privacy"; initial: DraftBody; revision: number | null; baseVersion: string | null; hasDraft: boolean; seededFrom: "draft" | "published" | "code";
  publishedBody: DraftBody | null; currentVersion: string | null; suggestedVersion: string; existingVersions: string[]; defaultDate: string; operatorComplete: boolean;
  operator: { name: string; address: string; contact: string };
};
const field = "mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[13px] text-ink";
const btn = "rounded-full px-4 py-2 text-[12px] font-bold disabled:opacity-50";

export function LegalEditor(p: Props) {
  const [title, setTitle] = useState(p.initial.title);
  const [lead, setLead] = useState(p.initial.lead);
  const [secs, setSecs] = useState<Sec[]>(p.initial.sections.map((s, i) => ({ id: i, heading: s.heading, paragraphs: listToText(s.paragraphs, "paragraphs"), items: listToText(s.items, "items") })));
  const [nextId, setNextId] = useState(p.initial.sections.length);
  const [revision, setRevision] = useState<number | null>(p.revision);
  const [saved, setSaved] = useState<string>(() => JSON.stringify(p.hasDraft ? p.initial : null));
  const [tab, setTab] = useState<"edit" | "preview" | "bulk">("edit");
  const [bulk, setBulk] = useState("");
  const [applyTitle, setApplyTitle] = useState(true);
  const parsedBulk = useMemo(() => (bulk.trim() ? parseFullText(bulk) : null), [bulk]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(p.suggestedVersion);
  const [date, setDate] = useState(p.defaultDate);
  const [confirm, setConfirm] = useState<{ version: string; effectiveDate: string; hash: string; impact: Impact } | null>(null);

  const body: DraftBody = useMemo(() => normalizeBody({ title, lead, sections: secs.map((s) => ({ heading: s.heading, paragraphs: textToList(s.paragraphs, "paragraphs"), items: textToList(s.items, "items") })) }), [title, lead, secs]);
  const problem = validateDraft(body);
  const dirty = JSON.stringify(body) !== saved;
  const diff = useMemo(() => diffBodies(p.publishedBody, body), [p.publishedBody, body]);
  const label = p.type === "terms" ? "利用規約" : "プライバシーポリシー";
  const versionTaken = p.existingVersions.includes(version.trim());

  const upd = (id: number, patch: Partial<Sec>) => setSecs((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) => setSecs((l) => { const j = i + d; if (j < 0 || j >= l.length) return l; const c = [...l]; [c[i], c[j]] = [c[j], c[i]]; return c; });

  function applyBulk() {
    if (!parsedBulk || parsedBulk.sections.length === 0) return;
    const hasContent = secs.some((s) => s.heading.trim() || s.paragraphs.trim() || s.items.trim());
    if (hasContent && !window.confirm("現在の条文を、貼り付けた全文の分割結果で置き換えます（保存するまで、保存済みの下書きは変わりません）。よろしいですか？")) return;
    if (applyTitle && parsedBulk.title) setTitle(parsedBulk.title);
    if (parsedBulk.lead) setLead(parsedBulk.lead);
    setSecs(parsedBulk.sections.map((s, i) => ({ id: nextId + i, heading: s.heading, paragraphs: listToText(s.paragraphs, "paragraphs"), items: listToText(s.items, "items") })));
    setNextId((n) => n + parsedBulk.sections.length);
    setTab("edit"); setMsg({ ok: true, text: `${parsedBulk.sections.length}項目に分割して反映しました。内容を確認し、必要なら個別に編集して「下書きを保存」してください（まだ保存・公開されていません）。` });
  }
  async function save() {
    if (busy || problem) return; setBusy(true); setMsg(null);
    const r = await saveLegalDraftAction({ type: p.type, body, expectedRevision: revision, baseVersion: p.baseVersion });
    setBusy(false);
    if (r.success) { setRevision(r.revision); setSaved(JSON.stringify(body)); setMsg({ ok: true, text: "下書きを保存しました（まだ公開されていません）。" }); } else setMsg({ ok: false, text: r.error });
  }
  async function discard() {
    if (busy || revision === null) return; if (!window.confirm("下書きを破棄します。公開済みの版には影響しません。よろしいですか？")) return;
    setBusy(true); const r = await discardLegalDraftAction({ type: p.type, expectedRevision: revision }); setBusy(false);
    if (r.success) window.location.reload(); else setMsg({ ok: false, text: r.error });
  }
  async function openConfirm() {
    if (busy || dirty || problem) return; setBusy(true); setMsg(null);
    const r = await previewLegalDraftPublishAction({ type: p.type, version, effectiveDate: date }); setBusy(false);
    if (!r.success) { setMsg({ ok: false, text: r.error }); return; }
    setConfirm({ version: r.version, effectiveDate: r.effectiveDate, hash: r.hash, impact: r.impact });
  }
  async function publish() {
    if (busy || !confirm) return; setBusy(true);
    const r = await publishLegalDraftAction({ type: p.type, version: confirm.version, effectiveDate: confirm.effectiveDate, confirmedHash: confirm.hash });
    setBusy(false); setConfirm(null);
    if (r.success) { setMsg({ ok: true, text: r.message }); setTimeout(() => { window.location.href = "/admin/legal"; }, 2500); } else setMsg({ ok: false, text: r.error });
  }

  return (
    <main className="mx-auto max-w-[760px] px-5 py-12">
      <div className="mb-7 flex items-center gap-2.5"><span className="eyebrow">Beauty Reach Admin</span><hr className="h-px flex-1 border-0 bg-line" /></div>
      <Link href="/admin/legal" className="text-[12px] text-sub underline">← 規約・同意に戻る</Link>
      <h1 className="mt-2 font-serif text-2xl font-bold text-ink">{label}の本文を編集</h1>
      <p className="mt-2 text-[12.5px] leading-relaxed text-sub">
        {p.seededFrom === "draft" ? "保存済みの下書きを開いています。" : p.seededFrom === "published" ? `公開中の版${p.currentVersion ? `（版 ${p.currentVersion}）` : ""}の本文を元に編集します。` : "公開された版がないため、現在のひな形から編集します。"}
        保存しても公開されません。公開すると全ユーザーに再同意を求めます。過去の版と同意の記録は残ります。
      </p>

      <div className="mt-4 flex gap-2" role="tablist">
        {(["edit", "bulk", "preview"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => setTab(t)}
            className={`${btn} ${tab === t ? "bg-[#285B45] text-white" : "border border-line text-ink"}`}>{t === "edit" ? "編集" : t === "bulk" ? "全文一括入力" : "プレビュー"}</button>
        ))}
      </div>

      {tab === "bulk" ? (
        <div className="mt-4 space-y-3" data-testid="bulk-input">
          <p className="text-[12px] leading-relaxed text-sub">全文を貼り付けると、条番号・見出し・本文を自動で分割します（「第1条（目的）」「1. 見出し」「# 見出し」の行を見出しとして認識します）。分割結果を確認してから反映できます。反映後は、従来どおり個別に編集・プレビュー・下書き保存できます。</p>
          <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={14} placeholder="ここに全文を貼り付け" aria-label="全文" className={field} />
          <button type="button" onClick={() => setBulk(bodyToFullText(body))} className={`${btn} border border-line text-ink`}>現在の内容を全文として書き出す</button>
          {parsedBulk && (
            <div className="rounded-2xl border border-line bg-surface p-4 text-[12px] text-charcoal" aria-label="分割結果">
              <p className="font-semibold text-ink">分割結果：{parsedBulk.sections.length}項目</p>
              {parsedBulk.title && <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={applyTitle} onChange={(e) => setApplyTitle(e.target.checked)} />題名「{parsedBulk.title}」も反映する</label>}
              {parsedBulk.lead && <p className="mt-1">前文：{parsedBulk.lead.slice(0, 60)}{parsedBulk.lead.length > 60 ? "…" : ""}</p>}
              <ol className="mt-2 list-decimal space-y-0.5 pl-5">{parsedBulk.sections.map((s, i) => <li key={i}>{s.heading}（段落{s.paragraphs.length}・箇条書き{s.items.length}）</li>)}</ol>
              {parsedBulk.warnings.map((w) => <p key={w} className="mt-2 rounded-lg bg-[#B8860B]/15 px-3 py-2 text-[#7A5A06]">{w}</p>)}
              <button type="button" onClick={applyBulk} disabled={parsedBulk.sections.length === 0} className={`${btn} mt-3 bg-[#285B45] text-white`}>この分割で反映する</button>
            </div>
          )}
        </div>
      ) : tab === "edit" ? (
        <div className="mt-4 space-y-4">
          <label className="block text-[11px] text-sub">題名<input value={title} onChange={(e) => setTitle(e.target.value)} className={field} /></label>
          <label className="block text-[11px] text-sub">前文<textarea value={lead} onChange={(e) => setLead(e.target.value)} rows={4} className={field} /></label>
          {secs.map((s, i) => (
            <fieldset key={s.id} className="rounded-2xl border border-line bg-surface p-4">
              <legend className="px-1 text-[11px] font-semibold text-sub">第{i + 1}項目</legend>
              <label className="block text-[11px] text-sub">見出し<input value={s.heading} onChange={(e) => upd(s.id, { heading: e.target.value })} className={field} /></label>
              <label className="mt-2 block text-[11px] text-sub">本文（段落は空行で区切ります）<textarea value={s.paragraphs} onChange={(e) => upd(s.id, { paragraphs: e.target.value })} rows={5} className={field} /></label>
              <label className="mt-2 block text-[11px] text-sub">箇条書き（1行に1項目。なければ空欄）<textarea value={s.items} onChange={(e) => upd(s.id, { items: e.target.value })} rows={3} className={field} /></label>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className={`${btn} border border-line text-ink`}>↑ 上へ</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === secs.length - 1} className={`${btn} border border-line text-ink`}>↓ 下へ</button>
                <button type="button" onClick={() => { if (window.confirm(`「${s.heading || `第${i + 1}項目`}」を削除します。よろしいですか？`)) setSecs((l) => l.filter((x) => x.id !== s.id)); }} className={`${btn} border border-[#C24545] text-[#8A2E2E]`}>この項目を削除</button>
              </div>
            </fieldset>
          ))}
          <button type="button" onClick={() => { setSecs((l) => [...l, { id: nextId, heading: "", paragraphs: "", items: "" }]); setNextId((n) => n + 1); }} className={`${btn} border border-line text-ink`}>＋ 項目を追加</button>
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-line bg-surface">
          <LegalPage embedded other={{ href: p.type === "terms" ? "/privacy" : "/terms", label: p.type === "terms" ? "プライバシーポリシー" : "利用規約" }}
            view={{ title: body.title, version: version.trim() || "（未設定）", effectiveDate: date, operator: p.operator, lead: body.lead, sections: body.sections.map((s) => ({ heading: s.heading, paragraphs: s.paragraphs, items: s.items })) }} />
        </div>
      )}

      {problem && <p className="mt-4 rounded-lg bg-[#B8860B]/15 px-3 py-2 text-[12px] text-[#7A5A06]">{problem}</p>}

      <section className="mt-5 rounded-2xl border border-line bg-surface p-4 text-[12px] text-charcoal" aria-label="公開中の版との違い">
        <p className="font-semibold text-ink">公開中の版との違い{p.currentVersion ? `（版 ${p.currentVersion}）` : ""}</p>
        {diff.identical ? <p className="mt-1">違いはありません。</p> : (
          <ul className="mt-1 list-disc pl-5">
            {diff.titleChanged && <li>題名を変更</li>}{diff.leadChanged && <li>前文を変更</li>}
            {diff.added.map((h) => <li key={`a${h}`}>追加：{h}</li>)}{diff.removed.map((h) => <li key={`r${h}`}>削除：{h}</li>)}{diff.changed.map((h) => <li key={`c${h}`}>変更：{h}</li>)}
          </ul>
        )}
      </section>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={busy || !!problem || !dirty} className={`${btn} bg-[#285B45] text-white`}>下書きを保存</button>
        {revision !== null && <button type="button" onClick={discard} disabled={busy} className={`${btn} border border-line text-ink`}>下書きを破棄</button>}
        {dirty && <span className="text-[11px] text-[#7A5A06]">未保存の変更があります</span>}
      </div>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-4" aria-label="公開">
        <h2 className="font-serif text-[15px] font-bold text-ink">公開する</h2>
        <p className="mt-1 text-[11.5px] leading-relaxed text-sub">公開できるのは保存済みの下書きです。公開すると、施行日以降、全ユーザーに新しい版への再同意を求めます。</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <label className="block text-[11px] text-sub">新しい版番号<input value={version} onChange={(e) => setVersion(e.target.value)} className={field} /></label>
          <label className="block text-[11px] text-sub">施行日<input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} /></label>
        </div>
        {versionTaken && <p className="mt-2 text-[12px] text-[#8A2E2E]">この版番号はすでに公開されています。</p>}
        {!p.operatorComplete && <p className="mt-2 text-[12px] text-[#7A5A06]">運営者の名称・所在地・問い合わせ先・施行日の設定が未完了のため、公開できません。</p>}
        {dirty && <p className="mt-2 text-[12px] text-[#7A5A06]">先に下書きを保存してください。</p>}
        <button type="button" onClick={openConfirm} disabled={busy || dirty || !!problem || !p.operatorComplete || !isValidVersion(version) || versionTaken || !date || revision === null} className={`${btn} mt-3 bg-[#285B45] text-white`}>公開内容を確認する</button>
      </section>

      {msg && <p role="status" className={`mt-4 rounded-lg px-3 py-2 text-[12.5px] ${msg.ok ? "bg-[#285B45]/10 text-[#285B45]" : "bg-[#C24545]/10 text-[#8A2E2E]"}`}>{msg.text}</p>}

      {confirm && (
        <div role="dialog" aria-modal="true" aria-label="公開の確認" className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 px-5">
          <div className="w-full max-w-[480px] rounded-2xl bg-surface p-5 shadow-xl">
            <h3 className="font-serif text-[16px] font-bold text-ink">{label}を公開します</h3>
            <dl className="mt-3 space-y-1.5 text-[12.5px] text-charcoal">
              <div><dt className="inline text-sub">版：</dt><dd className="inline">{confirm.version}（現在：{confirm.impact.currentVersion ?? "なし"}）</dd></div>
              <div><dt className="inline text-sub">施行日：</dt><dd className="inline">{confirm.effectiveDate}</dd></div>
              <div><dt className="inline text-sub">現在の版に同意済み：</dt><dd className="inline">{confirm.impact.acceptedCurrent}人／全{confirm.impact.accountsTotal}アカウント</dd></div>
              <div><dt className="text-sub">本文のハッシュ（SHA-256）：</dt><dd className="break-all text-[11px]">{confirm.hash}</dd></div>
            </dl>
            <p className="mt-3 rounded-lg bg-[#C24545]/10 px-3 py-2 text-[12px] font-semibold leading-relaxed text-[#8A2E2E]">
              公開後は変更・削除できません。施行日以降、全ユーザーに再同意を求めます（同意するまでサービスを利用できません）。法的な確認が済んだ正式版であることを確認してください。
            </p>
            <div className="mt-4 flex gap-3">
              <button type="button" onClick={() => setConfirm(null)} disabled={busy} className="flex-1 rounded-full border border-line px-4 py-2.5 text-[13px] text-ink">キャンセル</button>
              <button type="button" onClick={publish} disabled={busy} className="flex-1 rounded-full bg-[#285B45] px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50">公開する</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
