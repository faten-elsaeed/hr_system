// المرحلة الرابعة: منطق نواقص المدارس — رصيد الإجازة المحسوب، تأخر
// المهام، ظهور التعاميم، ودخول المكافآت/الخصومات المسير مرة واحدة.
// الدوال النقية قابلة للاختبار محليًا؛ الإجراءات تقرأ/تكتب عبر db.ts.
import { insert, select, selectOne, update } from "./db.ts";
import { audit } from "./auth.ts";
import { clean, newId, today } from "./util.ts";
import type { HrUser, Row } from "./permissions.ts";

export const DEFAULT_ANNUAL_LEAVE_DAYS = 21;

// رصيد سنة: الاستحقاق من السياسة + تعديلات موثقة - إجازة سنوية معتمدة
// تبدأ في السنة. الإجازات المعلقة تُعرض منفصلة ولا تخصم من الرصيد.
export function computeLeaveBalance(input: {
  entitlement: number; year: number;
  leaves: Row[]; adjustments: Row[];
}): Row {
  const inYear = (d: unknown) => String(d || "").slice(0, 4) === String(input.year);
  const annual = (input.leaves || []).filter((l) =>
    l.leave_type === "سنوية" && inYear(l.start_date) && !l.deleted_at);
  const used = annual.filter((l) => l.status === "معتمد")
    .reduce((s, l) => s + Number(l.days || 0), 0);
  const pending = annual.filter((l) => l.status === "قيد الإجراء")
    .reduce((s, l) => s + Number(l.days || 0), 0);
  const adjustments = (input.adjustments || [])
    .filter((a) => Number(a.year) === input.year && !a.deleted_at &&
      a.status !== "موقوف")
    .reduce((s, a) => s + Number(a.days || 0), 0);
  const entitlement = Number(input.entitlement) || 0;
  return {
    year: input.year, entitlement, adjustments, used, pending,
    balance: entitlement + adjustments - used,
  };
}

// «متأخرة» حالة محسوبة: موعد الاستحقاق فات والمهمة لم تكتمل.
export function taskDisplayStatus(task: Row, todayStr: string): string {
  const status = String(task.status || "جديدة");
  if (status === "مكتملة") return status;
  const due = String(task.due_date || "").slice(0, 10);
  return due && due < todayStr ? "متأخرة" : status;
}

// تعميم يظهر للموظف حسب جمهوره: الكل، أو فرعه، أو قسمه.
export function circularVisibleTo(circular: Row,
  emp: { branch_id?: unknown; department?: unknown } | null): boolean {
  const audience = String(circular.audience || "الكل");
  if (audience === "الكل" || audience === "") return true;
  if (!emp) return false;
  if (audience === "فرع") {
    return !!circular.branch_id &&
      String(circular.branch_id) === String(emp.branch_id || "");
  }
  if (audience === "قسم") {
    return !!circular.department &&
      String(circular.department) === String(emp.department || "");
  }
  return false;
}

// ما يدخل مسير شهر لموظف: معتمد لشهر الاستحقاق ولم يدخل مسيرًا بعد.
export function bonusForPayroll(rows: Row[], employeeId: string,
  period: string): { bonus: number; deduction: number; ids: string[] } {
  const mine = (rows || []).filter((r) =>
    String(r.employee_id) === String(employeeId) &&
    String(r.period || "") === String(period) &&
    r.status === "معتمد" && !r.payroll_id && !r.deleted_at);
  return {
    bonus: mine.filter((r) => r.kind === "مكافأة")
      .reduce((s, r) => s + Number(r.amount || 0), 0),
    deduction: mine.filter((r) => r.kind === "خصم")
      .reduce((s, r) => s + Number(r.amount || 0), 0),
    ids: mine.map((r) => String(r.id)),
  };
}

// ---------- إجراءات ----------
async function annualLeaveDays(): Promise<number> {
  const s = await selectOne("settings",
    "select=value&key=eq.annual_leave_days&deleted_at=is.null");
  const n = Number(s?.value);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_ANNUAL_LEAVE_DAYS;
}

