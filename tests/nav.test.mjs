// اختبار نموذج القائمة الجانبية: بحث وترتيب وأيقونات المجموعات
import test from "node:test";
import assert from "node:assert/strict";
import { filterNavGroups, normalizeSearch, sortNavGroups, groupIcon, nextOpenGroup, resolveOpenGroup } from "../js/ui/nav-model.js?v=44";
import { MODULES } from "../js/domain/modules-registry.js?v=44";
import { hasIcon } from "../js/ui/icons.js?v=44";

const groups = () => {
  const g = {};
  Object.entries(MODULES).forEach(([k, m]) => { (g[m.group] = g[m.group] || []).push([k, m]); });
  return Object.entries(g);
};

test("بحث القائمة يفلتر الأقسام بالعنوان مع توحيد الهمزات", () => {
  const hit = filterNavGroups(groups(), "اقامات");
  assert.deepEqual(hit.map(([g]) => g), ["الوثائق والامتثال"]);
  assert.deepEqual(hit[0][1].map(([k]) => k), ["iqamas"]);
  assert.equal(filterNavGroups(groups(), "zzz").length, 0);
  assert.equal(filterNavGroups(groups(), "").length, groups().length);
});

test("بحث باسم المجموعة يظهر كل أقسامها", () => {
  const hit = filterNavGroups(groups(), "الرواتب");
  assert.equal(hit.length, 1);
  assert.equal(hit[0][1].length, groups().find(([g]) => g === "الرواتب")[1].length);
});

test("ترتيب المجموعات: الرئيسية ثم منصة الموظف وإدارة النظام أخيرًا", () => {
  const sorted = sortNavGroups(groups());
  assert.equal(sorted[0][0], "الرئيسية");
  assert.equal(sorted[1][0], "منصة الموظف");
  assert.equal(sorted[sorted.length-1][0], "إدارة النظام");
});

test("كل مجموعة لها أيقونة موجودة في السجل", () => {
  for (const [g] of groups()) assert.ok(hasIcon(groupIcon(g)), g);
  assert.equal(normalizeSearch("الإقامات"), "الاقامات");
});

test("Accordion أحادي: مجموعة واحدة مفتوحة وفتح أخرى يقفل السابقة", () => {
  // الافتراضي: مجموعة القسم الحالي
  assert.equal(resolveOpenGroup(undefined, "العاملون"), "العاملون");
  assert.equal(resolveOpenGroup(undefined, undefined), null);
  // فتح مجموعة جديدة يستبدل المفتوحة (لا تتجمع)
  let open = nextOpenGroup(undefined, "العاملون", "الرواتب");
  assert.equal(open, "الرواتب");
  open = nextOpenGroup(open, "العاملون", "التأمينات");
  assert.equal(open, "التأمينات");
  // الضغط على المفتوحة نفسها يقفلها
  assert.equal(nextOpenGroup(open, "العاملون", "التأمينات"), null);
  // بعد قفل الكل، الفتح من جديد يعمل
  assert.equal(nextOpenGroup(null, "العاملون", "العاملون"), "العاملون");
});
