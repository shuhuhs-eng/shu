import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingForPublish, publishMissingMessage, PUBLISH_REQUIRED_FIELDS } from "../lib/salon/store-publish";

const full = { salonName: "A", prefecture: "東京都", city: "渋谷区", streetAddress: "1-2-3", employeeSizeCode: "s1", bio: "紹介", visibility: "PUBLIC" };

test("公開に必要なのは6項目（DBの _store_profile_complete と同じ）", () => {
  assert.equal(PUBLISH_REQUIRED_FIELDS.length, 6);
  assert.deepEqual(missingForPublish(full), []);
});
test("非公開なら空でも途中保存できる", () => {
  assert.deepEqual(missingForPublish({ visibility: "PRIVATE" }), []);
});
test("公開で足りない項目は具体名で示す（空白だけも未入力）", () => {
  const m = missingForPublish({ ...full, city: "  ", bio: "", employeeSizeCode: "" });
  assert.deepEqual(m.map((x) => x.key), ["city", "employeeSizeCode", "bio"]);
  const msg = publishMissingMessage(m);
  for (const l of ["市区町村", "従業員数", "店舗紹介"]) assert.ok(msg.includes(l));
  assert.ok(!msg.includes("都道府県"));
});
test("全項目が入れば公開できる", () => assert.deepEqual(missingForPublish({ ...full }), []));
test("画面表示: 店舗紹介は『掲載時必須』、『任意』ではない／6項目に必須表示", () => {
  const intro = readFileSync("components/salon-profile/store-intro-field.tsx", "utf8");
  assert.ok(intro.includes("店舗紹介（掲載時必須）") && !intro.includes("店舗紹介（任意）"));
  const form = readFileSync("components/salon-profile/salon-store-profile-form.tsx", "utf8");
  for (const l of ["店舗名（屋号）【必須】", "都道府県【必須】", "市区町村【必須】", "番地・建物名【必須】", "従業員数（規模）【必須】"]) assert.ok(form.includes(l), l);
  assert.ok(!form.includes("市区町村（任意）") && !form.includes("番地・建物名（任意）"));
});
