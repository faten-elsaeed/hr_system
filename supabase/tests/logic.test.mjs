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
import { backupRetentionKeep, nextBackupRunAt } from "../functions/hr-api/_shared/backup.ts";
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
  assert.deepEqual(scopeFor(employee, "الإدارة", "br1"),
    { mode: "employee", employee_id: "emp_1", department: "الإدارة", branch_id: "br1" });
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

test("next backup run: daily 02:00 Asia/Riyadh (23:00 UTC)", () => {
  assert.equal(nextBackupRunAt(new Date("2027-01-01T20:00:00Z")), "2027-01-02 02:00");
  assert.equal(nextBackupRunAt(new Date("2027-01-01T22:59:00Z")), "2027-01-02 02:00");
  assert.equal(nextBackupRunAt(new Date("2027-01-01T23:00:00Z")), "2027-01-03 02:00");
  assert.equal(nextBackupRunAt(new Date("2027-01-01T23:30:00Z")), "2027-01-03 02:00");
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
  assert.deepEqual(scopeFor(employee), { mode: "employee", employee_id: employee.employee_id, department: "", branch_id: "" });
  assert.throws(() => allowed(employee, "loans", true));
  assert.throws(() => allowed(employee, "discipline", true));
});

import { resolveChainSteps, fallbackChain } from "../functions/hr-api/_shared/approvals.ts";

const EMP = (id, manager_id = null, name_ar = id) => ({ id, manager_id, name_ar });
function ctx(over = {}) {
  const emps = over.emps || [EMP("emp", "mgr"), EMP("mgr", "gm"), EMP("gm"),
    EMP("hr1", "gm"), EMP("bm", "gm"), EMP("del", "gm")];
  return {
    requester: over.requester || emps[0],
    branch: over.branch === undefined
      ? { id: "b1", manager_employee_id: "bm", hr_employee_id: "hr1" } : over.branch,
    employeesById: new Map(emps.map((e) => [e.id, e])),
    delegations: over.delegations || [],
    generalManagerId: over.generalManagerId || "",
    today: "2027-01-01",
  };
}

test("اعتمادات: إجازة = مدير مباشر ثم موارد بشرية، وسلفة تنتهي بالمدير العام", () => {
  const leave = resolveChainSteps(fallbackChain("إجازة"), ctx());
  assert.deepEqual(leave.map((s) => [s.approver_employee_id, s.status]),
    [["mgr", "بانتظار"], ["hr1", "بانتظار"]]);
  const loan = resolveChainSteps(fallbackChain("سلفة"), ctx());
  assert.deepEqual(loan.map((s) => s.approver_employee_id), ["mgr", "gm"]);
  // المدير العام المضبوط في الإعدادات يقدَّم على أعلى الشجرة
  const loan2 = resolveChainSteps(fallbackChain("سلفة"),
    ctx({ generalManagerId: "bm" }));
  assert.equal(loan2[1].approver_employee_id, "bm");
});

test("اعتمادات: بلا مدير مباشر تروح لموارد الفرع، وبلا فرع تتخطى بسبب", () => {
  const noMgr = ctx({ requester: EMP("emp", null) });
  const s = resolveChainSteps([{ type: "manager" }], noMgr);
  assert.equal(s[0].approver_employee_id, "hr1");
  assert.match(s[0].approver_role_label, /لا مدير مباشر/);
  const noBranch = resolveChainSteps([{ type: "manager" }, { type: "hr" }],
    ctx({ requester: EMP("emp", null), branch: null }));
  assert.deepEqual(noBranch.map((x) => x.status), ["متخطى", "متخطى"]);
  assert.ok(noBranch.every((x) => x.skip_reason));
});

test("اعتمادات: لا اعتماد للنفس — يتصعد للأعلى أو يتخطى", () => {
  // مدير الفرع يطلب إجازة: خطوة مدير الفرع تتصعد لمديره
  const bmReq = ctx({ requester: EMP("bm", "gm") });
  const s = resolveChainSteps([{ type: "branch_manager" }], bmReq);
  assert.equal(s[0].approver_employee_id, "gm");
  // المعتمد المحدد هو صاحب الطلب ولا مدير فوقه: تخطي
  const topReq = ctx({ requester: EMP("gm", null) });
  const s2 = resolveChainSteps(
    [{ type: "specific", employee_id: "gm" }, { type: "general_manager" }], topReq);
  assert.deepEqual(s2.map((x) => x.status), ["متخطى", "متخطى"]);
});

