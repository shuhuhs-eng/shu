import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { OpsError, PageHead } from "@/components/admin/operations-ui";
import { cardRequiredControlEnabled } from "@/lib/billing/hire-flags";
import { loadCardRequiredStatus } from "@/lib/billing/ledger-loader";
import { effectLines, stateLabel } from "@/lib/billing/card-required";
import { CardRequiredForm } from "@/components/admin/card-required-form";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** カード必須化の変更: 確認画面。責任者のみ。ここでは何も変更しない（変更はフォームの送信でだけ行う）。 */
export default async function CardRequiredConfirmPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase } = await requireAdminOperator("/admin/card-required/confirm");
  const wrap = (c: React.ReactNode) => <main className="mx-auto max-w-[720px] px-5 py-10">{c}</main>;
  if (!cardRequiredControlEnabled()) return wrap(<PageHead title="カード必須化の変更" lead="この機能はまだ有効になっていません。" />);
  if (!(await isPlatformAdmin(supabase))) return wrap(<PageHead title="カード必須化の変更" lead="この画面は責任者のみ操作できます。" />);
  const st = await loadCardRequiredStatus(supabase);
  if (!st.ok) return wrap(<><PageHead title="カード必須化の変更" lead="現在の状態を取得できませんでした。" /><OpsError reason={st.reason} /></>);
  const s = st.data; const to = sp.to === "on" ? true : sp.to === "off" ? false : null;
  if (to === null || to === s.required) return wrap(<><PageHead title="カード必須化の変更" lead={to === s.required ? "すでにその設定です。" : "変更先を選んでください。"} /><Link href="/admin/card-required" className="mt-4 inline-block text-[13px] underline">状態の画面へ戻る</Link></>);
  return wrap(
    <>
      <PageHead title={`カード必須化を${to ? "ONにする" : "OFFにする"}（確認）`} lead="内容を確認してください。この画面では、まだ何も変更されていません。" />
      <dl className="mt-5 grid grid-cols-[8rem_1fr] gap-y-2 text-[13px]"><dt className="text-sub">現在</dt><dd><b>{stateLabel(s.required)}</b></dd><dt className="text-sub">変更後</dt><dd><b>{stateLabel(to)}</b></dd>
        <dt className="text-sub">自動請求</dt><dd>{s.auto_charge_enabled === "true" ? "ON" : "OFF"}（この変更では変わりません）</dd></dl>
      <h2 className="mt-6 text-[14px] font-semibold">変更で起きること</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[12.5px] leading-relaxed text-charcoal">{effectLines(s, to).map((l) => <li key={l}>{l}</li>)}</ul>
      {to && s.missing_sample.length > 0 && <details className="mt-3 text-[12.5px]"><summary className="cursor-pointer">止まる会社（最大30社）</summary><ul className="mt-1 list-disc pl-5">{s.missing_sample.map((m) => <li key={m.name}>{m.name}（{m.members}名）</li>)}</ul></details>}
      <CardRequiredForm to={to ? "on" : "off"} expectedRequired={s.required} expectedMissing={s.orgs_missing} missing={s.orgs_missing} />
    </>,
  );
}
