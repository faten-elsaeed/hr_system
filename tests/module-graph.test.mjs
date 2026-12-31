// سلامة سلسلة الوحدات: كل import مسمى في المشروع له export مقابل
// في الملف الهدف، وكل ملف مستورَد موجود. يمنع تكرار كسر من نوع
// «does not provide an export named ...» الذي عطّل تسجيل الدخول.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(js|mjs)$/.test(entry.name) ? [path] : [];
  });
}

const files = [...sourceFiles(join(root, "js")), ...sourceFiles(join(root, "tests"))];
const sources = new Map(files.map(f => [f, readFileSync(f, "utf8")]));

// صادرات ملف: أسماء export المعلنة + وجود default.
function exportsOf(path) {
  const src = sources.get(path) ?? readFileSync(path, "utf8");
  const names = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) {
    names.add(m[1]);
  }
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (name) names.add(name);
    }
  }
  return { names, hasDefault: /export\s+default\b/.test(src) };
}

test("every named import has a matching export in its target module", () => {
  const problems = [];
  for (const [file, src] of sources) {
    const rel = file.slice(root.length + 1);
    // صيغ الاستيراد المسمى والافتراضي من ملفات المشروع النسبية
    for (const m of src.matchAll(/import\s+([^;"']+?)\s+from\s+["']([^"']+)["']/g)) {
      const clause = m[1].trim();
      const spec = m[2];
      if (!spec.startsWith(".")) continue; // node: وغيرها خارج المشروع
      const target = resolve(dirname(file), spec.split("?")[0]);
      if (!existsSync(target)) {
        problems.push(`${rel}: imports missing file ${spec}`);
        continue;
      }
      const { names, hasDefault } = exportsOf(target);
      const named = clause.match(/\{([^}]*)\}/);
      if (named) {
        for (const part of named[1].split(",")) {
          const name = part.trim().split(/\s+as\s+/)[0]?.trim();
          if (name && !names.has(name)) {
            problems.push(`${rel}: '${name}' is not exported by ${spec}`);
          }
        }
      }
      const defaultPart = clause.replace(/\{[^}]*\}/, "").replace(/,/g, " ").trim();
      if (defaultPart && !defaultPart.startsWith("*") && !hasDefault) {
        problems.push(`${rel}: default import from ${spec} but it has no default export`);
      }
    }
    // الاستيراد الديناميكي: الملف الهدف موجود على الأقل.
    for (const m of src.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) {
      const spec = m[1];
      if (!spec.startsWith(".")) continue;
      const target = resolve(dirname(file), spec.split("?")[0]);
      if (!existsSync(target)) problems.push(`${rel}: dynamic import of missing file ${spec}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("boot recovery uses a module script element, never eval/Function", () => {
  const boot = readFileSync(join(root, "js/boot.js"), "utf8");
  assert.doesNotMatch(boot, /new Function|\beval\s*\(/);
  assert.match(boot, /createElement\("script"\)/);
  assert.match(boot, /script\.type = "module"/);
});
