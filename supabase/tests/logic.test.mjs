// Local logic tests for the Supabase backend (pure modules only).
// Run: node --test supabase/tests/logic.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  allowed, effectivePerms, employeeInScope, filterSettingsRows,
  mailboxVisibleToEmployee, mustChangePassword, normId, publicUser,
  sanitizePerms, scopeFor,
} from "../functions/hr-api/_shared/permissions.ts";
import { daysUntil, queryRows } from "../functions/hr-api/_shared/query.ts";
import { backupRetentionKeep } from "../functions/hr-api/_shared/backup.ts";
import { sanitizeErrorText } from "../functions/hr-api/_shared/errors.ts";

const admin = { id: "u1", username: "admin", role: "admin" };
const hr = { id: "u2", username: "hr", role: "hr", branch_scope: "الكل", department_scope: "الكل" };
const managerScoped = { id: "u3", username: "m", role: "manager", branch_scope: "المدينة", department_scope: "الكل" };
const employee = { id: "u4", username: "e", role: "employee", employee_id: "emp_1" };
const viewer = { id: "u5", username: "v", role: "viewer" };

test("effectivePerms: admin all edit, employee fixed, viewer view-only", () => {
  assert.equal(effectivePerms(admin).users, "edit");
  assert.equal(effectivePerms(employee).leaves, "edit");
  assert.equal(effectivePerms(employee).employees, "view");
  assert.equal(effectivePerms(viewer).employees, "view");
  assert.equal(effectivePerms(viewer).payroll, undefined);
  assert.equal(effectivePerms(hr).audit, "view");
  assert.equal(effectivePerms(hr).settings, "view");
});

test("effectivePerms: custom permissions replace role defaults, users never granted", () => {
  const u = { ...hr, permissions: JSON.stringify({ employees: "view", users: "edit", whatsapp: "edit" }) };
  const p = effectivePerms(u);
  assert.equal(p.employees, "view");
  assert.equal(p.users, undefined);
  assert.equal(p.settings, "view"); // whatsapp needs public settings
  assert.equal(p.contracts, undefined);
});

test("allowed: write guards and Arabic errors", () => {
  assert.throws(() => allowed(viewer, "employees", true), /للعرض فقط/);
  assert.throws(() => allowed(hr, "users", false), /للمدير فقط/);
  assert.throws(() => allowed(admin, "audit", true), /لا يُعدل/);
  assert.throws(() => allowed(hr, "settings", true), /للعرض فقط/); // parity: view check first
  assert.throws(() => allowed(admin, "nope", false), /قسم غير معروف/);
  allowed(employee, "custody", true); // acknowledgment exception
});

test("scope: branch/department and employee descriptors", () => {
  assert.deepEqual(scopeFor(admin), { mode: "all" });
  assert.deepEqual(scopeFor(managerScoped),
    { mode: "branch_department", branch: "المدينة", department: "الكل" });
  assert.deepEqual(scopeFor(employee, "الإدارة"),
    { mode: "employee", employee_id: "emp_1", department: "الإدارة" });
  assert.equal(employeeInScope(managerScoped, { branch: "المدينة", department: "أي" }), true);
  assert.equal(employeeInScope(managerScoped, { branch: "جدة", department: "أي" }), false);
  assert.equal(employeeInScope(managerScoped, null), false);
});

test("settings filtering: sensitive keys never leave, public keys for non-admin", () => {
  const rows = [
    { key: "whatsapp_sender_number", value: "+9665" },
    { key: "error_alert_email", value: "a@b.c" },
    { key: "fingerprint_token", value: "secret" },
  ];
  assert.deepEqual(filterSettingsRows(hr, rows).map((r) => r.key),
    ["whatsapp_sender_number"]);
  assert.deepEqual(filterSettingsRows(admin, rows).map((r) => r.key),
    ["whatsapp_sender_number", "error_alert_email"]);
});