// رصيد إجازة موظف لسنة: الموظف لنفسه فقط، والإدارة/الرواتب لأي موظف.
export async function leaveBalance(user: HrUser, body: Row): Promise<Row> {
  const own = String(user.employee_id || "");
  const target = String(body.employee_id || own);
  if (!target) throw new Error("الحساب غير مرتبط بموظف");
  if (target !== own && !["admin", "hr", "payroll"].includes(user.role)) {
    throw new Error("رصيد الإجازة يظهر لصاحبه أو للإدارة فقط");
  }
  const year = Number(body.year) || Number(today().slice(0, 4));
  const enc = encodeURIComponent(target);
  const [leaves, adjustments, entitlement] = await Promise.all([
    select("leave_requests",
      `select=leave_type,start_date,days,status,deleted_at&employee_id=eq.${enc}&deleted_at=is.null`),
    select("leave_balance_adjustments",
      `select=year,days,status,deleted_at&employee_id=eq.${enc}&deleted_at=is.null`),
    annualLeaveDays(),
  ]);
  return { employee_id: target, ...computeLeaveBalance(
    { entitlement, year, leaves, adjustments }) };
}

// تأكيد قراءة تعميم: مرة واحدة لكل موظف (فهرس فريد في قاعدة البيانات).
export async function markCircularRead(user: HrUser, body: Row): Promise<Row> {
  const own = String(user.employee_id || "");
  if (!own) throw new Error("الحساب غير مرتبط بموظف");
  const circularId = String(body.circular_id || "");
  if (!circularId) throw new Error("التعميم غير محدد");
  const circular = await selectOne("circulars",
    `select=*&id=eq.${encodeURIComponent(circularId)}&deleted_at=is.null`);
  if (!circular) throw new Error("التعميم غير موجود");
  const emp = await selectOne("employees",
    `select=branch_id,department&id=eq.${encodeURIComponent(own)}&deleted_at=is.null`);
  if (!circularVisibleTo(circular, emp)) {
    throw new Error("هذا التعميم غير موجه إليك");
  }
  const existing = await selectOne("circular_reads",
    `select=*&circular_id=eq.${encodeURIComponent(circularId)}` +
    `&employee_id=eq.${encodeURIComponent(own)}&deleted_at=is.null`);
  if (existing) return clean(existing);
  const nowIso = new Date().toISOString();
  const saved = await insert("circular_reads", {
    id: newId("crd"), circular_id: circularId, employee_id: own,
    read_at: nowIso, created_at: nowIso, updated_at: nowIso,
  });
  await audit(user, "تأكيد قراءة تعميم", "circulars", circularId, "");
  return clean(saved);
}

// ربط مكافآت/خصومات دخلت مسيرًا فعليًا حتى لا تدخل ثانية.
export async function markBonusInPayroll(user: HrUser, body: Row): Promise<Row> {
  if (!["admin", "hr", "payroll"].includes(user.role)) {
    throw new Error("ربط المكافآت بالمسير للإدارة أو الرواتب فقط");
  }
  const payrollId = String(body.payroll_id || "");
  const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
  if (!payrollId || !ids.length) throw new Error("المسير والمكافآت مطلوبة");
  const payroll = await selectOne("payroll_items",
    `select=id,employee_id,period&deleted_at=is.null&id=eq.${encodeURIComponent(payrollId)}`);
  if (!payroll) throw new Error("سجل المسير غير موجود");
  let marked = 0;
  for (const id of ids) {
    const row = await selectOne("bonus_deductions",
      `select=*&id=eq.${encodeURIComponent(id)}&deleted_at=is.null`);
    if (!row || row.payroll_id || row.status !== "معتمد") continue;
    if (String(row.employee_id) !== String(payroll.employee_id) ||
        String(row.period || "") !== String(payroll.period || "")) continue;
    await update("bonus_deductions", id, {
      payroll_id: payrollId, status: "دخل المسير",
      updated_at: new Date().toISOString(),
    });
    marked++;
  }
  await audit(user, "دخول مكافآت/خصومات المسير", "bonus_deductions",
    payrollId, `تم ربط ${marked}`);
  return { marked };
}