test("اعتمادات: التفويض الساري يحوّل الخطوة للبديل، والمنتهي لا", () => {
  const active = [{ employee_id: "mgr", delegate_employee_id: "del",
    from_date: "2026-12-30", to_date: "2027-01-05", status: "نشط" }];
  const s = resolveChainSteps([{ type: "manager" }], ctx({ delegations: active }));
  assert.equal(s[0].approver_employee_id, "del");
  assert.match(s[0].approver_role_label, /مفوّض عن/);
  const expired = [{ ...active[0], to_date: "2026-12-31" }];
  assert.equal(resolveChainSteps([{ type: "manager" }],
    ctx({ delegations: expired }))[0].approver_employee_id, "mgr");
  // البديل هو صاحب الطلب: لا تحويل
  const selfDel = [{ ...active[0], delegate_employee_id: "emp" }];
  assert.equal(resolveChainSteps([{ type: "manager" }],
    ctx({ delegations: selfDel }))[0].approver_employee_id, "mgr");
});

test("اعتمادات: نفس المعتمد مرتين يتخطى الثانية، وصلاحيات الإعدادات", () => {
  const s = resolveChainSteps(
    [{ type: "manager" }, { type: "specific", employee_id: "mgr" }], ctx());
  assert.deepEqual(s.map((x) => x.status), ["بانتظار", "متخطى"]);
  assert.equal(effectivePerms(hr).approval_chains, "edit");
  assert.equal(effectivePerms(hr).delegations, "edit");
  assert.equal(effectivePerms(employee).approval_steps, "view");
  assert.equal(effectivePerms(employee).approval_chains, undefined);
  assert.throws(() => allowed(managerScoped, "approval_chains", true), /الموارد البشرية فقط/);
  assert.throws(() => allowed(admin, "approval_steps", true), /إجراءات الاعتماد فقط/);
});

import { bonusForPayroll, circularVisibleTo, computeLeaveBalance,
  taskDisplayStatus } from "../functions/hr-api/_shared/school.ts";

test("رصيد إجازة: سياسة + تعديلات - سنوية معتمدة في السنة، والمعلق منفصل", () => {
  const bal = computeLeaveBalance({
    entitlement: 21, year: 2027,
    leaves: [
      { leave_type: "سنوية", start_date: "2027-03-01", days: 5, status: "معتمد" },
      { leave_type: "سنوية", start_date: "2027-06-01", days: 3, status: "قيد الإجراء" },
      { leave_type: "مرضية", start_date: "2027-02-01", days: 4, status: "معتمد" },
      { leave_type: "سنوية", start_date: "2026-12-01", days: 7, status: "معتمد" },
    ],
    adjustments: [
      { year: 2027, days: 2, status: "نشط" },
      { year: 2027, days: -1, status: "موقوف" },
      { year: 2026, days: 5, status: "نشط" },
    ],
  });
  assert.deepEqual(bal, { year: 2027, entitlement: 21, adjustments: 2,
    used: 5, pending: 3, balance: 18 });
});

test("مهام: متأخرة تُحسب من الاستحقاق ولا تطغى على المكتملة", () => {
  assert.equal(taskDisplayStatus({ status: "قيد التنفيذ", due_date: "2027-01-01" }, "2027-01-02"), "متأخرة");
  assert.equal(taskDisplayStatus({ status: "جديدة", due_date: "2027-01-03" }, "2027-01-02"), "جديدة");
  assert.equal(taskDisplayStatus({ status: "مكتملة", due_date: "2026-01-01" }, "2027-01-02"), "مكتملة");
});

test("تعاميم: الظهور حسب الجمهور فرع/قسم/الكل", () => {
  const emp = { branch_id: "b1", department: "الموارد البشرية" };
  assert.equal(circularVisibleTo({ audience: "الكل" }, emp), true);
  assert.equal(circularVisibleTo({ audience: "فرع", branch_id: "b1" }, emp), true);
  assert.equal(circularVisibleTo({ audience: "فرع", branch_id: "b2" }, emp), false);
  assert.equal(circularVisibleTo({ audience: "قسم", department: "الموارد البشرية" }, emp), true);
  assert.equal(circularVisibleTo({ audience: "قسم", department: "المالية" }, emp), false);
  assert.equal(circularVisibleTo({ audience: "فرع", branch_id: "b1" }, null), false);
});

