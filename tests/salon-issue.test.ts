import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { cancelIssuance, issueSalonAccount, resendSetPassword, type IssueDeps } from "../lib/admin/salon-issue";

const RID = "11111111-1111-4111-8111-111111111111";
function fake(opts: { beginStatus?: string; attachError?: string; beginError?: string; mailFail?: boolean; unused?: boolean; list?: unknown[]; cancelData?: unknown } = {}) {
  const calls: string[] = [];
  const d: IssueDeps = {
    rpc: async (n, a) => {
      calls.push("rpc:" + n);
      if (n === "admin_salon_issue_begin") return opts.beginError ? { data: null, error: { message: opts.beginError } } : { data: { status: opts.beginStatus ?? "pending" }, error: null };
      if (n === "admin_salon_issue_create_token") return { data: { token: "tok-1111" }, error: null };
      if (n === "admin_salon_issue_attach") return opts.attachError ? { data: null, error: { message: opts.attachError } } : { data: { status: "issued" }, error: null };
      if (n === "admin_salon_issuances_list") return { data: opts.list ?? [], error: null };
      if (n === "admin_salon_issue_cancel") return { data: opts.cancelData ?? { status: "cancelled", auth_user_id: "u-1", repeated: false }, error: null };
      throw new Error("unexpected " + n + JSON.stringify(a));
    },
    auth: { createUser: async (e, m, a) => { calls.push("create:" + e + ":" + m.role); if (m.issue_token !== "tok-1111") throw new Error("token missing"); calls.push("tok"); if (a.salon_issue_request_id !== m.issue_request_id) throw new Error("app_metadata mismatch"); return { id: "u-1" }; }, deleteUser: async (id) => { calls.push("delete:" + id); }, isUnused: async () => opts.unused ?? true, findByEmail: async () => null },
    mailer: { sendSetPassword: async (e) => { calls.push("mail:" + e); if (opts.mailFail) throw new Error("x"); } },
  };
  return { d, calls };
}
const input = { requestId: RID, email: " Owner@Example.COM ", displayName: "サロンA", plan: "campaign" };

