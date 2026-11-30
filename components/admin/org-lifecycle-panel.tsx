"use client";

import { useActionState } from "react";
import { deleteOrgAction, resumeOrgAction, suspendOrgAction, type LifecycleState } from "@/lib/admin/lifecycle-actions";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { REASON_MAX, tableLabel } from "@/lib/org/lifecycle";
import type { Lifecycle } from "@/lib/org/lifecycle";

const box = "mt-1 w-full rounded border border-line bg-white px-3 py-2 text-[13px]";
const fmt = (iso: string) => new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });

function Fields({ orgId, state, reasonLabel }: { orgId: string; state: LifecycleState; reasonLabel: string }) {
  return (
    <>
      <input type="hidden" name="organizationId" value={orgId} />
      <label className="block text-[12px] font-semibold">{reasonLabel}（必須・{REASON_MAX}文字まで）<textarea name="reason" required maxLength={REASON_MAX} rows={2} className={box} /></label>
      <label className="block text-[12px] font-semibold">本人確認: あなたのログインパスワード<input name="password" type="password" required autoComplete="current-password" className={box} /></label>
      <TurnstileWidget resetKey={state} />
    </>
  );
}
function Msg({ state }: { state: LifecycleState }) {
  return (<>
    {state.error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{state.error}</p>}
    {state.success && <p role="status" className="rounded border border-green-300 bg-green-50 px-3 py-2 text-[12.5px] text-green-800">{state.success}（画面を更新すると反映されます）</p>}
  </>);
}

/** 法人の利用停止・再開／完全削除（運営責任者のみ。DBが権限・状態を再確認する）。 */
export function OrgLifecyclePanel({ data }: { data: Lifecycle }) {
  const [sus, susAction, susPending] = useActionState<LifecycleState, FormData>(suspendOrgAction, {});
  const [res, resAction, resPending] = useActionState<LifecycleState, FormData>(resumeOrgAction, {});
  const [del, delAction, delPending] = useActionState<LifecycleState, FormData>(deleteOrgAction, {});
  const btn = "min-h-[44px] rounded-full px-5 text-[13px] font-semibold text-white disabled:opacity-50";
  return (
    <section className="mt-8 rounded-2xl border border-line bg-surface p-5" data-testid="org-lifecycle">
      <h2 className="font-serif text-[16px] font-bold text-ink">法人の利用停止・再開／完全削除</h2>
      <p className="mt-2 text-[12.5px] leading-relaxed text-sub">
        状態：<b className={data.suspended ? "text-[#8A2E2E]" : "text-ink"}>{data.suspended ? "利用停止中" : "利用中"}</b>
        {data.suspended && data.suspended_at ? `（${fmt(data.suspended_at)}／${data.suspended_by_email ?? "—"}／理由: ${data.suspended_reason ?? ""}）` : ""}
        　掲載中の店舗 {data.stores_listed} / {data.stores_total}
      </p>

      {!data.suspended ? (
        <form action={susAction} className="mt-3 space-y-2 rounded-xl border border-line bg-white p-3">
          <p className="text-[12.5px] leading-relaxed">利用停止すると、<b>全店舗を非掲載</b>にします。停止中は、サロン側から再掲載・店舗追加・スカウト送信・新規購入・新規の採用活動ができません（DBで強制）。請求書の確認・お支払いはできます。スカウト残高・請求書・入金・採用の履歴は保持されます。</p>
          <Fields orgId={data.organization_id} state={sus} reasonLabel="停止の理由" />
          <Msg state={sus} />
          <button type="submit" disabled={susPending} className={`${btn} bg-[#8A2E2E]`}>{susPending ? "停止しています…" : "利用停止する"}</button>
        </form>
      ) : (
        <form action={resAction} className="mt-3 space-y-2 rounded-xl border border-line bg-white p-3">
          <p className="text-[12.5px] leading-relaxed">利用を再開します。<b>店舗は自動では掲載されません</b>（サロン側で店舗ごとに再掲載します）。</p>
          <Fields orgId={data.organization_id} state={res} reasonLabel="再開の理由" />
          <Msg state={res} />
          <button type="submit" disabled={resPending} className={`${btn} bg-ink`}>{resPending ? "再開しています…" : "利用を再開する"}</button>
        </form>
      )}

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-[13.5px] font-bold text-ink">完全削除（テスト法人用）</h3>
        {data.delete_blockers.length > 0 ? (
          <div className="mt-2 text-[12.5px]">
            <p className="rounded border border-[#B8860B]/50 bg-[#B8860B]/10 px-3 py-2">保存すべき履歴があるため、完全削除できません。</p>
            <ul className="mt-2 list-disc pl-5">{data.delete_blockers.map((b) => <li key={b.table}>{tableLabel(b.table)}：{b.count}件</li>)}</ul>
          </div>
        ) : !data.suspended ? (
          <p className="mt-2 text-[12.5px] text-sub">完全削除は、利用停止中の法人だけが対象です。先に利用停止してください。</p>
        ) : (
          <form action={delAction} className="mt-2 space-y-2 rounded-xl border border-[#C24545]/50 bg-white p-3">
            <p className="text-[12.5px] leading-relaxed">保存すべき履歴（請求・決済・採用・スカウト等）はありません。<b className="text-[#8A2E2E]">削除すると元に戻せません。</b>他の法人・美容師・ログインアカウントには影響しません。</p>
            {data.delete_removable.length > 0 && <p className="text-[12px] text-sub">一緒に消えるもの：{data.delete_removable.map((r) => `${tableLabel(r.table)} ${r.count}件`).join("、")}</p>}
            <Fields orgId={data.organization_id} state={del} reasonLabel="削除の理由" />
            <label className="block text-[12px] font-semibold">確認のため、法人名「{data.name}」をもう一度入力<input name="confirmName" required autoComplete="off" className={box} /></label>
            <Msg state={del} />
            <button type="submit" disabled={delPending} className={`${btn} bg-[#8A2E2E]`}>{delPending ? "削除しています…" : "この法人を完全に削除する"}</button>
          </form>
        )}
      </div>

      {data.events.length > 0 && (
        <div className="mt-5 border-t border-line pt-3">
          <h3 className="text-[12.5px] font-bold text-ink">操作履歴</h3>
          <ul className="mt-1 space-y-1 text-[12px]">{data.events.map((e, i) => <li key={i} className="rounded-xl border border-line bg-white p-2">{fmt(e.at)}　{e.action === "suspend" ? "利用停止" : e.action === "resume" ? "利用再開" : "完全削除"}{e.action === "suspend" && e.unlisted_count !== null ? `（${e.unlisted_count}店舗を非掲載）` : ""}／{e.actor_email ?? "—"}／理由: {e.reason}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
