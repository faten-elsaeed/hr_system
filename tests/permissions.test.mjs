import test from "node:test";
import assert from "node:assert/strict";
import { state } from "../js/core/state.js?v=53";
import { parsePerms, defaultPerms, userPerms, canEdit, canModule, canWriteMailbox } from "../js/core/permissions.js?v=53";
import { MODULES, ROLE_MODULES, PERM_MODULES, COLLECTION_KEYS } from "../js/domain/modules-registry.js?v=53";
import { assertCanWrite } from "../js/core/repository.js?v=53";

function as(user) { state.user = user; }

test("السجل: 57 قسمًا و36 مجموعة", () => {
  assert.equal(Object.keys(MODULES).length, 57);
  assert.equal(COLLECTION_KEYS.length, 36);
  assert.ok(COLLECTION_KEYS.includes("branches"));
  assert.ok(!COLLECTION_KEYS.includes("dashboard"));
  assert.ok(COLLECTION_KEYS.includes("mailbox"));
});

test("parsePerms", () => {
  assert.equal(parsePerms(""), null);
  assert.equal(parsePerms("ليس json"), null);
  assert.deepEqual(parsePerms('{"leaves":"edit"}'), { leaves: "edit" });
  assert.deepEqual(parsePerms({ leaves: "view" }), { leaves: "view" });
});

test("defaultPerms حسب الدور كما كان", () => {
  const viewer = defaultPerms("viewer");
  assert.ok(Object.values(viewer).every(v => v === "view"));
  const employee = defaultPerms("employee");
  assert.ok(Object.values(employee).every(v => v === "view"));
  const hr = defaultPerms("hr");
  assert.equal(hr.employees, "edit");
  assert.equal(hr.audit, "view");
  assert.equal(hr.dashboard, undefined);
  assert.equal(defaultPerms("غير معروف") && Object.keys(defaultPerms("غير معروف")).length, 0);
});

test("admin له كل شيء وقسم المستخدمين له فقط", () => {
  as({ username: "a", role: "admin" });
  assert.ok(canModule("users"));
  assert.ok(canEdit("settings"));
  assert.equal(Object.keys(userPerms()).length, PERM_MODULES.length);
  as({ username: "h", role: "hr" });
  assert.ok(!canModule("users"));
  assert.ok(!canEdit("settings"));
  assert.ok(canEdit("employees"));
});

test("صلاحيات مخصصة تتغلب على الافتراضية", () => {
  as({ username: "x", role: "hr", permissions: JSON.stringify({ leaves: "view" }) });
  assert.ok(canModule("leaves"));
  assert.ok(!canEdit("leaves"));
  assert.ok(!canModule("employees"));
});

test("موظف: عرض فقط عدا بريد/عهدة/طلبات الخاصة", () => {
  as({ username: "e", role: "employee", employee_id: "emp1", permissions: "{}" });
  assert.ok(canModule("my_account")); // "{}" لا تقفل بوابة الموظف
  assert.ok(!canEdit("leaves"));
  assert.ok(canWriteMailbox());
  assertCanWrite("mailbox", {});
  assertCanWrite("custody", { employee_id: "emp1" });
  assert.throws(() => assertCanWrite("custody", { employee_id: "emp2" }), /اطلاع فقط/);
  assertCanWrite("employee_requests", { employee_id: "emp1" });
  assert.throws(() => assertCanWrite("payroll", { employee_id: "emp1" }), /اطلاع فقط/);
  assert.throws(() => assertCanWrite("settings", {}), /للمدير فقط/);
});

test("عرض فقط: لا كتابة بريد/واتساب ولا أي قسم", () => {
  as({ username: "v", role: "viewer", permissions: JSON.stringify({ mailbox: "view", whatsapp: "view", employees: "view" }) });
  assert.ok(canModule("mailbox"));
  assert.ok(!canWriteMailbox());
  assert.throws(() => assertCanWrite("mailbox", {}), /للعرض فقط/);
  assert.throws(() => assertCanWrite("whatsapp", {}), /للعرض فقط/);
  assert.throws(() => assertCanWrite("employees", {}), /للعرض فقط/);
  assert.throws(() => assertCanWrite("audit", {}), /لا يُعدل/);
});

test("أدوار السجل بلا تكرار", () => {
  for (const [role, mods] of Object.entries(ROLE_MODULES)) {
    assert.equal(new Set(mods).size, mods.length, role);
  }
  as(null);
});

import { permMatrixHtml, readPermMatrix, applyPermMatrix, copyFromRoleHtml } from "../js/features/users-admin.js?v=53";

test("مصفوفة الصلاحيات والنسخ السريع من دور آخر", () => {
  assert.match(copyFromRoleHtml("x"), /نسخ سريع من دور آخر/);
  assert.match(permMatrixHtml({ employees: "create", mail_broadcast: true }, "p_"), /عرض \+ إضافة/);
  // نسخ مصفوفة المشرف كنقطة بداية ثم تعديلها قبل الحفظ
  const fields = {};
  const root = { querySelector: sel => {
    const name = sel.match(/name="([^"]+)"/)[1];
    return fields[name] ??= { value: "", checked: false, disabled: false };
  } };
  applyPermMatrix(root, "p_", defaultPerms("supervisor"));
  assert.equal(fields.p_employees.value, "view");
  assert.equal(fields.p_evaluations.value, "edit");
  fields.p_employees.value = "edit"; // تعديل بعد النسخ
  const fd = { get: name => fields[name]?.checked ? "on" : (fields[name]?.value || null) };
  const perms = readPermMatrix(fd, "p_");
  assert.equal(perms.employees, "edit");
  assert.equal(perms.payroll, undefined);
});
