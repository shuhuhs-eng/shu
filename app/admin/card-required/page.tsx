import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { fmtJst, linkCls, OpsError, PageHead } from "@/components/admin/operations-ui";
import { cardRequiredControlEnabled } from "@/lib/billing/hire-flags";
import { loadCardRequiredStatus } from "@/lib/billing/ledger-loader";
import { stateLabel } from "@/lib/billing/card-required";

/** 運営（責任者のみ）: サロンのカード必須化の状態確認と切替の入口。ここでは何も変更しない。 */
export default async function CardRequiredPage() {
  const { supabase } = await requireAdminOperator("/admin/card-required");
  const wrap = (c: React.ReactNode) => <main className="mx-auto max-w-[760px] px-5 py-10">{c}</main>;
  if (!cardRequiredControlEnabled()) return wrap(<PageHead title="カード必須化" lead="この機能はまだ有効になっていません。" />);
  if (!(await isPlatformAdmin(supabase))) return wrap(<PageHead title="カード必須化" lead="この画面は責任者のみ操作できます。" />);
  const st = await loadCardRequiredStatus(supabase);
  if (!st.ok) return wrap(<><PageHead title="カード必須化" lead="現在の状態を取得できませんでした。" /><OpsError reason={st.reason} /></>);
  const s = st.data;
  return wrap(
    <>
      <PageHead title="カード必須化" lead="サロンの会社がカード登録を済ませるまで、業務機能を止めるかどうかの設定です。変更できるのは責任者のみです（本人のパスワードと理由が必要）。" />
      <p className="mt-5 text-[14px]">現在: <b data-testid="card-required-current">{stateLabel(s.required)}</b></p>
      <dl className="mt-3 grid grid-cols-[14rem_1fr] gap-y-1 text-[13px]">
        <dt className="text-sub">会社 合計 / 登録済み / 未登録</dt><dd>{s.orgs_total} / {s.orgs_ready} / <b>{s.orgs_missing}</b></dd>
        <dt className="text-sub">業務が止まる担当者（ONにした場合）</dt><dd>{s.members_blocked}名</dd>
        <dt className="text-sub">登録できる人がいない未登録会社</dt><dd>{s.missing_without_registrar}社</dd>
        <dt className="text-sub">採用料の自動請求（変更不可）</dt><dd>{s.auto_charge_enabled === "true" ? <b className="text-[#8A2E2E]">ON</b> : "OFF"}　<span className="text-[12px] text-sub">この画面からは変更できません</span></dd>
      </dl>
      {s.missing_sample.length > 0 && <details className="mt-3 text-[12.5px]"><summary className="cursor-pointer">カード未登録の会社（最大30社）</summary><ul className="mt-1 list-disc pl-5">{s.missing_sample.map((m) => <li key={m.name}>{m.name}（{m.members}名）</li>)}</ul></details>}
      <div className="mt-5"><Link className={linkCls} href={`/admin/card-required/confirm?to=${s.required ? "off" : "on"}`}>{s.required ? "OFFにする（確認画面へ）" : "ONにする（確認画面へ）"}</Link></div>
      <h2 className="mt-8 text-[14px] font-semibold">変更履歴（新しい順）</h2>
      {s.changes.length === 0 ? <p className="mt-1 text-[12.5px] text-sub">履歴はまだありません。</p> : <ul className="mt-2 space-y-1 text-[12px]">{s.changes.map((c) => <li key={c.id} className="rounded-xl border border-line bg-surface p-2">{fmtJst(c.changed_at)}　{c.old_value === "true" ? "ON" : "OFF"} → <b>{c.new_value === "true" ? "ON" : "OFF"}</b>　{c.changed_by_email ?? "—"}　{c.note ? `理由: ${c.note}` : "（画面を通さない変更）"}</li>)}</ul>}
    </>,
  );
}
