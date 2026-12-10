// 0140: 運営への返信通知・サロン向けプロフィールの返却項目・SQLの再実行判定。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { inboxProfileMatch } = require("../lib/scouts/public-view-data");

const src = (f: string) => readFileSync(f, "utf8");
const SQL = src("docs/0140-visit-operations/0140_visit_operations.sql");
const fn = (name: string) => {
  const start = SQL.search(new RegExp(`create (or replace )?function public\\.${name}\\(`));
  assert.ok(start >= 0, name);
  const body = SQL.indexOf("$$", start);
  return SQL.slice(start, SQL.indexOf("$$;", body + 2) + 3);
};
const AXES = { education: 1, challenge: 2, personal_brand: 3, collaboration: 4, autonomy: 5, work_flexibility: 6, relationship_distance: 7, hierarchy: 8 };

test("返信の通知トリガー: 通知の作成に失敗しても、返信の保存は止めない", () => {
  const t = fn("_notify_visit_reply_to_operators");
  assert.match(t, /exception when others then\s+raise warning '_notify_visit_reply_to_operators failed/);
  // 通知処理はすべて例外を受け止める範囲の内側にあり、最後に必ず new を返す。
  const guarded = t.slice(t.indexOf("  begin\n"), t.indexOf("exception when others"));
  assert.match(guarded, /perform public\._notify_operators\(/);
  assert.match(guarded, /select r\.id, t\.audience/);
  assert.match(t, /end;\n  return new;\nend \$\$;$/);
});

test("サロン向けプロフィール: 美容師・店舗のID、画像の保存パスを返さない（相性はDBで計算）", () => {
  const p = fn("inbox_get_visit_stylist_profile");
  for (const key of ["stylistId", "storeId", "avatarPath", "avatar_path", "public.profiles", "instagram", "email", "phone"]) {
    assert.ok(!p.includes(key), key);
  }
  assert.match(p, /v_match := public\.calculate_store_stylist_match\(v_store, v_stylist\);\s+exception when others then\s+v_match := null;/);
  assert.match(p, /return v_profile \|\| jsonb_build_object\('match', v_match\);/);
  for (const guard of ["t.audience = 'salon'", "public.is_store_accessible(r.store_id)", "public._admin_inbox_can_see(t.id, auth.uid())", "s.visibility = 'PUBLIC'", "public.stylist_salon_publishable(s.user_id)"]) {
    assert.ok(p.includes(guard), guard);
  }
  const page = src("app/messages/[threadId]/page.tsx");
  assert.match(page, /inboxProfileMatch\(profile\?\.match\)/);
  assert.doesNotMatch(page, /calculateStoreStylistMatch|signPublicStylistAvatars|stylistId|storeId|avatarPath|service_role|createAdminClient/);
});

test("サロン向けプロフィール: 相性はDBの結果が8軸そろった数値のときだけ表示する", () => {
  assert.deepEqual(inboxProfileMatch({ available: true, overall_score: 80, axis_scores: AXES }), { overall_score: 80, axis_scores: AXES });
  for (const bad of [null, undefined, [], "x", { available: false, reason: "no_culture" }, { available: true, overall_score: "80", axis_scores: AXES },
    { available: true, overall_score: 80 }, { available: true, overall_score: 80, axis_scores: { ...AXES, hierarchy: "8" } },
    { available: true, overall_score: 80, axis_scores: { education: 1 } }]) {
    assert.equal(inboxProfileMatch(bad), null, JSON.stringify(bad));
  }
});

test("再実行: 前提なし・適用済み・途中適用を区別し、何も削除せず、途中の状態を成功扱いしない", () => {
  const pre = SQL.indexOf("do $$");
  assert.ok(pre > SQL.indexOf("begin;") && pre < SQL.search(/create (or replace )?function/), "判定は最初の変更より前");
  for (const msg of ["'0140 中止（前提が未適用）: 何も変更していません。'", "'0140 適用済み: 変更は行っていません", "'0140 中止（途中まで適用された状態）: 成功扱いにせず"]) {
    assert.ok(SQL.includes(msg), msg);
  }
  // 0139の関数を置き換える部分は、存在ではなく中身（0140の内容か）で判定する。
  for (const marker of ["like '%interview_requested%'", "like '%''interview''%'", "like '%calculate_store_stylist_match%'"]) assert.ok(SQL.includes(marker), marker);
  for (const obj of ["admin_confirm_visit_schedule(uuid,timestamptz,date,time,uuid,uuid)", "admin_get_visit_participants(uuid)", "_notify_visit_reply_to_operators()", "tgname = 'zz_visit_reply_to_operators'"]) {
    assert.ok(SQL.includes(obj), obj);
  }
  // 中身の判定に使う目印が、実際に置き換え後の定義に含まれていること（判定と定義がずれないこと）。
  assert.match(fn("respond_scout_with_visit_preferences"), /interview_requested/);
  assert.match(fn("send_store_interest_with_visit_preferences"), /'interview'/);
  assert.match(fn("inbox_get_visit_stylist_profile"), /calculate_store_stylist_match/);
  assert.doesNotMatch(SQL, /\bdrop\s+(table|function|trigger)\b|\btruncate\b|\bdelete\s+from\b|(table|function|trigger|index)\s+if not exists/i);
  assert.match(SQL, /^begin;/);
  assert.match(SQL.trimEnd(), /commit;$/);
});
