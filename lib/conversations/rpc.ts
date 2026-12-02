import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mapConversationError } from "@/lib/conversations/shared";

type Supa = Pick<SupabaseClient, "rpc">;
export type Result<T> = { ok: true; data: T } | { ok: false; reason: "not_found" | "forbidden" | "error"; message: string };

/** RPCを呼び、例外を日本語の結果に変える。取得失敗を「0件」と見せない。 */
export async function crpc<T>(supabase: Supa, fn: string, args: Record<string, unknown> = {}): Promise<Result<T>> {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      const m = String(error.message ?? "");
      const reason = m.includes("conv_not_found") || m.includes("login required") ? "not_found" : m.includes("forbidden") ? "forbidden" : "error";
      const missing = error.code === "42883" || error.code === "PGRST202"; // 0134未適用のDB: ログを溢れさせない
      if (reason === "error" && !m.includes("conv_") && !missing) console.error("[conversations] RPC failed", { fn, code: error.code, message: m });
      return { ok: false, reason, message: mapConversationError(m) };
    }
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, reason: "error", message: mapConversationError("") };
  }
}
