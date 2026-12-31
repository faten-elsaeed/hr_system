import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PHRASES } from "../js/core/i18n-phrases.js?v=39";
import { setLang, trText } from "../js/core/i18n.js?v=39";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const AR = /[\u0600-\u06FF]/;
// استثناءات موثقة: بيانات تجريبية (بيانات لا واجهة)، وقاموس الترجمة نفسه،
// وسلاسل تحويل الأرقام العربية/الفارسية.
const EXCLUDED_FILES = new Set([
  "js/domain/demo-data.js",
  "js/core/i18n.js",
  "js/core/i18n-phrases.js"
]);
const ALLOW = new Set(["٠١٢٣٤٥٦٧٨٩", "۰۱۲۳۴۵۶۷۸۹", "عربي"]);

function fragments(v) {
  const out = [];
  if (v.includes("<")) {
    for (const m of v.matchAll(/(?:placeholder|title|aria-label)="([^"]*)"/g)) {
      if (AR.test(m[1])) out.push(m[1].trim());
    }
    const text = v.replace(/<[^>]*>/g, "\n");
    for (const part of text.split(/\$\{[^}]*\}/)) {
      for (const line of part.split("\n")) {
        const clean = line.trim().replace(/^["'`]+|["'`]+$/g, "");
        if (AR.test(clean)) out.push(clean);
      }
    }
  } else {
    for (const part of v.split(/\$\{[^}]*\}/)) {
      const clean = part.trim();
      if (AR.test(clean)) out.push(clean);
    }
  }
  return out;
}

function uiFiles(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? uiFiles(join(dir, e.name)) : [join(dir, e.name)]);
}

test("i18n عميق: كل نص واجهة عربي في الكود مغطى بالقاموس", () => {
  const files = [...uiFiles("js").filter(f => f.endsWith(".js")), "index.html"]
    .filter(f => !EXCLUDED_FILES.has(f));
  const missing = [];
  let covered = 0;
  const literalRe = /"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|`([^`\\]*(?:\\.[^`\\]*)*)`/gs;
  for (const file of files) {
    let src = readFileSync(join(root, file), "utf8");
    src = src.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const values = file.endsWith(".html")
      ? [src]
      : [...src.matchAll(literalRe)].map(m => m[1] ?? m[2] ?? m[3]);
    for (const v of values) {
      if (!AR.test(v)) continue;
      for (const frag of fragments(v)) {
        if (!frag || ALLOW.has(frag)) continue;
        if (frag in PHRASES) covered++;
        else if (!frag.includes("\n") && !frag.includes("=>")) missing.push(`${file}: ${frag}`);
      }
    }
  }
  assert.ok(covered > 800, `covered=${covered}`);
  assert.deepEqual([...new Set(missing)], []);
});

test("i18n عميق: ترجمة نصوص ورسائل خادم وديناميكية، والعربي يبقى كما هو", () => {
  setLang("en");
  assert.equal(trText("بيانات الدخول غير صحيحة"), "Incorrect login credentials");
  assert.equal(trText("تم تصدير 12 سجل"), "Exported 12 records");
  assert.equal(trText("صلاحيتك في هذا القسم للعرض فقط"), "Your permission in this section is view-only");
  assert.ok(!AR.test(trText("لوحة المعلومات")));
  setLang("ar");
  assert.equal(trText("بيانات الدخول غير صحيحة"), "بيانات الدخول غير صحيحة");
});

test("i18n عميق: قيم القاموس الإنجليزية بلا عربي إلا المستثنى", () => {
  const bad = Object.entries(PHRASES)
    .filter(([k, v]) => AR.test(v) && !ALLOW.has(k) && !/٠|۰/.test(k));
  assert.deepEqual(bad, []);
  assert.ok(Object.keys(PHRASES).length > 900);
});
