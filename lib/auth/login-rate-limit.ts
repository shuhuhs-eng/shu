import { LOGIN_RATE_LIMITS } from "@/lib/rate-limit/config";
import { checkSharedRateLimit, reserveSlot, type SlotReservation } from "@/lib/rate-limit/shared-rate-limiter";
import type { RateLimitResult, SlotOutcome } from "@/lib/rate-limit/memory-rate-limiter";
import { isInvalidCredentialsError, type AuthErrorLike } from "@/lib/auth/errors";

export type LoginLimitResult =
  | {
      allowed: true;
      /** パスワード照合の結果が分かったら1回だけ呼ぶ（loginSlotOutcome の値を渡す）。呼ばれなければ期限で枠から外れる。 */
      settle: (outcome: SlotOutcome) => Promise<void>;
    }
  | { allowed: false; scope: "email" | "email_busy" | "ip"; retryAfterSeconds: number };

export type LoginLimitDeps = {
  checkIp?: (key: string, limit: number, windowMs: number) => Promise<RateLimitResult>;
  reserve?: (key: string, limits: Parameters<typeof reserveSlot>[1]) => Promise<SlotReservation>;
};

/**
 * ログインのアプリ側レート制限（設定は lib/rate-limit/config.ts の LOGIN_RATE_LIMITS）。
 *   1. IP単位（check_rate_limit）: すべての試行を数える安全弁。ここで止まった要求はメール単位の枠へ到達しない。
 *   2. メール単位（予約方式 reserve_rate_limit_slot）: 照合の結果で確定(confirm)/返却(release)する。
 *      確定するのは「メール・パスワードが違う」ときだけ（loginSlotOutcome）。
 */
export async function checkLoginRateLimit(
  input: { ip: string; email: string },
  deps: LoginLimitDeps = {},
): Promise<LoginLimitResult> {
  const checkIp = deps.checkIp ?? checkSharedRateLimit;
  const reserve = deps.reserve ?? reserveSlot;
  const L = LOGIN_RATE_LIMITS;

  const ipResult = await checkIp(`login:ip:${input.ip}`, L.perIp, L.windowMs);
  if (!ipResult.allowed) return { allowed: false, scope: "ip", retryAfterSeconds: ipResult.retryAfterSeconds };

  // 旧来の `login:email:`（check_rate_limit。照合前に数えていた）とは別のキー空間・別のテーブル。
  const slot = await reserve(`login:email2:${input.email.toLowerCase()}`, {
    confirmedLimit: L.perEmail,
    inflightLimit: L.perEmailInflight,
    windowMs: L.windowMs,
    pendingTtlMs: L.pendingTtlMs,
  });
  if (!slot.allowed) {
    return { allowed: false, scope: slot.reason === "busy" ? "email_busy" : "email", retryAfterSeconds: slot.retryAfterSeconds };
  }
  return { allowed: true, settle: slot.settle };
}

/** パスワード照合の結果から、メール単位の予約を確定するか返却するかを決める（null = 成功）。 */
export function loginSlotOutcome(error: AuthErrorLike | null): SlotOutcome {
  return error && isInvalidCredentialsError(error) ? "confirm" : "release";
}

/** 制限時の案内。制限の種類と再試行できるまでの目安を示す。 */
export function loginRateLimitMessage(r: Extract<LoginLimitResult, { allowed: false }>): string {
  if (r.scope === "email_busy") {
    return "このメールアドレスで別のログインを確認しています。数秒後に、もう一度お試しください。";
  }
  const minutes = Math.max(1, Math.ceil(r.retryAfterSeconds / 60));
  return `ログイン試行が多すぎます。約${minutes}分後に、もう一度お試しください。`;
}
