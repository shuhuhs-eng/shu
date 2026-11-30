"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { INVITE_LINK_ERROR, INVITE_NEXT_PATH, parseInviteHash } from "@/lib/auth/invite-link";

export function SetPasswordGate() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function proceed() {
    setBusy(true); setError(null);
    const h = parseInviteHash(window.location.hash);
    if (!h.ok) { setError(INVITE_LINK_ERROR); setBusy(false); return; }
    try {
      const { error: e } = await createClient().auth.setSession({ access_token: h.accessToken, refresh_token: h.refreshToken });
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
