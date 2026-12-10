// 0139: 見学・体験勤務の希望日時、店舗共通の「美容師を探す」、連絡画面の美容師プロフィール。
import test, { after } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import { readFileSync } from "node:fs";

type Call = { name: string; args: Record<string, unknown> };
type Err = { code?: string; message: string } | null;
const env: { calls: Call[]; errFor: Record<string, Err> } = { calls: [], errFor: {} };
const fake = {
  rpc: async (name: string, args: Record<string, unknown>) => { env.calls.push({ name, args }); return { data: null, error: env.errFor[name] ?? null }; },
};
const orig = (Module as unknown as { _load: (...a: unknown[]) => unknown })._load;
(Module as unknown as { _load: unknown })._load = function (request: string, ...rest: unknown[]) {
  if (request === "server-only") return {};
  if (request === "next/cache") return { revalidatePath: () => {} };
  if (request === "@/lib/supabase/server") return { createClient: async () => fake };
  return orig.call(this, request, ...rest);
};
after(() => { (Module as unknown as { _load: unknown })._load = orig; });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const P = require("../lib/interests/visit-preferences");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { respondScout } = require("../lib/scouts/actions");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { inboxProfileToViewData } = require("../lib/scouts/public-view-data");

const src = (f: string) => readFileSync(f, "utf8");
const reset = () => { env.calls = []; env.errFor = {}; };
const SCOUT = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-12-09T00:00:00Z");   // 日本時間 2026-12-09 09:00

test("希望日時: 日本時間として保存形式に揃え、空欄は除外する", () => {
  assert.deepEqual(P.parseVisitPreferences(["2026-12-10T10:00", "", "  ", "2026-12-11T18:30"], NOW), { ok: true, slots: ["2026-12-10T10:00:00+09:00", "2026-12-11T18:30:00+09:00"] });
});
test("希望日時: 0件・6件以上・過去（日本時間で判定）・重複・存在しない日付は拒否", () => {
  const bad = [
    [], ["", ""],
    Array.from({ length: 6 }, (_, i) => `2026-12-1${i}T10:00`),
    ["2026-12-09T09:00"],               // ちょうど現在（日本時間）は将来ではない
    ["2026-12-09T08:59"],
    ["2026-12-10T10:00", "2026-12-10T10:00"],
    ["2026-02-30T10:00"], ["2026-12-10 10:00"], ["abc"],
  ];
  for (const v of bad) assert.equal(P.parseVisitPreferences(v, NOW).ok, false, JSON.stringify(v));
  assert.equal(P.parseVisitPreferences(["2026-12-09T09:01"], NOW).ok, true);
  assert.equal(P.parseVisitPreferences(Array.from({ length: 5 }, (_, i) => `2026-12-1${i}T10:00`), NOW).ok, true);
});
test("希望日時: 運営画面の取り込み用に、保存値を日本時間のdatetime-localへ戻す", () => {
  assert.equal(P.isoToJstLocal("2026-12-10T01:00:00+00:00"), "2026-12-10T10:00");
  assert.equal(P.isoToJstLocal("2026-12-10T10:00:00+09:00"), "2026-12-10T10:00");
});

test("スカウト返信: 見学・体験勤務は希望日時つきRPCを呼ぶ", async () => {
  for (const response of ["visit_requested", "trial_requested"]) {
    reset();
    const r = await respondScout({ scoutId: SCOUT, response, responseMessage: null, preferredSlots: ["2090-01-02T10:00", ""] });
    assert.deepEqual(r, { success: true });
    assert.deepEqual(env.calls, [{ name: "respond_scout_with_visit_preferences", args: { p_scout_id: SCOUT, p_response: response, p_slots: ["2090-01-02T10:00:00+09:00"] } }]);
  }
});
test("スカウト返信: 見学・体験勤務で日時が無い・不正なら送らない。保存失敗時に日時なしで送り直さない", async () => {
  for (const preferredSlots of [undefined, [], [""], ["2000-01-01T10:00"]]) {
    reset();
    const r = await respondScout({ scoutId: SCOUT, response: "visit_requested", responseMessage: null, preferredSlots });
    assert.equal(r.success, false);
    assert.equal(env.calls.length, 0);
  }
  reset(); env.errFor.respond_scout_with_visit_preferences = { code: "P0001", message: "invalid visit preferences" };
  const r = await respondScout({ scoutId: SCOUT, response: "trial_requested", responseMessage: null, preferredSlots: ["2090-01-02T10:00"] });
  assert.equal(r.success, false);
  assert.deepEqual(env.calls.map((c) => c.name), ["respond_scout_with_visit_preferences"]);
});
test("スカウト返信: 面接・検討中・見送りは従来の respond_scout のまま", async () => {
  for (const response of ["interview_requested", "considering", "declined"]) {
    reset();
    const r = await respondScout({ scoutId: SCOUT, response, responseMessage: null });
    assert.deepEqual(r, { success: true });
    assert.deepEqual(env.calls, [{ name: "respond_scout", args: { p_scout_id: SCOUT, p_response: response, p_response_message: null } }]);
  }
});