test("発行: 記録→アカウント作成(role=salon)→ID記録→メール の順。メールは小文字化、区分の文言を返す", async () => {
  const f = fake(); const r = await issueSalonAccount(f.d, input);
  assert.deepEqual(f.calls, ["rpc:admin_salon_issue_begin", "rpc:admin_salon_issue_create_token", "create:owner@example.com:salon", "tok", "rpc:admin_salon_issue_attach", "mail:owner@example.com"]);
  assert.equal(r.ok, true); assert.match(r.message, /キャンペーン登録/); assert.match(r.message, /本部が直接徴収/);
});
test("発行: 入力が不正なら何も呼ばない（区分・メール・サロン名）", async () => {
  for (const bad of [{ ...input, plan: "free" }, { ...input, email: "x" }, { ...input, displayName: "" }, { ...input, requestId: "nope" }]) { const f = fake(); const r = await issueSalonAccount(f.d, bad); assert.equal(r.ok, false); assert.deepEqual(f.calls, []); }
});
test("発行: DBが既存アカウント・手続き中を拒否したら、アカウントを作らない", async () => {
  const f = fake({ beginError: "an account already exists for this email" }); const r = await issueSalonAccount(f.d, input);
  assert.equal(r.ok, false); assert.match(r.message, /既にあります/); assert.deepEqual(f.calls, ["rpc:admin_salon_issue_begin"]);
});
test("発行: ID記録に失敗したら、作ったばかりの未使用アカウントを削除し、メールは送らない", async () => {
  const f = fake({ attachError: "boom" }); const r = await issueSalonAccount(f.d, input);
  assert.equal(r.ok, false); assert.ok(f.calls.includes("delete:u-1")); assert.ok(!f.calls.some((c) => c.startsWith("mail:")));
});
test("発行: メール送信に失敗しても発行は残り、再送を案内する（アカウントは削除しない）", async () => {
  const f = fake({ mailFail: true }); const r = await issueSalonAccount(f.d, input);
  assert.equal(r.ok, false); assert.equal(r.settled, false); assert.match(r.message, /再送/); assert.ok(!f.calls.some((c) => c.startsWith("delete:")));
});
test("発行: 記録済み(issued)の再実行はアカウントを再作成せず、続きのメールだけ送る。取消済み・登録済みは何もしない", async () => {
  const f = fake({ beginStatus: "issued" }); const r = await issueSalonAccount(f.d, input);
  assert.deepEqual(f.calls, ["rpc:admin_salon_issue_begin", "mail:owner@example.com"]); assert.equal(r.ok, true);
  for (const s of ["cancelled", "linked"]) { const g = fake({ beginStatus: s }); await issueSalonAccount(g.d, input); assert.deepEqual(g.calls, ["rpc:admin_salon_issue_begin"]); }
});
test("再送: 宛先は発行の記録から取る（入力から取らない）。会社登録後・取消済みには送らない", async () => {
  const f = fake({ list: [{ request_id: RID, status: "issued", email: "owner@example.com" }] }); assert.equal((await resendSetPassword(f.d, RID)).ok, true); assert.ok(f.calls.includes("mail:owner@example.com"));
  for (const s of ["linked", "cancelled", "pending"]) { const g = fake({ list: [{ request_id: RID, status: s, email: "o@example.com" }] }); assert.equal((await resendSetPassword(g.d, RID)).ok, false); assert.ok(!g.calls.some((c) => c.startsWith("mail:"))); }
});
test("取消: 理由が必須。未使用のアカウントだけ削除し、使用済みは削除しない", async () => {
  assert.equal((await cancelIssuance(fake().d, { requestId: RID, reason: "" })).ok, false);
  const a = fake({ unused: true }); assert.equal((await cancelIssuance(a.d, { requestId: RID, reason: "入力ミス" })).ok, true); assert.ok(a.calls.includes("delete:u-1"));
  const b = fake({ unused: false }); const r = await cancelIssuance(b.d, { requestId: RID, reason: "入力ミス" }); assert.ok(!b.calls.some((c) => c.startsWith("delete:"))); assert.match(r.message, /削除していません/);
});

