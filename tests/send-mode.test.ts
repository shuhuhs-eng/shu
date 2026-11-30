import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blockers, changeKind, currentLabel, effectLines, mapSetError, parseSetForm, SET_FAILED, targetsFrom, type SendModeStatus } from "../lib/scouts/send-mode";

const snap = { ledger_entries: 3, ledger_sum: 9, ledger_paid_sum: 20, ledger_free_sum: -11, legacy_additional: 5, legacy_free_limit: 10, purchases: 0, ledger_fp: "x" };
const st = (o: Partial<SendModeStatus> = {}): SendModeStatus => ({ mode: "legacy", resume_mode: null, effective_mode: "legacy", epoch: 0, changed_at: null, changed_by_email: null, snapshot: snap, history_count: 0, blockers: { consume_order_undecided: false, initial_grant_missing: false, cutover_blocked: false }, ...o });
const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
const good = { to: "ledger", expectedMode: "legacy", expectedEpoch: "0", reason: "本番切替", password: "pw" };

test("表示: 従来方式／台帳方式／一時停止（再開先つき）", () => {
  assert.equal(currentLabel(st()), "従来方式");
  assert.equal(currentLabel(st({ mode: "ledger", effective_mode: "ledger" })), "台帳方式");
  assert.equal(currentLabel(st({ mode: "paused", resume_mode: "ledger", effective_mode: "ledger" })), "一時停止（再開すると台帳方式）");
});
test("切替先: 今と同じ方式は出さない／一時停止からは再開と判定", () => {
  assert.deepEqual(targetsFrom(st()), ["ledger", "paused"]);
  const p = st({ mode: "paused", resume_mode: "ledger", effective_mode: "ledger" });
  assert.deepEqual(targetsFrom(p), ["legacy", "ledger"]);
  assert.equal(changeKind(p, "ledger"), "resume"); assert.equal(changeKind(p, "legacy"), "switch"); assert.equal(changeKind(st(), "paused"), "pause");
});
test("確認文: 停止・再開は残高が動かないと明記。切替は台帳＋旧追加枠の合計が変わらないと明記", () => {
  assert.match(effectLines(st(), "paused").join(""), /残高と履歴は変わりません/);
  assert.match(effectLines(st({ mode: "paused", resume_mode: "ledger", effective_mode: "ledger" }), "ledger").join(""), /変わりません/);
  const sw = effectLines(st(), "ledger").join("\n"); assert.match(sw, /二重に使えません/); assert.match(sw, /合計は変わりません/); assert.match(sw, /初めての切替/);
  assert.match(effectLines(st({ mode: "ledger", effective_mode: "ledger", epoch: 1 }), "legacy").join("\n"), /追記されます/);
});
test("切替できない条件を押す前に出す（台帳への切替だけ）", () => {
  const b = st({ blockers: { consume_order_undecided: true, initial_grant_missing: true, cutover_blocked: true } });
  assert.equal(blockers(b, "ledger").length, 3);
  assert.equal(blockers({ ...b, epoch: 1 }, "ledger").length, 2);
  assert.deepEqual(blockers(b, "paused"), []);
});
test("フォーム: 理由とパスワードが必須。不正な方式・世代は拒否", () => {
  assert.ok(parseSetForm(form(good)).ok);
  for (const bad of [{ reason: "" }, { reason: "  " }, { reason: "あ".repeat(201) }, { password: "" }, { to: "bogus" }, { expectedMode: "x" }, { expectedEpoch: "-1" }, { expectedEpoch: "a" }]) assert.equal(parseSetForm(form({ ...good, ...bad })).ok, false, JSON.stringify(bad));
  assert.equal(parseSetForm(form({ ...good, reason: "あ".repeat(200) })).ok, true);
});
test("エラー文: DBの文言をそのまま出さない", () => {
  assert.match(mapSetError("insufficient permission (responsible only)"), /責任者のみ/);
  assert.match(mapSetError("send mode changed by someone else"), /開き直して/);
  assert.match(mapSetError("scout cutover blocked: existing additional credits"), /何も変更されていません/);
  assert.equal(mapSetError("boom internal secret"), SET_FAILED);
});
test("配線: 本人のパスワード照合→DB切替の順。フラグ・責任者確認あり。パスワードはログに出さない", () => {
  const src = readFileSync(new URL("../lib/admin/send-mode-actions.ts", import.meta.url), "utf8");
  const order = ["scoutLedgerEnabled()", "isPlatformAdmin(", "parseSetForm(", "verifyOwnPassword(", "admin_scout_set_send_mode_v2"].map((k) => src.indexOf(k));
  assert.ok(order.every((i) => i >= 0) && order.every((v, i) => i === 0 || v > order[i - 1]), String(order));
  const re = readFileSync(new URL("../lib/admin/reauth.ts", import.meta.url), "utf8");
  assert.match(re, /persistSession: false/); assert.match(re, /signInWithPassword/); assert.match(re, /data\.user\?\.id !== user\.id/);
  assert.doesNotMatch(src, /logError\([^)]*password/);
  const page = readFileSync(new URL("../app/admin/scout-ledger/send-mode/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /admin_scout_set_send_mode/);   // 確認画面は表示だけ（変更はフォーム送信でのみ）
});
