import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasCompletedRole } from "@/lib/auth/user-roles";
import { nameChangeControlEnabled } from "@/lib/billing/hire-flags";
import { loadSalonHistory, loadSalonRequests } from "@/lib/names/load";
import { requestStatusLabel, targetLabel } from "@/lib/names/names";
import { NameChangeForm, WithdrawButton, type NameTarget } from "@/components/salon-company/name-change-form";
import { logError } from "@/lib/security/log";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

/**
 * 会社名・店舗名の変更申請（サロン側）。登録済みの名称は、サロン側では直接変更できない。
 * 申請（対象・変更希望名・理由）→ 運営が承認／却下 → 承認された場合のみ名称が変わる。申請状況・変更履歴はここで確認できる。
 * ★権限（誰がどの対象を申請できるか）・重複・現在名との照合はDB。画面の出し分けは目安。
 */
export default async function SalonNameChangePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/salon/company/names");
  if (!(await hasCompletedRole(supabase, user.id, "salon"))) redirect("/onboarding/salon");
  const wrap = (c: React.ReactNode) => <main className="mx-auto max-w-[560px] px-5 py-12"><Link href="/salon/company" className="text-[13px] font-semibold text-sub underline">← 会社ダッシュボード</Link><h1 className="mt-4 font-serif text-2xl font-bold text-ink">会社名・店舗名の変更申請</h1>{c}</main>;
  if (!nameChangeControlEnabled()) return wrap(<p className="mt-4 text-[13px] text-sub">この機能はまだ有効になっていません。</p>);

  const [{ data: orgs, error: oe }, { data: stores, error: se }] = await Promise.all([
    supabase.from("salon_organizations").select("id, name").order("name"),
    supabase.from("salon_stores").select("id, organization_id, store_name").order("store_name"),
  ]);
  if (oe || se) { logError("salonNamesPage.load", oe ?? se); return wrap(<p className="mt-4 text-[13px] text-charcoal">情報を取得できませんでした。画面を更新してもう一度お試しください。</p>); }
  const sections = await Promise.all((orgs ?? []).map(async (o) => ({ org: o, requests: await loadSalonRequests(supabase, o.id), history: await loadSalonHistory(supabase, o.id) })));
  if (sections.some((s) => !s.requests.ok && s.requests.reason === "unavailable")) return wrap(<p className="mt-4 text-[13px] text-sub">この機能は準備中です。</p>);

  return wrap(
    <>
      <p className="mt-3 text-[13px] leading-relaxed text-charcoal">登録済みの会社名・店舗名は、この画面からは直接変更できません。変更したい名称と理由を申請してください。運営が確認し、承認された場合のみ名称が変更されます（申請しただけでは変わりません）。契約・請求・スカウト残高はそのまま引き継がれ、すでに発行された請求書の名称は変わりません。</p>
      {sections.map(({ org, requests, history }) => {
        const targets: NameTarget[] = [{ value: `organization:${org.id}`, label: `会社名（${org.name}）`, currentName: org.name }, ...(stores ?? []).filter((s) => s.organization_id === org.id).map((s) => ({ value: `store:${s.id}`, label: `店舗名（${s.store_name}）`, currentName: s.store_name }))];
        return (
          <section key={org.id} className="mt-8" aria-label={org.name}>
            <h2 className="font-serif text-[17px] font-bold text-ink">{org.name}</h2>
            <NameChangeForm targets={targets} />
            <h3 className="mt-6 text-[14px] font-semibold">申請状況</h3>
            {!requests.ok ? <p className="mt-1 text-[12.5px] text-sub">申請状況を取得できませんでした。</p> : requests.data.length === 0 ? <p className="mt-1 text-[12.5px] text-sub">申請はまだありません。</p> : (
              <ul className="mt-2 space-y-2">{requests.data.map((r) => (
                <li key={r.id} className="rounded-xl border border-line bg-surface p-3 text-[12.5px]">
                  <p><b>{requestStatusLabel[r.status]}</b>　{targetLabel(r.target_type)}: {r.current_name} → <b>{r.requested_name}</b></p>
                  <p className="mt-0.5 text-sub">申請 {fmt(r.requested_at)}{r.decided_at ? `／処理 ${fmt(r.decided_at)}` : ""}　理由: {r.reason}</p>
                  {r.decision_note && <p className="mt-0.5 text-charcoal">運営からのメモ: {r.decision_note}</p>}
                  {r.status === "pending" && <WithdrawButton id={r.id} />}
                </li>))}</ul>
            )}
            <h3 className="mt-6 text-[14px] font-semibold">名称の変更履歴</h3>
            {!history.ok ? <p className="mt-1 text-[12.5px] text-sub">履歴を取得できませんでした。</p> : history.data.length === 0 ? <p className="mt-1 text-[12.5px] text-sub">変更履歴はまだありません。</p> : (
              <ul className="mt-2 space-y-1 text-[12px]">{history.data.map((h, i) => <li key={i} className="rounded-xl border border-line bg-surface p-2">{fmt(h.changed_at)}　{targetLabel(h.target_type)}: {h.old_name} → <b>{h.new_name}</b>　理由: {h.reason}</li>)}</ul>
            )}
          </section>
        );
      })}
    </>,
  );
}
