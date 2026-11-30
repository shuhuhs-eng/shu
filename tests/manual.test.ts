import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MANUAL_SECTIONS } from "../lib/admin/manual-content";
import { STAFF_MENU } from "../lib/admin/staff-menu";
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("運営マニュアル: 全16項目・内部リンクのみ・外部スクリプトなし", () => {
  assert.equal(MANUAL_SECTIONS.length, 16);
  assert.equal(new Set(MANUAL_SECTIONS.map((s) => s.id)).size, 16);
  for (const s of MANUAL_SECTIONS) {
    assert.doesNotMatch(s.html, /<script|onclick|onerror|javascript:/i, s.id);
    assert.doesNotMatch(s.html, /beautyreach\.jp/, s.id);
    for (const m of s.html.matchAll(/href="([^"]+)"/g)) assert.match(m[1], /^\/admin(\/|$)/, `${s.id}: ${m[1]}`);
  }
});
test("運営マニュアル: 閲覧は運営（責任者＋有効なスタッフ）のみ・DBは触らない", () => {
  const page = src("app/admin/manual/page.tsx");
  assert.match(page, /requireAdminOperator\("\/admin\/manual"\)/);
  assert.doesNotMatch(page, /\.rpc\(|\.from\(/);
});
test("運営マニュアル: 運営TOPメニュー（責任者・スタッフ両方）に追加", () => {
  assert.match(src("components/admin/admin-nav.tsx"), /\{ href: "\/admin\/manual", label: "運営マニュアル" \}/);
  assert.ok(STAFF_MENU.some((m) => m.href === "/admin/manual"));
});
