// حارس: لا براندنج سابق في الواجهة، وخط Cairo مضمّن محليًا.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const banned = ["\u0641\u0627\u062a\u0646", "Faten", "faten-software", "Tajawal"];
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
}
test("صفر بقايا براندنج سابق أو خط قديم في ملفات الواجهة", () => {
  const files = ["index.html", "brochure.html", "README.md"].map((f) => join(root, f))
    .concat(walk(join(root, "css")), walk(join(root, "js")), walk(join(root, "assets")));
  for (const f of files) {
    const t = readFileSync(f, "utf8");
    for (const b of banned) assert.ok(!t.includes(b), `${f} يحتوي ${b}`);
  }
  assert.ok(!existsSync(join(root, "assets/faten-software-logo.svg")));
  assert.ok(!existsSync(join(root, "css/vendor-brand.css")));
});
test("Cairo مضمّن محليًا ومتغير الخط مطبق", () => {
  const fonts = readFileSync(join(root, "css/fonts.css"), "utf8");
  assert.match(fonts, /@font-face\{font-family:"Cairo";src:url\(data:font\/woff2;base64,/);
  assert.match(fonts, /font-weight:200 1000/);
  assert.match(fonts, /font-display:swap/);
  assert.match(fonts, /--font-family:"Cairo"/);
  assert.match(readFileSync(join(root, "css/base.css"), "utf8"), /font-family:var\(--font-family\)/);
  assert.match(readFileSync(join(root, "brochure.html"), "utf8"), /css\/fonts\.css\?v=33/);
});
