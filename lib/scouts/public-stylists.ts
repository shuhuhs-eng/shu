import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { AVATAR_SIGNED_URL_EXPIRES_IN } from "@/lib/storage/avatar";

/**
 * サロン向けの候補一覧（get_public_stylists_for_scout）を、店舗を指定して取得する。
 * 0070（確定方針）適用後は p_store_id を受け取り、その店舗に承認された実年齢だけが含まれる。
 * 0070が未適用のDBには引数付きの関数が無い（PostgREST PGRST202）ため、その場合に限り従来の引数なしで取得し直す
 * （適用順の途中でも一覧が空にならないようにするため。この場合は年齢情報は含まれない＝何も開示されない）。
 * storeId=null は店舗共通の一覧（/salon/stylists、0139）。店舗に承認された実年齢は含まれない。
 */
export async function fetchPublicStylistsForScout(supabase: SupabaseClient<Database>, storeId: string | null) {
  const first = await supabase.rpc("get_public_stylists_for_scout", { p_store_id: storeId });
  const result = first.error?.code === "PGRST202" ? await supabase.rpc("get_public_stylists_for_scout") : first;
  if (!result.data?.length) return result;
  const shampooStyles = await fetchPublicStylistShampoo(supabase, result.data.map((stylist) => stylist.stylist_user_id));
  return { ...result, data: result.data.map((stylist) => ({ ...stylist, shampoo_style: shampooStyles[stylist.stylist_user_id] ?? null })) };
}

export async function fetchPublicStylistShampoo(supabase: SupabaseClient<Database>, ids: string[]): Promise<Record<string, string>> {
  const requests = [];
  for (let i = 0; i < ids.length; i += 200) {
    requests.push(supabase.rpc("get_public_stylist_shampoo", { p_ids: ids.slice(i, i + 200) }));
  }
  const results = await Promise.all(requests);
  const styles: Record<string, string> = {};
  for (const { data } of results) {
    for (const row of data ?? []) {
      if (row.shampoo_style) styles[row.stylist_id] = row.shampoo_style;
    }
  }
  return styles;
}

/**
 * 公開美容師のプロフィール画像の署名付きURL（stylist_user_id → URL）。avatar_path が返る（0070適用後）美容師だけ。
 * 取得できなかった画像は含めない（表示側は頭文字の代替表示になる）。
 */
export async function signPublicStylistAvatars(
  supabase: SupabaseClient<Database>,
  stylists: ReadonlyArray<{ stylist_user_id: string; avatar_path?: string | null }>,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const entries = stylists.filter((s) => s.avatar_path).map((s) => ({ id: s.stylist_user_id, path: s.avatar_path as string }));
  if (entries.length === 0) return out;
  const { data: signed } = await supabase.storage.from("avatars").createSignedUrls(entries.map((e) => e.path), AVATAR_SIGNED_URL_EXPIRES_IN);
  for (const row of signed ?? []) {
    const entry = entries.find((e) => e.path === row.path);
    if (entry && row.signedUrl && !row.error) out.set(entry.id, row.signedUrl);
  }
  return out;
}