// ---- 再調査（入力訂正・途中失敗の再開・メールのみ再試行・CAPTCHA/制限の日本語表示） ----
import { classifyMailError, CreateUserError, MailError, mailFailureMessage, resumeIssuance } from "../lib/admin/salon-issue";
const RID2 = "22222222-2222-4222-8222-222222222222";
type Row = { request_id: string; email: string; display_name: string; plan_code: string; status: string };
/** 状態を持つ偽のDB・認証（実際の流れに近い）。 */
function world(init: { rows?: Row[]; users?: { id: string; email: string; requestId: string | null }[]; mail?: (email: string, token?: string) => void; createFail?: "exists" | "other" | "server"; createFailTimes?: number } = {}) {
  const rows: Row[] = init.rows ?? []; const users = init.users ?? []; const log: string[] = []; let seq = 0;
  const d: IssueDeps = {
    rpc: async (n, a) => {
      log.push("rpc:" + n);
      if (n === "admin_salon_issue_begin") {
        const ex = rows.find((r) => r.request_id === a.p_request_id);
        if (ex) return { data: { status: ex.status, repeated: true }, error: null };
        if (rows.some((r) => r.email === a.p_email && (r.status === "pending" || r.status === "issued"))) return { data: null, error: { message: "an open issuance already exists for this email" } };
        if (users.some((u) => u.email === a.p_email && !rows.some((r) => r.email === a.p_email && r.status === "pending"))) return { data: null, error: { message: "an account already exists for this email" } };
        rows.push({ request_id: String(a.p_request_id), email: String(a.p_email), display_name: String(a.p_display_name), plan_code: String(a.p_plan), status: "pending" }); return { data: { status: "pending" }, error: null };
      }
      if (n === "admin_salon_issue_create_token") return { data: { token: "tok-" + a.p_request_id }, error: null };
      if (n === "admin_salon_issue_attach") { const r = rows.find((x) => x.request_id === a.p_request_id); if (!r) return { data: null, error: { message: "issuance not found" } }; r.status = "issued"; return { data: { status: "issued" }, error: null }; }
      if (n === "admin_salon_issuances_list") return { data: rows, error: null };
      if (n === "admin_salon_issue_cancel") { const r = rows.find((x) => x.request_id === a.p_request_id); if (!r) return { data: null, error: { message: "issuance not found" } }; r.status = "cancelled"; return { data: { status: "cancelled", auth_user_id: users.find((u) => u.email === r.email)?.id ?? null, repeated: false }, error: null }; }
      throw new Error("unexpected " + n);
    },
    auth: {
      createUser: async (e, m, ap) => { log.push("create:" + e); if (init.createFail === "server" && (init.createFailTimes ?? 99) > log.filter((l) => l.startsWith("create:")).length - 1) throw new CreateUserError("server", null, 500); if (init.createFail === "other") throw new CreateUserError("other"); if (init.createFail === "exists" || users.some((u) => u.email === e)) throw new CreateUserError("exists", "email_exists"); const u = { id: "u" + ++seq, email: e, requestId: String(ap.salon_issue_request_id) }; users.push(u); return { id: u.id }; },
      deleteUser: async (id) => { log.push("delete:" + id); const i = users.findIndex((u) => u.id === id); if (i >= 0) users.splice(i, 1); },
      isUnused: async () => true,
      findByEmail: async (e) => { const u = users.find((x) => x.email === e); return u ? { id: u.id, requestId: u.requestId } : null; },
    },
    mailer: { sendSetPassword: async (e, t) => { log.push("mail:" + e + ":" + (t ?? "-")); init.mail?.(e, t); } },
  };
  return { d, rows, users, log };
}
const base = { requestId: RID, email: "owner@example.com", displayName: "サロンA", plan: "campaign", captchaToken: "tok" };