test("مكافآت المسير: معتمد شهر الاستحقاق فقط ومرة واحدة", () => {
  const rows = [
    { id: "1", employee_id: "e1", kind: "مكافأة", amount: 500, period: "2027-01", status: "معتمد" },
    { id: "2", employee_id: "e1", kind: "خصم", amount: 200, period: "2027-01", status: "معتمد" },
    { id: "3", employee_id: "e1", kind: "مكافأة", amount: 900, period: "2027-01", status: "دخل المسير", payroll_id: "pay_x" },
    { id: "4", employee_id: "e1", kind: "مكافأة", amount: 300, period: "2027-02", status: "معتمد" },
    { id: "5", employee_id: "e2", kind: "مكافأة", amount: 700, period: "2027-01", status: "معتمد" },
    { id: "6", employee_id: "e1", kind: "خصم", amount: 100, period: "2027-01", status: "مسودة" },
  ];
  assert.deepEqual(bonusForPayroll(rows, "e1", "2027-01"),
    { bonus: 500, deduction: 200, ids: ["1", "2"] });
});

test("صلاحيات المرحلة الرابعة: تقويم/تعاميم عرض للكل وتعديل hr، وموظف يعرض ما يخصه", () => {
  const payroll = { id: "u6", username: "p", role: "payroll" };
  const manager = { id: "u7", username: "m", role: "manager" };
  assert.equal(effectivePerms(hr).school_calendar, "edit");
  assert.equal(effectivePerms(hr).circulars, "edit");
  assert.equal(effectivePerms(manager).school_calendar, "view");
  assert.equal(effectivePerms(manager).teacher_schedule, "edit");
  assert.equal(effectivePerms(manager).tasks, "edit");
  assert.equal(effectivePerms(payroll).bonus_deductions, "edit");
  assert.equal(effectivePerms(payroll).teacher_schedule, "view");
  assert.equal(effectivePerms(viewer).circulars, "view");
  const p = effectivePerms(employee);
  assert.equal(p.teacher_schedule, "view");
  assert.equal(p.bonus_deductions, "view");
  assert.equal(p.tasks, "view");
  assert.equal(p.circulars, "view");
  allowed(employee, "tasks", true); // تحديث حالة مهمته، الخادم يقيّد الحقول
  assert.throws(() => allowed(employee, "bonus_deductions", true));
  assert.throws(() => allowed(admin, "circular_reads", true), /تأكيد القراءة/);
  assert.throws(() => allowed(manager, "circulars", true), /للعرض فقط/);
});

import { validateRequestPayload, validateRowValues } from "../functions/hr-api/_shared/validation.ts";

test("تحقق القيم: سالب وفوق الحد وتواريخ معكوسة تُرفض (اختبار شامل 2027-01-01)", () => {
  assert.throws(() => validateRowValues("employees", { basic_salary: -1 }), /غير سالب/);
  assert.throws(() => validateRowValues("overtime", { amount: -500 }), /غير سالب/);
  assert.throws(() => validateRowValues("evaluations", { score: 150 }), /بين 0 و100/);
  assert.throws(() => validateRowValues("nitaqat",
    { total_employees: 100, saudi_employees: 150 }), /أكبر من إجمالي/);
  assert.throws(() => validateRowValues("contracts",
    { start_date: "2027-01-01", end_date: "2026-01-01" }), /قبل بدايته/);
  assert.throws(() => validateRowValues("attendance",
    { check_in: "08:00", check_out: "07:00", late_minutes: -30 }), /غير سالب|بعد وقت الحضور/);
  assert.throws(() => validateRowValues("loans",
    { principal: 1000, installment: 5000 }), /أكبر من مبلغ السلفة/);
  assert.throws(() => validateRowValues("payroll", { period: "2027-13" }), /YYYY-MM/);
  validateRowValues("employees", { basic_salary: 8000, housing: "" });
  validateRowValues("evaluations", { score: 95 });
});