test("mailbox visibility for employee", () => {
  const emp = { department: "الإدارة" };
  assert.equal(mailboxVisibleToEmployee({ recipient_type: "all" }, "emp_1", emp), true);
  assert.equal(mailboxVisibleToEmployee(
    { recipient_type: "department", department: "الإدارة" }, "emp_1", emp), true);
  assert.equal(mailboxVisibleToEmployee(
    { recipient_type: "department", department: "أخرى" }, "emp_1", emp), false);
  assert.equal(mailboxVisibleToEmployee(
    { recipient_type: "employee", employee_id: "emp_2" }, "emp_1", emp), false);
  assert.equal(mailboxVisibleToEmployee(
    { sender_employee_id: "emp_1" }, "emp_1", emp), true);
});

test("mustChangePassword + publicUser shape", () => {
  assert.equal(mustChangePassword({ must_change_password: true }), true);
  assert.equal(mustChangePassword({ must_change_password: "نعم" }), true);
  assert.equal(mustChangePassword({ must_change_password: false }), false);
  const pu = publicUser(employee);
  assert.equal(pu.branch_scope, "الكل");
  assert.ok(JSON.parse(pu.permissions).my_account);
});

test("sanitizePerms keeps reports/my_account, drops users and junk", () => {
  const out = JSON.parse(sanitizePerms(
    { employees: "edit", users: "edit", reports: "view", bogus: "edit", leaves: "x" }));
  assert.deepEqual(out, { employees: "edit", reports: "view" });
});

test("normId normalizes Saudi mobile and ids", () => {
  assert.equal(normId("+966512345678"), "0512345678");
  assert.equal(normId("0512-345-678"), "0512345678");
  assert.equal(normId("ABC-123"), "abc123");
});

const rows100 = Array.from({ length: 100 }, (_, i) => ({
  id: "emp_" + i, name_ar: "موظف " + i, employee_no: "DUMMY-" + String(i + 1).padStart(4, "0"),
  employment_status: i % 10 === 0 ? "إجازة" : "نشط", basic_salary: 1000 + i,
}));

test("queryRows: server pagination contract", () => {
  const q = queryRows(rows100, { page: 2, page_size: 25 });
  assert.equal(q.total, 100); assert.equal(q.pages, 4);
  assert.equal(q.rows.length, 25); assert.equal(q.rows[0].id, "emp_25");
  assert.deepEqual(q.facets.status.sort(), ["إجازة", "نشط"].sort());
  const last = queryRows(rows100, { page: 99, page_size: 25 });
  assert.equal(last.page, 4);
});

test("queryRows: search + filter + sort + export_all + fields", () => {
  assert.equal(queryRows(rows100, { search: "dummy-0099" }).total, 1);
  assert.equal(queryRows(rows100, { filters: { status: "إجازة" } }).total, 10);
  assert.equal(queryRows(rows100,
    { filters: { employment_status: { ne: "نشط" } } }).total, 10);
  const sorted = queryRows(rows100,
    { sort: { field: "basic_salary", dir: "desc" }, page_size: 3 });
  assert.equal(sorted.rows[0].basic_salary, 1099);
  const exp = queryRows(rows100, { export_all: true, fields: ["name_ar"] });
  assert.equal(exp.rows.length, 100);
  assert.deepEqual(Object.keys(exp.rows[0]).sort(), ["id", "name_ar"]);
});

test("daysUntil", () => {
  assert.equal(daysUntil("2027-01-11", "2027-01-01"), 10);
  assert.equal(daysUntil("", "2027-01-01"), 9999);
  assert.equal(daysUntil("bad", "2027-01-01"), 9999);
});

test("backup retention: 14 daily + weekly", () => {
  const names = Array.from({ length: 40 }, (_, i) => {
    const d = new Date(2027, 0, 40 - i);
    const s = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return `HR-backup-${s}-0200-daily.json`;
  });
  const keep = backupRetentionKeep(names);
  assert.ok(keep.size >= 14 && keep.size <= 22, `keep=${keep.size}`);
  assert.ok(keep.has(names[0]));
});

