import test from "node:test";
import assert from "node:assert/strict";
import { state } from "../js/core/state.js?v=25";
import { depsFor } from "../js/app/router.js?v=25";
import { ALERT_BUNDLE } from "../js/domain/alerts.js?v=25";

const as = role => { state.user = { username: "u", role, employee_id: "emp1" }; };
const set = arr => new Set(arr);

test("تبعيات الشاشات لمدير النظام", () => {
  as("admin");
  assert.deepEqual(set(depsFor("about")), set([]));
  assert.deepEqual(set(depsFor("reports")), set(["employees", "settings"]));
  assert.deepEqual(set(depsFor("mailbox")), set(["mailbox", "employees"]));
  assert.deepEqual(set(depsFor("users")), set(["users", "audit", "settings", "employees"]));
  assert.deepEqual(set(depsFor("alerts")), set(ALERT_BUNDLE));
  for (const k of ["employees", "payroll", "iqamas", "leaves", "users", ...ALERT_BUNDLE]) {
    assert.ok(depsFor("dashboard").includes(k), "dashboard:" + k);
  }
  for (const k of ["settings", "employees", "leaves", "payroll", "attendance", "whatsapp", ...ALERT_BUNDLE]) {
    assert.ok(depsFor("whatsapp").includes(k), "whatsapp:" + k);
  }
  // قائمة قسم: القسم نفسه + employees إن فيه حقل موظف
  assert.deepEqual(set(depsFor("contracts")), set(["contracts", "employees"]));
  assert.deepEqual(set(depsFor("nitaqat")), set(["nitaqat"]));
  assert.deepEqual(set(depsFor("settings")), set(["settings"]));
  assert.deepEqual(set(depsFor("audit")), set(["audit"]));
});

test("حسابي: مجموعات العرض العشر + موظف وإعدادات وحركات/انضباط للسجل الزمني", () => {
  as("admin");
  const deps = depsFor("my_account");
  for (const k of ["contracts", "iqamas", "medical", "attendance", "leaves", "payroll", "documents", "custody", "employee_requests", "mailbox"]) {
    assert.ok(deps.includes(k), k);
  }
  assert.ok(deps.includes("employees") && deps.includes("settings"));
});

test("التبعيات تُفلتر بصلاحية المستخدم", () => {
  as("viewer");
  assert.ok(!depsFor("dashboard").includes("payroll"));
  assert.ok(!depsFor("dashboard").includes("users"));
  assert.ok(depsFor("dashboard").includes("employees"));
  as("employee");
  const deps = depsFor("my_account");
  assert.ok(!deps.includes("discipline")); // لا يراه الموظف أصلًا
  assert.ok(deps.includes("settings")); // الخادم يمنحها للموظف لأرقام التواصل
  assert.ok(!depsFor("alerts").includes("work_permits"));
  assert.ok(depsFor("alerts").includes("iqamas"));
  as(null);
});
