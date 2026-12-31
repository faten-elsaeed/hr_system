import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { icon, hasIcon, ICON_NAMES } from "../js/ui/icons.js?v=23";
import { MODULES } from "../js/domain/modules-registry.js?v=23";

const root = new URL("..", import.meta.url).pathname;
const walk = dir =>
  readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const uiFiles = [
  ...walk(join(root, "js")),
  join(root, "index.html"),
  join(root, "brochure.html"),
].filter(p => /\.(js|html)$/.test(p));
const sources = uiFiles.map(p => [p, readFileSync(p, "utf8")]);

test("كل قسم في MODULES له أيقونة مسجلة", () => {
  for (const [key, m] of Object.entries(MODULES))
    assert.ok(hasIcon(m.icon), `${key}: ${m.icon}`);
});

test("كل اسم أيقونة مستخدم في الواجهة موجود في السجل", () => {
  const used = new Set();
  for (const [, src] of sources) {
    for (const m of src.matchAll(/icon\("([a-z-]+)"/g)) used.add(m[1]);
    for (const m of src.matchAll(/data-icon="([a-z-]+)"/g)) used.add(m[1]);
    // أسماء داخل مصفوفات KPI/اختصارات تُمرر لـ icon(x[..])
    for (const m of src.matchAll(/\["([a-z-]+)","[^"]*"/g))
      if (hasIcon(m[1])) used.add(m[1]);
  }
  assert.ok(used.size >= 30, `used=${used.size}`);
  for (const name of used) assert.ok(hasIcon(name), name);
});

test("لا إيموجي أيقونات في كود الواجهة", () => {
  const emoji =
    /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]|＋|☰|⏰|ℹ|⚙|✉/u;
  for (const [p, src] of sources)
    assert.ok(!emoji.test(src), p.replace(root, ""));
});

test("icon() يرسم SVG بـcurrentColor ويرفض الاسم المجهول", () => {
  const svg = icon("dashboard", 20);
  assert.match(svg, /^<svg class="icon-svg" width="20" height="20"/);
  assert.match(svg, /stroke="currentColor"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.throws(() => icon("no-such-icon"), /أيقونة غير معروفة/);
  assert.ok(ICON_NAMES.length >= 50);
});