test("error sanitization strips secrets, emails, urls, long numbers", () => {
  const out = sanitizeErrorText(
    "fail token=abc123 mail a@b.com https://x.y/z id 123456789012");
  assert.ok(!out.includes("abc123") && !out.includes("a@b.com") &&
    !out.includes("https://") && !out.includes("123456789012"));
});

import { createsManagerCycle, evaluateGeofence, haversineM, validCoords } from "../functions/hr-api/_shared/geo.ts";

test("geo: haversine known distance and coord validation", () => {
  // المدينة المنورة -> مكة المكرمة ≈ 340 كم
  const d = haversineM({ latitude: 24.4672, longitude: 39.6111 },
    { latitude: 21.4225, longitude: 39.8262 });
  assert.ok(d > 330000 && d < 350000, String(d));
  assert.equal(haversineM({ latitude: 24.4672, longitude: 39.6111 },
    { latitude: 24.4672, longitude: 39.6111 }), 0);
  assert.equal(validCoords("", 39.6), null);
  assert.equal(validCoords(91, 39.6), null);
  assert.deepEqual(validCoords("24.4672", "39.6111"),
    { latitude: 24.4672, longitude: 39.6111 });
});

test("geofence: inside/outside/unverified verdicts", () => {
  const branch = { latitude: 24.4672, longitude: 39.6111, geofence_radius_m: 200 };
  assert.equal(evaluateGeofence({ latitude: 24.4673, longitude: 39.6112 }, branch).status, "inside");
  const out = evaluateGeofence({ latitude: 24.4772, longitude: 39.6111 }, branch);
  assert.equal(out.status, "outside");
  assert.ok(out.distance_m > 1000 && out.radius_m === 200);
  // بلا إحداثيات جهاز أو فرع بلا إحداثيات: قبول بلا تحقق (السلوك القديم)
  assert.equal(evaluateGeofence(null, branch).status, "unverified");
  assert.equal(evaluateGeofence({ latitude: 24.4672, longitude: 39.6111 },
    { latitude: null, longitude: null }).status, "unverified");
  assert.equal(evaluateGeofence({ latitude: 24.4672, longitude: 39.6111 }, null).status, "unverified");
  // نطاق افتراضي 200 عند غيابه
  assert.equal(evaluateGeofence({ latitude: 24.4685, longitude: 39.6111 },
    { latitude: 24.4672, longitude: 39.6111 }).status, "inside");
});

test("manager tree: self, direct and indirect cycles refused", () => {
  const tree = { a: "b", b: "c", c: null, d: "a" };
  const of = (id) => tree[id] ?? null;
  assert.equal(createsManagerCycle("a", "a", of), true);
  assert.equal(createsManagerCycle("c", "a", of), true); // a يتبع c أصلًا
  assert.equal(createsManagerCycle("c", "d", of), true); // d->a->b->c
  assert.equal(createsManagerCycle("d", "c", of), false);
  assert.equal(createsManagerCycle("x", "c", of), false);
  assert.equal(createsManagerCycle("x", "", of), false);
  const loop = { a: "b", b: "a" };
  assert.equal(createsManagerCycle("x", "a", (id) => loop[id] ?? null), true);
});

test("branches perms: hr edits, manager/payroll/viewer view, employee none", () => {
  assert.equal(effectivePerms(hr).branches, "edit");
  assert.equal(effectivePerms(admin).branches, "edit");
  assert.equal(effectivePerms(managerScoped).branches, "view");
  assert.equal(effectivePerms(viewer).branches, "view");
  assert.equal(effectivePerms(employee).branches, undefined);
  assert.throws(() => allowed(managerScoped, "branches", true), /للعرض فقط/);
});

test("منصة الموظف: عرض سلفي/إنذاراتي/تقييماتي ونطاق مقيد بالموظف نفسه", () => {
  const p = effectivePerms(employee);
  assert.equal(p.loans, "view");
  assert.equal(p.discipline, "view");
  assert.equal(p.evaluations, "view");
  assert.deepEqual(scopeFor(employee), { mode: "employee", employee_id: employee.employee_id, department: "" });
  assert.throws(() => allowed(employee, "loans", true));
  assert.throws(() => allowed(employee, "discipline", true));
});
