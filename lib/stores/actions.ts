"use server";

import { isShampooStyle } from "@/lib/profile/shampoo";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/security/log";
import { multiStoreRegistrationEnabled } from "@/lib/billing/hire-flags";
import { salonCardBlockMessage } from "@/lib/billing/salon-card-gate";
import { addStores, previewStores, type PreviewRow } from "./register";
import { MAX_STORE_ROWS, type StoreRowInput } from "./csv";

const OFF = "この機能はまだ有効になっていません。";
const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** 操作者が owner/admin の会社（登録先）。複数あるときは先頭ではなく、DBの権限判定に任せるため全て返す。★権限の本体はDB（RPCが owner/admin 以外を拒否）。 */
export async function getRegisterableOrganization(): Promise<{ id: string; name: string } | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: m } = await supabase.from("organization_members").select("organization_id, role").eq("user_id", user.id).in("role", ["company_owner", "company_admin"]).limit(1);
  const orgId = m?.[0]?.organization_id;
  if (!orgId) return null;
  const { data: o } = await supabase.from("salon_organizations").select("id, name").eq("id", orgId).maybeSingle();
  return o ? { id: o.id, name: o.name } : null;
}

function sanitize(rows: unknown): StoreRowInput[] | null {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_STORE_ROWS) return null;
  return rows.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
    return { store_name: s("store_name"), prefecture: s("prefecture"), city: s("city"), street_address: s("street_address"), employee_size_code: s("employee_size_code"), shampoo_style: s("shampoo_style") };
  });
}

export async function previewStoresAction(orgId: string, rows: unknown): Promise<{ ok: true; rows: PreviewRow[] } | { ok: false; error: string }> {
  if (!multiStoreRegistrationEnabled()) return { ok: false, error: OFF };
  const clean = sanitize(rows);
  if (!isUuid(orgId) || !clean) return { ok: false, error: "入力内容をご確認ください。" };
  const missingShampoo = clean.findIndex((row) => !isShampooStyle(row.shampoo_style));
  if (missingShampoo >= 0) return { ok: false, error: `${missingShampoo + 1}件目のシャンプー台を選択してください。` };
  const supabase = await createClient();
  return previewStores({ rpc: (fn, args) => supabase.rpc(fn as never, args as never) as never, log: logError }, orgId, clean);
}

export async function addStoresAction(orgId: string, requestId: string, rows: unknown): Promise<{ ok: true; count: number; repeated: boolean } | { ok: false; error: string }> {
  if (!multiStoreRegistrationEnabled()) return { ok: false, error: OFF };
  const clean = sanitize(rows);
  if (!isUuid(orgId) || !isUuid(requestId) || !clean) return { ok: false, error: "入力内容をご確認ください。" };
  const missingShampoo = clean.findIndex((row) => !isShampooStyle(row.shampoo_style));
  if (missingShampoo >= 0) return { ok: false, error: `${missingShampoo + 1}件目のシャンプー台を選択してください。` };
  const supabase = await createClient();
  const cardBlock = await salonCardBlockMessage(supabase);
  if (cardBlock) return { ok: false, error: cardBlock };
  const r = await addStores({ rpc: (fn, args) => supabase.rpc(fn as never, args as never) as never, log: logError }, orgId, requestId, clean);
  if (!r.ok) return r;
  revalidatePath("/salon/company");
  return { ok: true, count: r.count, repeated: r.repeated };
}
