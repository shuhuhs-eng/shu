"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { INVITE_LINK_ERROR, INVITE_NEXT_PATH, parseInviteHash, parseInviteQuery } from "@/lib/auth/invite-link";

export function SetPasswordGate() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function proceed() {
    setBusy(true); setError(null);
    const q = parseInviteQuery(window.location.search);
    const h = parseInviteHash(window.location.hash);
    if (!q.ok && !h.ok) { setError(INVITE_LINK_ERROR); setBusy(false); return; }
    try {
      const auth = createClient().auth;
      // (A) token_hash: ボタンを押した時だけ消費する。(B) 旧形式のハッシュ: すでに発行済みのトークンからセッションを作る。
      const { error: e } = q.ok ? await auth.verifyOtp({ token_hash: q.tokenHash, type: q.type }) : await auth.setSession({ access_token: (h as { ok: true; accessToken: string; refreshToken: string }).accessToken, refresh_token: (h as { ok: true; accessToken: string; refreshToken: string }).refreshToken });
      if (e) { setError(INVITE_LINK_ERROR); setBusy(false); return; }
      window.history.replaceState(null, "", window.location.pathname);   // トークンをURLから消す
      window.location.assign(INVITE_NEXT_PATH);
    } catch {
      setError(INVITE_LINK_ERROR); setBusy(false);
    }
  }

  return (
    <div className="mt-5 space-y-3">
      {error && <p role="alert" className="rounded-xl border border-line bg-surface2 px-4 py-3 text-[13px] leading-relaxed text-charcoal" data-testid="invite-link-error">{error}</p>}
      <button type="button" onClick={proceed} disabled={busy} className="min-h-[44px] rounded-xl bg-ink px-5 text-[14px] font-bold text-white disabled:opacity-60" data-testid="invite-link-continue">続ける</button>
    </div>
  );
}
