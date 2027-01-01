import test from "node:test";
import assert from "node:assert/strict";
import { planBonusForPayroll } from "../js/features/payroll.js?v=48";
import { computeLeaveBalanceLocal, taskDisplayStatus } from "../js/features/school.js?v=48";
import { MODULES, MY_MODULES, ROLE_MODULES } from "../js/domain/modules-registry.js?v=48";

test("مسير: مكافآت/خصومات معتمدة لشهر الاستحقاق تدخل مرة واحدة", () => {
  const rows = [
    { id: "1", employee_id: "e1", kind: "مكافأة", amount: 500, period: "2027-01", status: "معتمد", payroll_id: "" },
    { id: "2", employee_id: "e1", kind: "خصم", amount: 200, period: "2027-01", status: "معتمد", payroll_id: "" },
    { id: "3", employee_id: "e1", kind: "مكافأة", amount: 900, period: "2027-01", status: "دخل المسير", payroll_id: "pay_2027-01_e1" },
    { id: "4", employee_id: "e1", kind: "مكافأة", amount: 300, period: "2027-02", status: "معتمد", payroll_id: "" },
  ];
  assert.deepEqual(planBonusForPayroll(rows, "e1", "2027-01"),
    { bonus: 500, deduction: 200, ids: ["1", "2"] });
});

test("رصيد إجازة محلي: نفس حساب الخادم", () => {
  const bal = computeLeaveBalanceLocal({
    entitlement: 21, year: 2027,
    leaves: [
      { leave_type: "سنوية", start_date: "2027-03-01", days: 5, status: "معتمد" },
      { leave_type: "سنوية", start_date: "2027-06-01", days: 3, status: "قيد الإجراء" },
    ],
    adjustments: [{ year: 2027, days: 2, status: "نشط" }],
  });
  assert.deepEqual(bal, { year: 2027, entitlement: 21, adjustments: 2,
    used: 5, pending: 3, balance: 18 });
});

test("مهامي: متأخرة محسوبة", () => {
  assert.equal(taskDisplayStatus({ status: "جديدة", due_date: "2027-01-01" }, "2027-01-02"), "متأخرة");
  assert.equal(taskDisplayStatus({ status: "مكتملة", due_date: "2027-01-01" }, "2027-01-02"), "مكتملة");
});

test("أقسام المرحلة الرابعة في مجموعاتها ومنصة الموظف", () => {
  assert.equal(MODULES.school_calendar.group, "الحضور والوقت");
  assert.equal(MODULES.teacher_schedule.group, "الحضور والوقت");
  assert.equal(MODULES.bonus_deductions.group, "الرواتب");
  assert.equal(MODULES.admin_decisions.group, "الأداء والانضباط");
  assert.equal(MODULES.circulars.group, "الأداء والانضباط");
  assert.equal(MODULES.settings_center.group, "الإعدادات");
  for (const k of ["my_schedule", "my_tasks", "my_leave_balance", "my_circulars"]) {
    assert.ok(MY_MODULES.includes(k), k);
    assert.ok(ROLE_MODULES.employee.includes(k), k);
  }
  assert.ok(ROLE_MODULES.hr.includes("settings_center"));
  assert.ok(!ROLE_MODULES.employee.includes("bonus_deductions"));
});
