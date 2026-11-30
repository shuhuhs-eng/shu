"use client";
import { useMemo, useState } from "react";

type Section = { id: string; title: string; html: string };

/** 運営マニュアルの表示（検索・目次・印刷）。本文は固定の静的HTML（lib/admin/manual-content.ts）で、ユーザー入力は含まない。データは一切変更しない。 */
export function ManualViewer({ sections, version }: { sections: Section[]; version: string }) {
  const [q, setQ] = useState("");
  const plain = useMemo(() => sections.map((s) => (s.title + " " + s.html.replace(/<[^>]*>/g, " ")).toLocaleLowerCase()), [sections]);
  const query = q.trim().toLocaleLowerCase();
  const shown = sections.filter((_, i) => !query || plain[i].includes(query));
  return (
    <div className="manual mx-auto max-w-[1100px] px-5 py-8 md:grid md:grid-cols-[230px_1fr] md:gap-6">
      <style>{CSS}</style>
      <nav aria-label="マニュアルの目次" className="mb-4 rounded-2xl border border-line bg-surface p-4 md:sticky md:top-3 md:self-start print:hidden">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="機能・困りごとを検索" aria-label="マニュアル検索" className="w-full rounded-lg border border-line bg-white px-3 py-2 text-[14px]" />
        <button type="button" onClick={() => window.print()} className="mt-2 rounded-lg bg-charcoal px-3 py-2 text-[13px] font-semibold text-white">印刷・PDF保存</button>
        <ul className="mt-3 space-y-1 text-[13px]">{shown.map((s) => <li key={s.id}><a className="underline" href={`#${s.id}`}>{s.title}</a></li>)}</ul>
      </nav>
      <article>
        <h1 className="font-serif text-2xl font-bold text-ink">運営マニュアル</h1>
        <p className="mt-1 mb-4 text-[12px] text-sub">運営スタッフ・運営責任者向け（{version}）。この画面はデータを変更しません。</p>
        {shown.length === 0 && <p className="text-[13px] text-sub">該当する項目がありません。</p>}
        {shown.map((s) => (
          <section key={s.id} id={s.id} className="mb-4 scroll-mt-3 rounded-2xl border border-line bg-surface p-5">
            <h2>{s.title}</h2>
            <div dangerouslySetInnerHTML={{ __html: s.html }} />
          </section>
        ))}
      </article>
    </div>
  );
}

const CSS = `
.manual h2{font-size:20px;font-weight:700;margin:0 0 12px;line-height:1.5}
.manual h3{font-size:16px;font-weight:700;margin:18px 0 6px}
.manual p{margin:8px 0;line-height:1.8;font-size:14px}
.manual ul,.manual ol{padding-left:22px;font-size:14px;line-height:1.8}
.manual ol{list-style:decimal}.manual ul{list-style:disc}
.manual li{margin:4px 0}
.manual a{text-decoration:underline}
.manual .tag{display:inline-block;background:#e7eee8;color:#315746;font-size:12px;padding:2px 9px;border-radius:20px;font-weight:700}
.manual .warn{border-left:4px solid #bf7552;background:#fff4e9;padding:10px 14px;margin:12px 0;font-size:13.5px}
.manual .path{font-weight:700;background:#f0f3ef;padding:10px 12px;border-radius:8px;font-size:13.5px}
.manual .link{display:inline-block;background:#315746;color:#fff;padding:6px 12px;border-radius:8px;text-decoration:none;font-size:13px;margin:4px 0}
.manual .table{overflow-x:auto}
.manual table{border-collapse:collapse;width:100%;font-size:13px}
.manual th,.manual td{text-align:left;border-bottom:1px solid #deddd4;padding:8px;vertical-align:top}
.manual th{background:#eaece7}
.manual .check label{display:block;padding:4px 0;font-size:14px}
.manual .check input{margin-right:8px}
.manual small{color:#656b60}
@media print{.manual{display:block}.manual section{border:0;break-inside:auto}}
`;
