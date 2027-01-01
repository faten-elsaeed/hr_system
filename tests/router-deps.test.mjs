import test from "node:test";
import assert from "node:assert/strict";
import { state } from "../js/core/state.js?v=44";
import { depsFor } from "../js/app/router.js?v=44";
import { ALERT_BUNDLE } from "../js/domain/alerts.js?v=44";

const as = role => { state.user = { username: "u", role, employee_id: "emp1" }; };
const set = arr => new Set(arr);

// pagination خادمي: الشاشات تطلب صفحاتها/ملخصها بنفسها، فلا تبعيات كاملة
// عند الفتح إلا settings الصغيرة وحزمة التنبيهات المحسوبة ومدخلات واتساب.
test("تبعيات الشاشات لمدير النظام", () => {
  as("admin");
  assert.deepEqual(set(depsFor("about")), set([]));
  assert.deepEqual(set(depsFor("dashboard")), set([])); // ملخص خادمي
  assert.deepEqual(set(depsFor("reports")), set(["settings"]));
  assert.deepEqual(set(depsFor("mailbox")), set([])); // صفحتا وارد/صادر
  assert.deepEqual(set(depsFor("users")), set(["settings"])); // صفحتا مستخدمين/تدقيق
  assert.deepEqual(set(depsFor("my_account")), set(["settings"])); // صفحات مفلترة بالموظف
  assert.deepEqual(set(depsFor("alerts")), set(ALERT_BUNDLE));
  for (const k of ["settings", "leaves", "payroll", "attendance", ...ALERT_BUNDLE]) {
    assert.ok(depsFor("whatsapp").includes(k), "whatsapp:" + k);
  }
  assert.ok(!depsFor("whatsapp").includes("employees")); // قائمة خفيفة
  assert.ok(!depsFor("whatsapp").includes("whatsapp")); // سجل بصفحات
  // أقسام القوائم العامة: صفحة واحدة من الخادم، صفر تبعيات كاملة
  for (const k of ["contracts", "nitaqat", "employees", "payroll", "audit", "settings"]) {
    assert.deepEqual(set(depsFor(k)), set([]), k);
  }
});

test("التبعيات تُفلتر بصلاحية المستخدم", () => {
  as("viewer");
  assert.deepEqual(set(depsFor("dashboard")), set([]));
  as("employee");
  assert.deepEqual(set(depsFor("my_account")), set(["settings"]));
  assert.ok(!depsFor("alerts").includes("work_permits"));
  assert.ok(!depsFor("alerts").includes("iqamas")); // الموظف لا يرى أقسام الإدارة
  as(null);
});
