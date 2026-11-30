import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardRequiredControlEnabled } from "../lib/billing/hire-flags";
import { CARD_SET_FAILED, effectLines, isCardStatus, mapCardError, parseCardForm, stateLabel, type CardRequiredStatus } from "../lib/billing/card-required";

const st = (o: Partial<CardRequiredStatus> = {}): CardRequiredStatus => ({ required: false, auto_charge_enabled: "false", orgs_total: 3, orgs_ready: 1, orgs_missing: 2, members_blocked: 5, missing_without_registrar: 1, missing_sample: [], pending_checkouts: 0, changes: [], ...o });
const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
const on = { to: "on", expectedRequired: "false", expectedMissing: "2", reason: "運用開始", password: "pw", ackImpact: "yes" };

test("フラグは '1' だけが有効（既定オフ）", () => {
  assert.equal(cardRequiredControlEnabled({}), false); assert.equal(cardRequiredControlEnabled({ CARD_REQUIRED_CONTROL_ENABLED: "true" }), false); assert.equal(cardRequiredControlEnabled({ CARD_REQUIRED_CONTROL_ENABLED: "1" }), true);
});
test("状態の形式確認・表示", () => {
  assert.ok(isCardStatus(st())); assert.equal(isCardStatus({ required: "x" }), false); assert.equal(isCardStatus(null), false);
  assert.match(stateLabel(true), /ON/); assert.match(stateLabel(false), /OFF/);
});
test("確認文: ONは止まる会社数・登録できる人がいない会社・自動請求は変えない旨。OFFは業務が戻る", () => {
  const t = effectLines(st(), true).join("\n");
  assert.match(t, /2社（所属 5名）/); assert.match(t, /登録済みの 1社/); assert.match(t, /1社あります/);
  assert.match(effectLines(st({ pending_checkouts: 2 }), true).join(""), /2件/);
  assert.doesNotMatch(effectLines(st({ missing_without_registrar: 0 }), true).join(""), /個別対応/);
  assert.match(effectLines(st({ required: true }), false).join(""), /業務ができるように/);
});
test("フォーム: ONは影響確認のチェックが必要。理由・パスワード必須。不正値は拒否", () => {
  assert.ok(parseCardForm(form(on)).ok);
  assert.equal(parseCardForm(form({ ...on, ackImpact: "" })).ok, false);
  assert.ok(parseCardForm(form({ ...on, to: "off", ackImpact: "" })).ok);   // OFFは影響確認不要
  for (const bad of [{ reason: " " }, { reason: "あ".repeat(201) }, { password: "" }, { to: "maybe" }, { expectedRequired: "yes" }, { expectedMissing: "-1" }, { expectedMissing: "x" }]) assert.equal(parseCardForm(form({ ...on, ...bad })).ok, false, JSON.stringify(bad));
});
test("エラー文: DBの文言をそのまま出さない", () => {
  assert.match(mapCardError("insufficient permission (responsible only)"), /責任者のみ/);
  assert.match(mapCardError("card required setting changed by someone else"), /開き直して/);
  assert.match(mapCardError("card impact changed (3 organizations)"), /何も変更されていません/);
  assert.equal(mapCardError("boom secret"), CARD_SET_FAILED);
});
test("配線: フラグ→責任者→形式→本人のパスワード→DB切替の順。自動請求には触れない", () => {
  const src = readFileSync(new URL("../lib/admin/card-required-actions.ts", import.meta.url), "utf8");
  const order = ["cardRequiredControlEnabled()", "isPlatformAdmin(", "parseCardForm(", "verifyOwnPassword(", "admin_salon_card_required_set"].map((k) => src.indexOf(k));
  assert.ok(order.every((i) => i >= 0) && order.every((v, i) => i === 0 || v > order[i - 1]), String(order));
  assert.doesNotMatch(src, /auto_charge|admin_billing_setting_set/);
  for (const f of ["../app/admin/card-required/page.tsx", "../app/admin/card-required/confirm/page.tsx"]) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /admin_salon_card_required_set/);   // 画面は表示だけ
});
