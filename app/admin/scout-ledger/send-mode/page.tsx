import Link from "next/link";
import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { isPlatformAdmin } from "@/lib/admin/is-admin";
import { fmtJst, OpsError, PageHead } from "@/components/admin/operations-ui";
import { scoutLedgerEnabled } from "@/lib/billing/hire-flags";
import { loadSendModeStatus } from "@/lib/billing/ledger-loader";
import { blockers, changeKind, currentLabel, effectLines, isMode, MODE_DESC, MODE_LABEL } from "@/lib/scouts/send-mode";
import { SendModeForm } from "@/components/admin/send-mode-form";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** 送信方式の変更: 確認画面。責任者のみ。ここでは何も変更しない（変更は下のフォームの送信でだけ行う）。 */
export default async function SendModeConfirmPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { supabase } = await requireAdminOperator("/admin/scout-ledger/send-mode");
  const wrap = (children: React.ReactNode) => <main className="mx-auto max-w-[720px] px-5 py-10">{children}</main>;
  if (!scoutLedgerEnabled()) return wrap(<PageHead title="送信方式の変更" lead="この機能はまだ有効になっていません。" />);
  if (!(await isPlatformAdmin(supabase))) return wrap(<PageHead title="送信方式の変更" lead="この画面は責任者のみ操作できます。" />);
  const st = await loadSendModeStatus(supabase);
  if (!st.ok) return wrap(<><PageHead title="送信方式の変更" lead="現在の状態を取得できませんでした。" /><OpsError reason={st.reason} /></>);
  const s = st.data; const to = typeof sp.to === "string" && isMode(sp.to) && sp.to !== s.mode ? sp.to : null;
  if (!to) return wrap(<><PageHead title="送信方式の変更" lead="変更先の方式を選んでください。" /><p className="mt-4 text-[13px]">現在: <b>{currentLabel(s)}</b></p><Link href="/admin/scout-ledger" className="mt-4 inline-block text-[13px] underline">台帳の画面へ戻る</Link></>);
  const kind = changeKind(s, to); const stop = blockers(s, to);
  const verb = kind === "pause" ? "一時停止する" : kind === "resume" ? `再開する（${MODE_LABEL[to]}）` : `${MODE_LABEL[to]}に切り替える`;
  return wrap(
    <>
      <PageHead title="送信方式の変更（確認）" lead="内容を確認してください。この画面では、まだ何も変更されていません。" />
      <dl className="mt-5 grid grid-cols-[8rem_1fr] gap-y-2 text-[13px]">
        <dt className="text-sub">現在</dt><dd><b>{currentLabel(s)}</b>（世代 {s.epoch}・最終変更 {s.changed_at ? fmtJst(s.changed_at) : "—"}）</dd>
        <dt className="text-sub">変更後</dt><dd><b>{verb}</b><span className="block text-[12px] text-sub">{MODE_DESC[to]}</span></dd>
        <dt className="text-sub">現在の残高</dt><dd>台帳 {s.snapshot.ledger_sum}通（無料分 {s.snapshot.ledger_free_sum}／購入分 {s.snapshot.ledger_paid_sum}）・旧追加枠 {s.snapshot.legacy_additional}通・台帳の行 {s.snapshot.ledger_entries}件</dd>
      </dl>
      <h2 className="mt-6 text-[14px] font-semibold">変更で起きること</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[12.5px] leading-relaxed text-charcoal">{effectLines(s, to).map((l) => <li key={l}>{l}</li>)}</ul>
      {stop.length > 0 && <div role="alert" className="mt-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-[12.5px] text-red-800"><b>現在は変更できません</b><ul className="mt-1 list-disc pl-5">{stop.map((l) => <li key={l}>{l}</li>)}</ul></div>}
      <SendModeForm to={to} expectedMode={s.mode} expectedEpoch={s.epoch} disabled={stop.length > 0} />
    </>,
  );
}
