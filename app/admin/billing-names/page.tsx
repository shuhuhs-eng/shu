import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { OpsEmpty, OpsError, PageHead } from "@/components/admin/operations-ui";
import { nameChangeControlEnabled } from "@/lib/billing/hire-flags";
import { loadBillingMismatches, MISMATCH_PAGE_SIZE, stateLabel } from "@/lib/names/billing";
import type { MismatchFilter } from "@/lib/names/billing";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** 会社名と請求先の正式名称が違う法人（または請求先未登録）の確認（運営）。読み取りのみ。DBでページ分割。 */
export default async function AdminBillingNamesPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase } = await requireAdminOperator("/admin/billing-names");
  const wrap = (c: React.ReactNode) => <main className="mx-auto max-w-[760px] px-5 py-10">{c}</main>;
  if (!nameChangeControlEnabled()) return wrap(<PageHead title="請求先名の確認" lead="この機能はまだ有効になっていません。" />);
  const f = one(sp.state), state: MismatchFilter = f === "differs" || f === "no_profile" ? f : "all";
  const n = Number.parseInt(one(sp.page), 10), page = Number.isInteger(n) && n >= 1 && n <= 100000 ? n : 1;
  const res = await loadBillingMismatches(supabase, state, page);
  const href = (s: string, p: number) => { const q = new URLSearchParams(); if (s !== "all") q.set("state", s); if (p > 1) q.set("page", String(p)); const t = q.toString(); return t ? `/admin/billing-names?${t}` : "/admin/billing-names"; };
  const tab = (s: string, label: string) => <Link href={href(s, 1)} className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-[12.5px] font-semibold ${state === s ? "border-ink bg-ink text-white" : "border-line text-charcoal"}`}>{label}</Link>;
  const pages = res.ok ? Math.max(1, Math.ceil(res.data.total / MISMATCH_PAGE_SIZE)) : 1;
  return wrap(
    <>
      <PageHead title="請求先名の確認" lead="請求書の宛名は、法人の請求先の正式名称です（店舗名は取引明細のみ）。会社名と請求先名が違う法人を確認できます。別に指定された正式名称は、会社名を変更しても自動では変わりません。" />
      <div className="mt-4 flex flex-wrap gap-2">{tab("all", "すべて")}{tab("differs", "不一致")}{tab("no_profile", "請求先未登録")}</div>
      {!res.ok ? <OpsError reason={res.reason} /> : res.data.rows.length === 0 ? <OpsEmpty>該当する法人はありません。</OpsEmpty> : (
        <>
          <p className="mt-4 text-[12px] text-sub">{res.data.total}件</p>
          <ul className="mt-2 space-y-2">{res.data.rows.map((r) => (
            <li key={r.organization_id} className="rounded-2xl border border-line bg-surface p-3 text-[13px]">
              <p className="text-[11.5px] text-sub">{stateLabel[r.state]}／{r.store_count}店舗</p>
              <p className="mt-1">会社名：<b>{r.company_name}</b></p>
              <p>請求先名：{r.billing_legal_name ?? "（未登録）"}</p>
              <p className="mt-1"><Link href={`/admin/companies/${r.organization_id}`} className="text-[12px] underline">会社の詳細へ</Link></p>
            </li>))}</ul>
          <nav className="mt-4 flex items-center justify-between text-[12.5px]" aria-label="ページ切り替え">
            {page > 1 ? <Link href={href(state, page - 1)} className="underline">前へ</Link> : <span />}
            <span className="text-sub">{page} / {pages} ページ</span>
            {page < pages ? <Link href={href(state, page + 1)} className="underline">次へ</Link> : <span />}
          </nav>
        </>
      )}
    </>,
  );
}