test("تحقق حمولة الطلب: إجازة معكوسة وسلفة سالبة تُرفض", () => {
  assert.throws(() => validateRequestPayload("إجازة",
    { start_date: "2027-03-10", end_date: "2027-03-01", days: -9 }), /قبل بدايتها/);
  assert.throws(() => validateRequestPayload("سلفة",
    { amount: -5000, installment: -100 }), /موجبًا/);
  validateRequestPayload("إجازة",
    { start_date: "2027-02-01", end_date: "2027-02-05", days: 5 });
  validateRequestPayload("سلفة", { amount: 5000, installment: 500 });
});

import { canBroadcastMail, mailUnreadFor } from "../functions/hr-api/_shared/permissions.ts";

test("البريد: البث للكل للإدارة/شؤون العاملين أو صلاحية صريحة فقط", () => {
  assert.equal(canBroadcastMail({ role: "admin" }, {}), true);
  assert.equal(canBroadcastMail({ role: "hr" }, {}), true);
  assert.equal(canBroadcastMail({ role: "manager" }, { mailbox: "edit" }), true);
  assert.equal(canBroadcastMail({ role: "manager" }, { mailbox: "view" }), false);
  assert.equal(canBroadcastMail({ role: "employee" }, { mailbox: "edit" }), false);
  assert.equal(canBroadcastMail({ role: "viewer" }, { mailbox: "edit" }), false);
});

test("البريد: غير المقروء حسب المستلم والقارئ والمرسل", () => {
  const emp = { id: "e1", department: "الرياضيات" };
  const user = { role: "employee", username: "e1", employee_id: "e1" };
  assert.equal(mailUnreadFor({ recipient_type: "employee", employee_id: "e1", status: "جديدة" }, user, emp), true);
  assert.equal(mailUnreadFor({ recipient_type: "employee", employee_id: "e1", status: "مقروءة" }, user, emp), false);
  assert.equal(mailUnreadFor({ recipient_type: "all", sender_employee_id: "e2", read_by: "" }, user, emp), true);
  assert.equal(mailUnreadFor({ recipient_type: "all", sender_employee_id: "e2", read_by: "e1" }, user, emp), false);
  assert.equal(mailUnreadFor({ recipient_type: "department", department: "الرياضيات", sender_employee_id: "e2" }, user, emp), true);
  assert.equal(mailUnreadFor({ recipient_type: "department", department: "العلوم", sender_employee_id: "e2" }, user, emp), false);
  assert.equal(mailUnreadFor({ recipient_type: "hr", sender_employee_id: "e1" }, user, emp), false);
  assert.equal(mailUnreadFor({ recipient_type: "hr", status: "جديدة" }, { role: "hr", username: "hr1" }, null), true);
  assert.equal(mailUnreadFor({ recipient_type: "hr", status: "جديدة" }, { role: "manager", username: "m1" }, null), false);
});

import { setRolePermsCache, permAllows } from "../functions/hr-api/_shared/permissions.ts";

test("الصلاحيات: دور معدّل من قاعدة البيانات يسري، والمخصص يتجاوز الدور", () => {
  setRolePermsCache([{ role: "manager", permissions: { employees: "view", leaves: "create", mail_broadcast: true } }]);
  const mgr = { role: "manager", username: "m1" };
  assert.equal(effectivePerms(mgr).employees, "view");
  assert.equal(permAllows(effectivePerms(mgr).leaves, "create"), true);
  assert.equal(permAllows(effectivePerms(mgr).leaves, "delete"), false);
  assert.throws(() => allowed(mgr, "employees", "delete"), /حذف/);
  const custom = { role: "manager", username: "m2",
    permissions: JSON.stringify({ employees: "edit", payroll: "view" }) };
  assert.equal(effectivePerms(custom).employees, "edit");
  assert.equal(effectivePerms(custom).leaves, undefined);
  setRolePermsCache([]);
  // البذرة الافتراضية لمدرسة سعودية: المشرف يرى فريقه عرضًا، والمعلم منصته فقط
  const sup = effectivePerms({ role: "supervisor", username: "s1" });
  assert.equal(sup.employees, "view");
  assert.equal(sup.evaluations, "edit");
  assert.equal(sup.payroll, undefined);
  const teacher = effectivePerms({ role: "employee", username: "t1" });
  assert.equal(teacher.payroll, "view");
  assert.equal(teacher.users, undefined);
});
