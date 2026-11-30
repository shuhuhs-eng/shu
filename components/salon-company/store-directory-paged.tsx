import Link from "next/link";
import { DiagnosisBadge } from "@/components/salon/diagnosis-badge";
import type { DiagnosisState } from "@/lib/salon/store-diagnosis";
import { StoreListingButton } from "@/components/salon-company/store-listing-button";
import { LISTING_FILTERS, STORE_PAGE_SIZE, storeHref, totalPages, type StorePage, type StoreQuery } from "@/lib/stores/page";

const LISTING_LABEL = { public: "掲載中", private: "掲載停止中", none: "プロフィール未作成（掲載なし）" } as const;
const PROFILE_LABEL = { public: "プロフィール公開中", private: "プロフィール非公開", none: "プロフィール未作成" } as const;

/**
 * 会社・店舗管理の店舗一覧（サーバー側でページ分割）。1ページ20件。検索・絞り込みは GET（URLに残るので戻る・共有ができる）。
 * 表示のデザイン・店舗ごとの掲載操作は従来の一覧（StoreDirectory）と同じ。
 */
export function StoreDirectoryPaged({ page, query, listingControl, diagnosis = null }: { page: StorePage; query: StoreQuery; listingControl: boolean; diagnosis?: Record<string, DiagnosisState> | null }) {
  const pages = totalPages(page.total);
  const cur = Math.min(query.page, pages);
  const filtered = Boolean(query.q || query.region || query.listing !== "all");
  const inp = "w-full rounded-xl border border-line bg-surface px-4 py-3 text-[14px] text-ink";
  return (
    <div>
      <form method="get" action="/salon/company" className="mb-3 space-y-2" role="search" aria-label="店舗を絞り込む">
        <div className="grid gap-2 min-[480px]:grid-cols-2">
          <label className="block"><span className="sr-only">店舗名で探す</span><input name="q" type="search" defaultValue={query.q} maxLength={100} placeholder="店舗名で探す" className={inp} /></label>
          <label className="block"><span className="sr-only">地域で探す</span><input name="region" type="search" defaultValue={query.region} maxLength={100} placeholder="地域（都道府県・市区町村）" className={inp} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12px] text-sub" htmlFor="store-status">掲載状態
            <select id="store-status" name="status" defaultValue={query.listing} className="ml-2 min-h-[44px] rounded-xl border border-line bg-surface px-3 text-[13px] text-ink">
              {LISTING_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </label>
          <button type="submit" className="min-h-[44px] rounded-full bg-ink px-5 text-[13px] font-semibold text-white">絞り込む</button>
          {filtered && <Link href="/salon/company" className="text-[12.5px] underline">条件をクリア</Link>}
        </div>
        <p className="text-[11.5px] text-sub" aria-live="polite" data-testid="store-count">
          {filtered ? `${page.total} / ${page.all_total}店舗` : `${page.all_total}店舗`}（1ページ{STORE_PAGE_SIZE}件）{listingControl ? `／掲載中 ${page.listed_total}・停止中 ${page.stopped_total}` : ""}
        </p>
      </form>

      {page.rows.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-sub">{filtered ? "条件に合う店舗はありません。" : "アクセスできる店舗がありません。"}</p>
      ) : (
        <ul className="space-y-3">
          {page.rows.map((s) => (
            <li key={s.id}>
              <Link href={`/salon/stores/${s.id}`} className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4">
                <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-surface2 font-serif text-[18px] font-bold text-ink">{Array.from(s.store_name)[0] ?? "店"}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] text-sub">{s.organization_name ?? "会社情報なし"}</span>
                  <span className="mt-0.5 block break-words font-serif text-[16px] font-bold leading-snug text-ink">{s.store_name}</span>
                  <span className="mt-0.5 block truncate text-[12px] text-sub">{[s.prefecture, s.city].filter(Boolean).join(" ") || "所在地未設定"}</span>
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${s.usage_status === "active" ? "bg-[#EAF3EC] text-[#2E8B7F]" : "bg-surface2 text-sub"}`}>{s.usage_status === "active" ? "利用中" : "未利用"}</span>
                    <span className="rounded-full bg-surface2 px-2.5 py-0.5 text-[10.5px] font-semibold text-sub">{(listingControl ? LISTING_LABEL : PROFILE_LABEL)[s.listing]}</span>
                  </span>
                </span>
                <span className="shrink-0 text-[12px] font-semibold text-ink" aria-label="店舗ダッシュボードへ"><span className="hidden sm:inline">店舗画面へ </span>›</span>
              </Link>
              {diagnosis && <div className="px-1"><DiagnosisBadge storeId={s.id} state={diagnosis[s.id] ?? null} /></div>}
              {listingControl && s.listing !== "none" && <div className="px-1"><StoreListingButton storeId={s.id} storeName={s.store_name} listed={s.listing === "public"} /></div>}
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav className="mt-6 flex items-center justify-between text-[12.5px]" aria-label="ページ送り">
          {cur > 1 ? <Link href={storeHref(query, cur - 1)} className="inline-flex min-h-[44px] items-center rounded-full border border-line px-4 font-semibold">前へ</Link> : <span />}
          <span className="text-sub" data-testid="store-pager">{page.total}件中 {cur} / {pages} ページ</span>
          {cur < pages ? <Link href={storeHref(query, cur + 1)} className="inline-flex min-h-[44px] items-center rounded-full border border-line px-4 font-semibold">次へ</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