test("正常発行: Turnstileのトークンをメール送信に渡す（本番のAuth CAPTCHA対策）", async () => {
  const w = world(); const r = await issueSalonAccount(w.d, base);
  assert.equal(r.ok, true); assert.ok(w.log.includes("mail:owner@example.com:tok")); assert.equal(w.rows[0].status, "issued"); assert.equal(w.users.length, 1);
});
test("メールだけ失敗（CAPTCHA）→ アカウントは作り直さず、同じ内容の再実行でメールだけ送る", async () => {
  let fail = true; const w = world({ mail: () => { if (fail) throw new MailError(classifyMailError({ code: "captcha_failed", status: 400, message: "captcha verification process failed" })); } });
  const a = await issueSalonAccount(w.d, base);
  assert.equal(a.ok, false); assert.match(a.message, /CAPTCHA/); assert.match(a.message, /再作成は不要/); assert.equal(w.users.length, 1);
  fail = false; w.log.length = 0;
  const b = await issueSalonAccount(w.d, { ...base, captchaToken: "tok2" });
  assert.equal(b.ok, true); assert.ok(!w.log.some((l) => l.startsWith("create:"))); assert.ok(w.log.includes("mail:owner@example.com:tok2")); assert.equal(w.users.length, 1);
});
test("メール送信の制限: 原因と再試行できる時間を日本語で示す", () => {
  const c = classifyMailError({ status: 429, code: "over_email_send_rate_limit", message: "email rate limit exceeded" });
  assert.equal(c.kind, "rate_limit"); assert.match(mailFailureMessage(c), /1時間/);
  const d = classifyMailError({ status: 429, message: "For security purposes, you can only request this after 42 seconds." });
  assert.equal(d.kind, "cooldown"); assert.equal(d.retryAfterSec, 42); assert.match(mailFailureMessage(d), /42秒/);
  assert.equal(classifyMailError({ status: 500, message: "Error sending recovery email" }).kind, "smtp");
  assert.equal(classifyMailError({ code: "email_address_invalid", message: "x" }).kind, "invalid");
});
test("メール失敗時の結果に再試行までの秒数が入る（画面が待ち時間を表示できる）", async () => {
  const w = world({ mail: () => { throw new MailError(classifyMailError({ status: 429, message: "you can only request this after 30 seconds" })); } });
  const r = await issueSalonAccount(w.d, base); assert.equal(r.retryAfterSec, 30); assert.match(r.message, /30秒/);
});
test("入力訂正（メールの打ち間違い）: 訂正前の発行を取り消し、誤ったアドレスのアカウントを残さない", async () => {
  const w = world({ mail: (e) => { if (e === "typo@example.com") throw new MailError(classifyMailError({ status: 500, message: "Error sending recovery email" })); } });
  const a = await issueSalonAccount(w.d, { ...base, email: "typo@example.com" }); assert.equal(a.ok, false);
  const b = await issueSalonAccount(w.d, { ...base, requestId: RID2, email: "owner@example.com", supersedes: RID });
  assert.equal(b.ok, true); assert.equal(b.superseded, true);
  assert.equal(w.rows.find((r) => r.request_id === RID)?.status, "cancelled"); assert.ok(w.log.includes("delete:u1"));
  assert.deepEqual(w.users.map((u) => u.email), ["owner@example.com"]);
});
test("入力訂正（サロン名・区分）: 同じメールの未完了の発行があっても自動で作り直せる（サイト上の行き止まりにならない）", async () => {
  const w = world({ mail: () => { throw new MailError(classifyMailError({ status: 500, message: "smtp" })); } });
  await issueSalonAccount(w.d, base);
  const w2mail = w.d.mailer; w.d.mailer = { sendSetPassword: async () => {} };
  const r = await issueSalonAccount(w.d, { ...base, requestId: RID2, displayName: "サロンB", plan: "standard" });
  assert.equal(r.ok, true); assert.equal(r.superseded, true); assert.equal(w.rows.filter((x) => x.status === "issued").length, 1); assert.equal(w.rows.find((x) => x.status === "issued")?.display_name, "サロンB"); void w2mail;
});
test("同じ内容の別ID（画面の再読み込み後など）: 既存の手続きを引き継ぎ、二重に作らない", async () => {
  const w = world({ mail: () => { throw new Error("x"); } }); await issueSalonAccount(w.d, base);
  w.d.mailer = { sendSetPassword: async () => {} };
  const r = await issueSalonAccount(w.d, { ...base, requestId: RID2 });
  assert.equal(r.ok, true); assert.equal(r.requestId, RID); assert.equal(w.rows.length, 1); assert.equal(w.users.length, 1); assert.equal(r.superseded, false);
});
test("途中で止まった（アカウントは作成済み・記録前）: 同じ発行の印があるアカウントだけ引き継いで続きを完了する", async () => {
  const w = world({ rows: [{ request_id: RID, email: "owner@example.com", display_name: "サロンA", plan_code: "campaign", status: "pending" }], users: [{ id: "orph", email: "owner@example.com", requestId: RID }] });
  const r = await issueSalonAccount(w.d, base);
  assert.equal(r.ok, true); assert.equal(w.rows[0].status, "issued"); assert.equal(w.users.length, 1); assert.ok(!w.log.some((l) => l.startsWith("delete:")));
});
test("途中で止まったように見えても、他人の既存アカウント（印なし・別の印）は引き継がない・削除しない", async () => {
  for (const requestId of [null, RID2]) {
    const w = world({ rows: [{ request_id: RID, email: "owner@example.com", display_name: "サロンA", plan_code: "campaign", status: "pending" }], users: [{ id: "real", email: "owner@example.com", requestId }] });
    const r = await issueSalonAccount(w.d, base);
    assert.equal(r.ok, false); assert.match(r.message, /既にあります/); assert.equal(w.rows[0].status, "pending"); assert.ok(!w.log.some((l) => l.startsWith("delete:") || l.startsWith("mail:")));
  }
});
test("アカウント作成が失敗しても記録は残り、続きから再開できる（resumeIssuance）", async () => {
  const w = world({ createFail: "other" }); const a = await issueSalonAccount(w.d, base);
  assert.equal(a.ok, false); assert.match(a.message, /続きから再開/); assert.equal(w.rows[0].status, "pending");
  const w2 = world({ rows: w.rows }); const r = await resumeIssuance(w2.d, RID, "t");
  assert.equal(r.ok, true); assert.equal(w2.rows[0].status, "issued"); assert.equal(w2.users.length, 1);
});
test("連続発行: 別のメールを続けて発行でき、同じ内容の再押しは二重にならない", async () => {
  const w = world();
  const x = await issueSalonAccount(w.d, base); const y = await issueSalonAccount(w.d, { ...base, requestId: RID2, email: "b@example.com", displayName: "サロンB" });
  const x2 = await issueSalonAccount(w.d, base);   // 同じIDの再押し
  assert.ok(x.ok && y.ok && x2.ok); assert.equal(w.users.length, 2); assert.equal(w.rows.length, 2);
});
test("再送: メールだけを送る（アカウント作成・取消はしない）。トークンを渡す", async () => {
  const w = world({ rows: [{ request_id: RID, email: "owner@example.com", display_name: "A", plan_code: "campaign", status: "issued" }] });
  const r = await resendSetPassword(w.d, RID, "t3"); assert.equal(r.ok, true); assert.deepEqual(w.log, ["rpc:admin_salon_issuances_list", "mail:owner@example.com:t3"]);
});
test("再送の失敗: 日本語の原因と待ち時間", async () => {
  const w = world({ rows: [{ request_id: RID, email: "owner@example.com", display_name: "A", plan_code: "campaign", status: "issued" }], mail: () => { throw new MailError(classifyMailError({ status: 429, code: "over_email_send_rate_limit", message: "rate" })); } });
  const r = await resendSetPassword(w.d, RID, "t"); assert.equal(r.ok, false); assert.match(r.message, /上限/); assert.equal(r.retryAfterSec, 3600);
});
test("セキュリティ: メールアドレス・トークンをログに出さない／アクションはCAPTCHA無しを何も始める前に拒否する", () => {
  const act = readFileSync(new URL("../lib/admin/salon-issue-actions.ts", import.meta.url), "utf8");
  assert.match(act, /isBotProtectionBypassed/); assert.match(act, /captchaToken/); assert.match(act, /const c = captchaOf\(input\.captchaToken\); if \(!c\.ok\) return NO_CAPTCHA;/);
  const lib = readFileSync(new URL("../lib/admin/salon-issue.ts", import.meta.url), "utf8");
  for (const m of lib.matchAll(/console\.error\([^)]*\)/g)) assert.doesNotMatch(m[0], /email|token|captchaToken/i);
  const form = readFileSync(new URL("../components/admin/salon-issue-form.tsx", import.meta.url), "utf8");
  assert.match(form, /TurnstileWidget/); assert.match(form, /busy\.current/);
});

