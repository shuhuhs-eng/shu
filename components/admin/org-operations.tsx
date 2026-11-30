import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { nameChangeControlEnabled, orgLifecycleControlEnabled, storeListingControlEnabled } from "@/lib/billing/hire-flags";
import { loadAdminHistory } from "@/lib/names/load";
import { loadBillingNameStatus } from "@/lib/names/billing";
import { loadLifecycle, lifecycleFailureText } from "@/lib/org/lifecycle";
import { targetLabel } from "@/lib/names/names";
import { formatDateTime } from "@/lib/contracts/format";
import { OrgLifecyclePanel } from "@/components/admin/org-lifecycle-panel";
import { BillingNamePanel } from "@/components/admin/billing-name-panel";
import { DirectRenameForm } from "@/components/admin/direct-rename-form";

/**
 * 運営責任者向けの会社の操作（利用停止・再開・完全削除／会社名・店舗名の変更／請求先名称の確認）。
 * 2つの会社詳細画面（/admin/companies/[id]・/admin/salons/[id]）で共通に使う。
 * ★呼び出し側のページが責任者（is_platform_admin）だけを通す。DBも各操作で責任者・理由を再確認し、
 *   パスワードの本人確認は各フォームのサーバー処理で行う。フラグがオフ、または対応するDBが未適用のときは、その部分を出さない。
 */
/** フラグの状態の説明（値そのものは出さず、未設定／長さ／前後の空白の有無だけ）。 */
function lifecycleFlagState(): string {
  const v = process.env.ORG_LIFECYCLE_CONTROL_ENABLED;
  if (v === undefined) return "未設定";
  return `設定あり・${v.length}文字${v !== v.trim() ? "・前後に空白または改行あり" : ""}`;
}
export async function OrgOperations({ supabase, organizationId, orgName, stores }: { supabase: Pick<SupabaseClient, "rpc">; organizationId: string; orgName: string; stores: { id: string; store_name: string }[] | null }) {
  const nameControl = nameChangeControlEnabled();
  const [lifecycle, nameHistory, billingName] = await Promise.all([
    orgLifecycleControlEnabled() ? loadLifecycle(supabase, organizationId) : null,
    nameControl ? loadAdminHistory(supabase, organizationId) : null,
    nameControl ? loadBillingNameStatus(supabase, organizationId) : null,
  ]);
  return (
    <div data-testid="org-operations">
      {lifecycle === null ? (
        <section className="mt-8" aria-label="法人の利用停止・削除" data-testid="org-lifecycle-diagnostic">
          <p className="eyebrow mb-1">法人の利用停止・完全削除（責任者）</p>
          <p className="rounded-xl border border-line bg-surface p-3 text-[12px] leading-relaxed text-sub">この機能は表示されていません。原因: 環境変数 ORG_LIFECYCLE_CONTROL_ENABLED の値が「1」ではありません（{lifecycleFlagState()}）。値は半角の 1 だけが有効です（前後の空白・改行・true は無効）。設定後は再デプロイが必要です。</p>
        </section>
      ) : lifecycle.ok ? <OrgLifecyclePanel data={lifecycle.data} /> : (
        <section className="mt-8" aria-label="法人の利用停止・削除" data-testid="org-lifecycle-diagnostic">
          <p className="eyebrow mb-1">法人の利用停止・完全削除（責任者）</p>
          <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-[12px] leading-relaxed text-red-800">利用停止・削除の情報を読み込めないため、操作を表示できません。原因: {lifecycleFailureText(lifecycle)}</p>
        </section>
      )}
      {nameControl && stores !== null && (
        <section className="mt-8" aria-label="名称の管理">
          <p className="eyebrow mb-1">名称の管理（責任者）</p>
          <p className="mb-3 text-[12px] leading-relaxed text-sub">サロン側は名称を直接変更できません（申請→承認）。責任者は必要に応じてここから直接変更できます。契約・請求・スカウト残高の紐付けは変わらず、発行済みの請求書の名称も変わりません。申請中の対象は、先に <Link href="/admin/name-changes" className="underline">申請の画面</Link> で処理してください。</p>
          <details className="rounded-xl border border-line bg-surface p-3 text-[13px]"><summary className="cursor-pointer font-semibold">会社名を直接変更する（現在: {orgName}）</summary><DirectRenameForm targetType="organization" organizationId={organizationId} currentName={orgName} /></details>
          {stores.length > 0 && (
            <details className="mt-2 rounded-xl border border-line bg-surface p-3 text-[13px]"><summary className="cursor-pointer font-semibold">店舗名を直接変更する（{stores.length}店舗）</summary>
              <ul className="mt-2 space-y-2">{stores.map((s) => <li key={s.id}><DirectRenameForm targetType="store" organizationId={organizationId} storeId={s.id} currentName={s.store_name} /></li>)}</ul></details>
          )}
          <h3 className="mt-4 text-[13px] font-semibold">請求先名称の確認</h3>
          {billingName?.ok === true ? <div className="mt-2"><BillingNamePanel status={billingName.data} /></div> : <p className="mt-1 text-[12px] text-sub">請求先名称の状態を取得できませんでした。</p>}
          <h3 className="mt-4 text-[13px] font-semibold">名称の変更履歴</h3>
          {nameHistory === null || !nameHistory.ok ? <p className="mt-1 text-[12px] text-sub">履歴を取得できませんでした。</p> : nameHistory.data.length === 0 ? <p className="mt-1 text-[12px] text-sub">変更履歴はまだありません。</p> : (
            <ul className="mt-1 space-y-1 text-[12px]">{nameHistory.data.map((h) => <li key={h.id} className="rounded-xl border border-line bg-surface p-2">{formatDateTime(h.changed_at)}　{targetLabel(h.target_type)}: {h.old_name} → <b>{h.new_name}</b>　{h.source === "direct" ? "直接変更" : "申請の承認"}／変更者 {h.changed_by_email ?? "—"}{h.requested_by_email ? `／申請者 ${h.requested_by_email}` : ""}／理由: {h.reason}</li>)}</ul>
          )}
          {storeListingControlEnabled() && <p className="mt-2 text-[11.5px] text-sub">掲載の状態は、サロン側の店舗一覧で店舗ごとに操作します（運営側からは変更しません）。</p>}
        </section>
      )}
    </div>
  );
}
