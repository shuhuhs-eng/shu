"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { cancelIssuanceAction, issueSalonAccountAction, resendSetPasswordAction, resumeIssuanceAction } from "@/lib/admin/salon-issue-actions";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import type { IssueResult } from "@/lib/admin/salon-issue";
import { REGISTRATION_PLANS, type RegistrationPlanCode } from "@/lib/billing/scout-credit-rules";

export type IssuanceRow = { request_id: string; email: string; display_name: string; plan_label: string; status: "pending" | "issued" | "linked" | "cancelled"; created_at: string };
const STATUS: Record<IssuanceRow["status"], string> = { pending: "手続き中（アカウント未作成）", issued: "発行済み（会社の登録待ち）", linked: "会社の登録まで完了", cancelled: "取消" };

/** 運営（責任者）: サロンアカウントの発行。登録料は本部が直接徴収する（この画面では決済しない）。 */
export function SalonIssueForm({ rows }: { rows: IssuanceRow[] }) {
  const [email, setEmail] = useState(""); const [name, setName] = useState(""); const [plan, setPlan] = useState<RegistrationPlanCode | "">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const reqId = useRef<{ key: string; id: string } | null>(null);   // 同じ内容の再実行は同じ requestId（二重発行しない）
  const supersedeId = useRef<string | null>(null);   // 入力を訂正したとき、訂正前の未完了の発行（取り消してから作り直す）
  const busy = useRef(false);                          // 実行中の二重送信を止める
  const captchaBox = useRef<HTMLDivElement>(null);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [blockedUntil, setBlockedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (blockedUntil <= Date.now()) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [blockedUntil]);
  const waiting = Math.max(0, Math.ceil((blockedUntil - now) / 1000));
  const key = `${email.trim().toLowerCase()}|${name.trim()}|${plan}`;
  const rid = () => { if (!reqId.current || reqId.current.key !== key) { if (reqId.current && !supersedeId.current) supersedeId.current = reqId.current.id; reqId.current = { key, id: crypto.randomUUID() }; } return reqId.current.id; };
  // Turnstile のトークン（1回限り）。実行のたびに読み取り、実行後は必ず取り直す。
  const token = () => captchaBox.current?.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]')?.value || undefined;
  const run = (fn: (captchaToken: string | undefined) => Promise<IssueResult>, after?: (r: IssueResult) => void) => {
    if (busy.current) return; busy.current = true;
    start(async () => {
      try { const r = await fn(token()); setMsg({ ok: r.ok, text: r.message }); if (r.retryAfterSec) { const t = Date.now() + r.retryAfterSec * 1000; setBlockedUntil(t); setNow(Date.now()); } after?.(r); }
      catch { setMsg({ ok: false, text: "通信に失敗しました。画面の状況を確認し、少し待ってからもう一度お試しください（同じ操作は二重には実行されません）。" }); }
      finally { busy.current = false; setCaptchaReset((n) => n + 1); }
    });
  };
  const q = plan ? REGISTRATION_PLANS[plan] : null;
  return (
    <>
      <form className="mt-5 space-y-3 rounded-2xl border border-line bg-surface p-5" onSubmit={(e) => {
        e.preventDefault(); if (!plan || !q) return;
        if (!window.confirm(`${email} に「${q.label}」（初回スカウト${q.initialGrant}件）でアカウントを発行し、パスワード設定のメールを送ります。よろしいですか？`)) return;
        const id = rid(), sup = supersedeId.current ?? undefined;
        run((captchaToken) => issueSalonAccountAction({ requestId: id, email, displayName: name, plan, captchaToken, supersedes: sup }), (r) => {
          if (r.superseded) supersedeId.current = null;
          if (r.requestId && reqId.current && r.requestId !== reqId.current.id) reqId.current = { key, id: r.requestId };   // 既存の同じ内容の発行を引き継いだ
          if (r.ok && r.settled) { setEmail(""); setName(""); setPlan(""); reqId.current = null; supersedeId.current = null; }
        });
      }}>
        <label className="block text-[12px] text-ink">メールアドレス（担当者）<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border border-line bg-surface px-3 text-[13px]" autoComplete="off" /></label>
        <label className="block text-[12px] text-ink">サロン名（後から変更できます）<input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 block min-h-[44px] w-full rounded-lg border border-line bg-surface px-3 text-[13px]" /></label>
        <fieldset className="text-[12px] text-ink"><legend>登録区分（本部が選択）</legend>
          {(Object.keys(REGISTRATION_PLANS) as RegistrationPlanCode[]).map((k) => (
            <label key={k} className="mt-1 flex min-h-[44px] items-center gap-2"><input type="radio" name="plan" checked={plan === k} onChange={() => setPlan(k)} />{REGISTRATION_PLANS[k].label}（登録料 税込{REGISTRATION_PLANS[k].feeInclTax.toLocaleString("ja-JP")}円・初回スカウト{REGISTRATION_PLANS[k].initialGrant}件）</label>))}
        </fieldset>
        <p className="text-[11px] text-sub">登録料は本部が直接徴収します（この画面では決済しません）。初回スカウトは、サロンが店舗登録を終えた時点で、選んだ区分の件数が付与の対象になります。</p>
        <div ref={captchaBox}><TurnstileWidget resetKey={captchaReset} /></div>
        <button type="submit" disabled={pending || !plan || !email || !name || waiting > 0} className="min-h-[44px] rounded-full bg-ink px-6 text-[13px] font-semibold text-white disabled:opacity-40">{pending ? "発行中…" : waiting > 0 ? `あと${waiting}秒お待ちください` : "アカウントを発行する"}</button>
        <p className="text-[11px] text-sub">入力を間違えたときは、訂正してもう一度押してください（訂正前の未完了の発行は自動で取り消され、アカウントは重複しません）。途中で失敗しても、同じ内容で押すと続きから再開します。</p>
        {msg && <p role="status" className={`text-[12.5px] ${msg.ok ? "text-[#2E8B7F]" : "text-[#8A2E2E]"}`}>{msg.text}</p>}
      </form>
      <h2 className="mt-8 font-serif text-lg font-bold text-ink">発行の状況</h2>
      {rows.length === 0 ? <p className="mt-2 text-[12.5px] text-sub">まだ発行していません。</p> : (
        <ul className="mt-2 space-y-2">{rows.map((r) => (
          <li key={r.request_id} className="rounded-2xl border border-line bg-surface p-4 text-[12.5px]">
            <p className="break-words font-semibold text-ink">{r.display_name}　<span className="font-normal text-sub">{r.email}</span></p>
            <p className="mt-1 text-sub">{r.plan_label}／{STATUS[r.status]}</p>
            {(r.status === "issued" || r.status === "pending") && (
              <p className="mt-2 flex flex-wrap gap-2">
                {r.status === "pending" && <button type="button" disabled={pending || waiting > 0} className="min-h-[44px] rounded-full border border-line px-4 font-semibold" onClick={() => run((captchaToken) => resumeIssuanceAction({ requestId: r.request_id, captchaToken }))}>続きから再開</button>}
                {r.status === "issued" && <button type="button" disabled={pending || waiting > 0} className="min-h-[44px] rounded-full border border-line px-4 font-semibold" onClick={() => run((captchaToken) => resendSetPasswordAction({ requestId: r.request_id, captchaToken }))}>{waiting > 0 ? `再送まであと${waiting}秒` : "メールだけを再送"}</button>}
                <button type="button" disabled={pending} className="min-h-[44px] rounded-full border border-line px-4 font-semibold text-[#8A2E2E]" onClick={() => { const reason = window.prompt("取り消す理由（必須）"); if (!reason) return; run(() => cancelIssuanceAction({ requestId: r.request_id, reason })); }}>発行を取り消す</button>
              </p>)}
          </li>))}</ul>)}
    </>
  );
}