test("認証サービスが500（アカウント作成のDB処理の失敗）: 何も作らず記録だけ残し、原因の確認先と再開方法を日本語で示す", async () => {
  const w = world({ createFail: "server" }); const r = await issueSalonAccount(w.d, base);
  assert.equal(r.ok, false); assert.match(r.message, /状態 500/); assert.match(r.message, /続きから再開/); assert.match(r.message, /Logs/); assert.match(r.message, /二重付与は起きません/);
  assert.equal(w.users.length, 0); assert.equal(w.rows.length, 1); assert.equal(w.rows[0].status, "pending");
  assert.equal(w.log.filter((l) => l.startsWith("create:")).length, 2);   // 一時的な不調に備え、1回だけ自動でやり直す
  assert.ok(!w.log.some((l) => l.startsWith("mail:") || l.startsWith("delete:")));
});
test("500が一時的なら、1回の自動やり直しで発行が完了する（アカウントは1つ）", async () => {
  const w = world({ createFail: "server", createFailTimes: 1 }); const r = await issueSalonAccount(w.d, base);
  assert.equal(r.ok, true); assert.equal(w.users.length, 1); assert.equal(w.rows[0].status, "issued");
});
test("止まった発行の再開: 原因解消後に『続きから再開』で完了。既存アカウントは削除しない・他人のアカウントは引き継がない", async () => {
  const w = world({ createFail: "server" }); await issueSalonAccount(w.d, base);
  const ok = world({ rows: w.rows }); const r = await resumeIssuance(ok.d, RID, "t");
  assert.equal(r.ok, true); assert.equal(ok.users.length, 1); assert.equal(ok.rows[0].status, "issued"); assert.ok(!ok.log.some((l) => l.startsWith("delete:")));
  // 作成の途中で止まったアカウントが残っている（この発行の印あり）: 再作成せず引き継ぐ。呼ばれるのは findByEmail 経由のみ
  const orph = world({ rows: [{ request_id: RID, email: "owner@example.com", display_name: "サロンA", plan_code: "campaign", status: "pending" }], users: [{ id: "orph", email: "owner@example.com", requestId: RID }] });
  const r2 = await issueSalonAccount(orph.d, base); assert.equal(r2.ok, true); assert.ok(!orph.log.some((l) => l.startsWith("create:")));
  // 印が違う既存アカウント: 触らない
  const other = world({ rows: [{ request_id: RID, email: "owner@example.com", display_name: "サロンA", plan_code: "campaign", status: "pending" }], users: [{ id: "real", email: "owner@example.com", requestId: null }] });
  const r3 = await issueSalonAccount(other.d, base); assert.equal(r3.ok, false); assert.equal(other.users.length, 1); assert.ok(!other.log.some((l) => l.startsWith("create:") || l.startsWith("delete:") || l.startsWith("mail:")));
});