test("連絡画面のプロフィール: 公開項目だけを取り出し、連絡先・未知の項目は出さない", () => {
  assert.equal(inboxProfileToViewData(null), null);
  assert.equal(inboxProfileToViewData([]), null);
  const v = inboxProfileToViewData({
    publicName: "A", prefecture: "東京都", currentPosition: "スタイリスト", experienceYears: 5, desiredWorkLocation: "渋谷",
    jobChangeIntent: "active", specialties: ["カット", 1], bio: "よろしく",
    email: "x@example.com", phone: "090", instagramHandle: "secret", otherRequest: "y",
  });
  assert.equal(v.publicName, "A");
  assert.deepEqual(v.specialties, ["カット"]);
  assert.equal(v.instagramHandle, null);
  assert.equal(v.extended, false);
  assert.ok(!JSON.stringify(v).includes("x@example.com") && !JSON.stringify(v).includes("secret"));
  assert.equal(inboxProfileToViewData({ jobChangeIntent: "bogus", specialties: null }).jobChangeIntent, null);
});

test("静的検査: /salon/stylists は店舗共通一覧（p_store_id: null）を直接表示し、送信は店舗画面へ", () => {
  const p = src("app/salon/stylists/page.tsx");
  assert.match(p, /fetchPublicStylistsForScout\(supabase, null\)/);
  assert.match(p, /<StylistPublicView/);
  assert.match(p, /\/salon\/stores\/\$\{store\.id\}\/stylists/);
  assert.doesNotMatch(p, /sendScout|sendStoreScout|redirect\(`\/salon\/stores/);
  assert.match(src("lib/scouts/public-stylists.ts"), /p_store_id: storeId/);
  assert.match(src("app/salon/mypage/page.tsx"), /href="\/salon\/stylists"/);
});
test("静的検査: 希望日時の入力欄はスカウト返信と店舗詳細で同じ部品・はじめ3枠", () => {
  for (const f of ["components/scouts/stylist-scout-card.tsx", "components/stylist-salons/store-interest-button.tsx"]) {
    assert.match(src(f), /<VisitPreferenceFields/, f);
    assert.match(src(f), /VISIT_PREFERENCE_INITIAL_SLOTS/, f);
  }
  assert.equal(P.VISIT_PREFERENCE_INITIAL_SLOTS, 3);
  assert.equal(P.VISIT_PREFERENCE_MAX_SLOTS, 5);
});
test("静的検査: 運営の受付詳細は本人の希望日時を取得し、③の候補欄へ取り込める", () => {
  assert.match(src("app/admin/visit-requests/[id]/page.tsx"), /adminGetVisitPreferences\(supabase, d\.id\)/);
  assert.match(src("lib/messages/rpc.ts"), /"admin_get_visit_preferences", \{ p_visit_request_id: requestId \}/);
  const panel = src("components/admin/visit-coordination-panel.tsx");
  assert.match(panel, /setSlotInputs\(preferredSlots\.map\(isoToJstLocal\)\)/);
  assert.match(panel, /「希望なし」ではありません/);
});
test("静的検査: 連絡画面は受信者のセッションで inbox_get_visit_stylist_profile を呼ぶ（service roleを使わない）", () => {
  const p = src("app/messages/[threadId]/page.tsx");
  assert.match(p, /inboxGetVisitStylistProfile\(supabase, threadId\)/);
  assert.match(p, /<StylistPublicView data=\{stylistProfile\}/);
  assert.doesNotMatch(p, /service_role|createAdminClient|SERVICE_ROLE/);
  assert.match(src("lib/messages/rpc.ts"), /"inbox_get_visit_stylist_profile", \{ p_thread_id: threadId \}/);
});
