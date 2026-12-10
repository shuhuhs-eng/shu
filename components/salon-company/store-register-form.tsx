"use client";

import { SHAMPOO_OPTIONS, shampooLabel } from "@/lib/profile/shampoo";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { addStoresAction, previewStoresAction } from "@/lib/stores/actions";
import { CSV_TEMPLATE, MAX_STORE_ROWS, parseStoreCsv, ROW_ERROR_LABEL, type StoreRowInput } from "@/lib/stores/csv";
import type { PreviewRow } from "@/lib/stores/register";

const EMPTY: StoreRowInput = { store_name: "", prefecture: "", city: "", street_address: "", employee_size_code: "" };
const input = "w-full rounded border border-line bg-white px-3 py-2 text-[13px]";
const btn = "rounded bg-ink px-4 py-2 text-[13px] text-white disabled:opacity-50";

/**
 * 店舗の追加（1件ずつ／CSV一括）。どちらも「プレビューで内容を確認 → 登録」の同じ流れ。
 * 登録は全件成功か全件失敗。同じ操作の再送（requestId）は二重登録にならない。重複・権限の最終判断はDB。
 */
export function StoreRegisterForm({ orgId }: { orgId: string }) {
  const [mode, setMode] = useState<"single" | "csv">("single");
  const [one, setOne] = useState<StoreRowInput>(EMPTY);
  const [rows, setRows] = useState<StoreRowInput[]>([]);
  const [lines, setLines] = useState<number[]>([]);
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const requestId = useRef<string>(crypto.randomUUID());
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => { setPreview(null); setMessage(null); requestId.current = crypto.randomUUID(); };
  const runPreview = (target: StoreRowInput[]) => {
    setRows(target); setPreview(null); setMessage(null);
    start(async () => {
      const r = await previewStoresAction(orgId, target);
      if (!r.ok) { setMessage(r.error); return; }
      setPreview(r.rows); requestId.current = crypto.randomUUID();
    });
  };
  const onFile = async (f: File | undefined) => {
    reset(); setDone(null); if (!f) return;
    const parsed = parseStoreCsv(await f.text());
    if (parsed.error) { setRows([]); setMessage(parsed.error); return; }
    setLines(parsed.lineNumbers); runPreview(parsed.rows);
  };
  const bad = preview?.filter((r) => !r.ok) ?? [];
  const canRegister = preview !== null && bad.length === 0 && rows.length > 0;
  const register = () => start(async () => {
    const r = await addStoresAction(orgId, requestId.current, rows);
    if (!r.ok) { setMessage(r.error); return; }
    setDone(`${r.count}店舗を登録しました（非公開）。各店舗のプロフィールを完成させると公開できます。`);
    setRows([]); setPreview(null); setOne(EMPTY); setMessage(null); requestId.current = crypto.randomUUID();
    if (fileRef.current) fileRef.current.value = "";
  });
  const templateHref = "data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF" + CSV_TEMPLATE);

  return (
    <section className="mt-6" aria-label="店舗の追加">
      <div role="tablist" className="mb-4 flex gap-2">
        {(["single", "csv"] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); reset(); setRows([]); setDone(null); }} className={`rounded border px-3 py-1.5 text-[13px] ${mode === m ? "border-ink bg-ink text-white" : "border-line text-charcoal"}`}>
            {m === "single" ? "1件ずつ追加" : "CSVで一括登録"}
          </button>
        ))}
      </div>

      {mode === "single" ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setDone(null); runPreview([one]); }}>
          <label className="block text-[12.5px]">店舗名<input className={input} value={one.store_name} maxLength={100} required onChange={(e) => { setOne({ ...one, store_name: e.target.value }); reset(); }} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12.5px]">都道府県<input className={input} value={one.prefecture} placeholder="東京都" required onChange={(e) => { setOne({ ...one, prefecture: e.target.value }); reset(); }} /></label>
            <label className="block text-[12.5px]">市区町村<input className={input} value={one.city} maxLength={100} required onChange={(e) => { setOne({ ...one, city: e.target.value }); reset(); }} /></label>
          </div>
          <label className="block text-[12.5px]">シャンプー台（必須）
            <select className={input} value={one.shampoo_style ?? ""} required onChange={(e) => { setOne({ ...one, shampoo_style: e.target.value }); reset(); }}>
              <option value="">選択してください</option>
              {SHAMPOO_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block text-[12.5px]">住所（任意）<input className={input} value={one.street_address} maxLength={200} onChange={(e) => { setOne({ ...one, street_address: e.target.value }); reset(); }} /></label>
          <label className="block text-[12.5px]">規模（任意）
            <select className={input} value={one.employee_size_code} onChange={(e) => { setOne({ ...one, employee_size_code: e.target.value }); reset(); }}>
              <option value="">未設定</option><option value="1_5">1〜5名</option><option value="6_15">6〜15名</option><option value="16_30">16〜30名</option><option value="31_plus">31名以上</option>
            </select>
          </label>
          <button type="submit" className={btn} disabled={pending}>内容を確認する</button>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="text-[12.5px] leading-relaxed text-charcoal">列は「店舗名・都道府県・市区町村・住所（任意）・規模（任意）」。1回に最大{MAX_STORE_ROWS}店舗まで。ファイルを選ぶと、登録前に内容を確認できます。</p>
          <a href={templateHref} download="stores_template.csv" className="text-[12.5px] underline">CSVのひな形をダウンロード</a>
          <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} className="block text-[13px]" />
        </div>
      )}

      {message && <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{message}</p>}
      {done && <p role="status" className="mt-4 rounded border border-green-300 bg-green-50 px-3 py-2 text-[12.5px] text-green-800">{done} <Link href="/salon/company" className="underline">店舗一覧を見る</Link></p>}

      {preview && (
        <div className="mt-5">
          <h2 className="font-serif text-[16px] font-bold text-ink">登録内容の確認（{rows.length}店舗）</h2>
          <p className="mt-1 text-[12.5px] text-sub">{bad.length === 0 ? "すべて登録できます。内容を確認して「登録する」を押してください。" : `${bad.length}行に問題があります。直してからもう一度確認してください（登録はされていません）。`}</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead><tr className="border-b border-line text-sub"><th className="py-1 pr-2">行</th><th className="pr-2">店舗名</th><th className="pr-2">都道府県</th><th className="pr-2">市区町村</th><th className="pr-2">住所</th><th className="pr-2">シャンプー台</th><th>確認</th></tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const p = preview[i];
                  return (
                    <tr key={i} className={`border-b border-line/60 align-top ${p && !p.ok ? "bg-red-50" : ""}`}>
                      <td className="py-1 pr-2">{lines[i] ?? i + 1}</td><td className="pr-2">{r.store_name}</td><td className="pr-2">{r.prefecture}</td><td className="pr-2">{r.city}</td><td className="pr-2">{r.street_address}</td><td className="pr-2">{shampooLabel(rows[i]?.shampoo_style) ?? "未入力"}</td>
                      <td className={p?.ok ? "text-green-700" : "text-red-700"}>{p?.ok ? "OK" : ROW_ERROR_LABEL[p?.error ?? ""] ?? "確認できません"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button type="button" className={`${btn} mt-4`} disabled={!canRegister || pending} onClick={register}>登録する（{rows.length}店舗・非公開）</button>
        </div>
      )}
    </section>
  );
}