test("登録ガード（0131）: 作成の直前に使い切りトークンを取得し、user_metadata（INSERT時点で届く）に入れて作成する。取得は pending のときだけ", async () => {
  let seen: Record<string, unknown> | null = null;
  const w = world(); const orig = w.d.auth.createUser; w.d.auth.createUser = async (e, m, a) => { seen = m; return orig(e, m, a); };
  const r = await issueSalonAccount(w.d, base);
  assert.equal(r.ok, true); assert.equal((seen as unknown as Record<string, unknown>).issue_token, "tok-" + RID); assert.equal((seen as unknown as Record<string, unknown>).issue_request_id, RID);
  // issued の再実行・取消済みでは、トークンを取得せず、アカウントも作らない
  w.log.length = 0; await issueSalonAccount(w.d, base);
  assert.ok(!w.log.includes("rpc:admin_salon_issue_create_token") && !w.log.some((l) => l.startsWith("create:")));
});
test("0131 未適用のDB（トークンのRPCが無い）: トークンなしで続行し、ガードが開いていれば従来どおり作成できる", async () => {
  const w = world(); const rpc = w.d.rpc; w.d.rpc = async (n, a) => n === "admin_salon_issue_create_token" ? { data: null, error: { message: "Could not find the function public.admin_salon_issue_create_token" } } : rpc(n, a);
  let meta: Record<string, unknown> | null = null; const orig = w.d.auth.createUser; w.d.auth.createUser = async (e, m, a) => { meta = m; return orig(e, m, a); };
  const r = await issueSalonAccount(w.d, base); assert.equal(r.ok, true); assert.ok(!("issue_token" in (meta as unknown as Record<string, unknown>)));
});
test("トークン取得が権限などで失敗したら、アカウントを作らず止まる", async () => {
  const w = world(); const rpc = w.d.rpc; w.d.rpc = async (n, a) => n === "admin_salon_issue_create_token" ? { data: null, error: { message: "responsible only" } } : rpc(n, a);
  const r = await issueSalonAccount(w.d, base); assert.equal(r.ok, false); assert.equal(w.users.length, 0);
});
test("500の案内に、登録ガードの拒否（salon_signup_guard）と 0131 の確認を含める", async () => {
  const w = world({ createFail: "server" }); const r = await issueSalonAccount(w.d, base);
  assert.match(r.message, /salon_signup_guard/); assert.match(r.message, /0131/);
});
