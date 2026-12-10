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

// ---- 0139 SQLの確認: 重複の理由・二重送信・再実行 ----
const SQL = "docs/0139-scout-visit-entry/0139_scout_visit_entry.sql";
const sqlFn = (name: string) => {
  const s = src(SQL);
  const start = s.indexOf(`create function public.${name}(`);
  assert.ok(start >= 0, name);
  return s.slice(start, s.indexOf("$$;", s.indexOf("$$", start) + 2) + 3);
};

test("重複: 同じ希望日時は理由が分かる文言で拒否する（画面・Server Action・DB）", async () => {
  // 画面・Server Action（DBへ渡す前）: 秒の有無が違っても同じ日時は重複として拒否する。
  for (const v of [["2090-05-21T11:30", "2090-05-21T11:30"], ["2090-05-21T11:30", "2090-05-21T11:30:00"]]) {
    assert.deepEqual(P.parseVisitPreferences(v), { ok: false, error: "同じ希望日時が重複しています。" }, JSON.stringify(v));
  }
  reset();
  const r = await respondScout({ scoutId: SCOUT, response: "visit_requested", responseMessage: null, preferredSlots: ["2090-01-02T10:00", "2090-01-02T10:00"] });
  assert.deepEqual(r, { success: false, error: "同じ希望日時が重複しています。" });
  assert.equal(env.calls.length, 0);
  // DB: 理由ごとに別の文言（先頭は共通の 'invalid visit preferences'）。アプリは理由に合う文言を出す。
  const v = sqlFn("_validate_visit_preferences");
  for (const reason of ["no slots", "too many slots", "invalid slot", "slot not in future", "duplicate slots"]) {
    assert.match(v, new RegExp(`'invalid visit preferences: ${reason}'`), reason);
  }
  assert.match(v, /count\(distinct s\)/);
  assert.equal(P.visitPreferencesDbErrorMessage({ message: "invalid visit preferences: duplicate slots" }), "同じ希望日時が重複しています。");
  assert.equal(P.visitPreferencesDbErrorMessage({ message: "invalid visit preferences: slot not in future" }), P.VISIT_PREFERENCE_ERRORS.past);
  assert.equal(P.visitPreferencesDbErrorMessage({ message: "invalid visit preferences" }), P.INVALID_VISIT_PREFERENCES);
  reset(); env.errFor.respond_scout_with_visit_preferences = { code: "22023", message: "invalid visit preferences: duplicate slots" };
  const db = await respondScout({ scoutId: SCOUT, response: "trial_requested", responseMessage: null, preferredSlots: ["2090-01-02T10:00"] });
  assert.deepEqual(db, { success: false, error: "同じ希望日時が重複しています。" });
});

test("二重送信: 受付・通知を二重に作らず、先に保存した希望日時を上書きしない", () => {
  const s = src(SQL);
  // 希望日時は追加だけ。上書き・削除する文は無い。
  assert.doesNotMatch(s, /on conflict[^;]*do update/i);
  assert.doesNotMatch(s, /\bupdate\s+public\.visit_request_preferences\b/i);
  assert.doesNotMatch(s, /\bdelete\s+from\b/i);
  // 店舗への希望: 既存の希望があれば set_store_interest_v2 は行を作らない（＝通知トリガーも動かない）。日時は先に保存した方を残す。
  const interest = sqlFn("send_store_interest_with_visit_preferences");
  assert.match(interest, /perform public\.set_store_interest_v2\(p_store_id, p_kind, true\);/);
  assert.match(interest, /on conflict \(interest_id\) do nothing;/);
  // スカウト返信: respond_scout が「未回答」の時だけ更新し、2回目は例外 → 同じトランザクションの日時保存も取り消される。
  const scout = sqlFn("respond_scout_with_visit_preferences");
  assert.ok(scout.indexOf("perform public.respond_scout(") < scout.indexOf("insert into public.visit_request_preferences"));
  assert.match(s, /scout_id uuid unique references/);
  assert.match(s, /interest_id uuid unique references/);
  // 受付（admin_visit_requests）は0139では作らない（運営が受付したときだけ、0135の admin_claim_visit_request が1件だけ作る）。
  assert.doesNotMatch(s, /insert into public\.(admin_visit_requests|notifications)\b/);
});

test("再実行: 適用済みと途中適用を区別し、既存データを消さず、途中の状態を成功扱いしない", () => {
  const s = src(SQL);
  const pre = s.indexOf("do $$");
  assert.ok(pre > s.indexOf("begin;") && pre < s.indexOf("create table"), "判定は最初の変更より前");
  assert.match(s, /'0139 適用済み: 変更は行っていません/);
  assert.match(s, /'0139 中止（途中まで適用された状態）: 成功扱いにせず/);
  for (const f of ["_validate_visit_preferences(timestamptz[])", "respond_scout_with_visit_preferences(uuid,text,timestamptz[])",
    "send_store_interest_with_visit_preferences(uuid,text,timestamptz[])", "admin_get_visit_preferences(uuid)", "inbox_get_visit_stylist_profile(uuid)"]) {
    assert.ok(s.includes(`'public.${f}'`), f);
  }
  assert.match(s, /to_regclass\('public\.visit_request_preferences'\)/);
  // 黙って作り直す・消す書き方をしない（途中の状態を成功に見せない）。
  assert.doesNotMatch(s, /\bdrop\s+(table|function)\b/i);
  assert.doesNotMatch(s, /\btruncate\b/i);
  assert.doesNotMatch(s, /create or replace/i);
  assert.doesNotMatch(s, /if not exists/i);
  // 全体を1トランザクションで行う（途中で失敗したら何も残らない）。
  assert.match(s, /^begin;/);
  assert.match(s.trimEnd(), /commit;$/);
});
