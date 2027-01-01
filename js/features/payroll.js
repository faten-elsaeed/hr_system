// توليد مسير الرواتب الشهري — قابل للاستئناف: من له سجل في الفترة
// يُتخطى، والناقص يُكمل، وفشل فردي لا يوقف الباقي بل يُبلَّغ عنه.
// معرّف السجل ثابت (pay_<period>_<employee_id>) فإعادة المحاولة بعد
// انقطاع رد الخادم تُحدّث نفس السجل بدل إنشاء مكرر.
import { state } from "../core/state.js?v=51";
import { assertCanEdit } from "../core/permissions.js?v=51";
import { getSetting } from "../domain/settings.js?v=51";
import { ensureCollections, refreshCollections } from "../core/data-store.js?v=51";
import { saveRow } from "../core/repository.js?v=51";
import { api } from "../core/api-client.js?v=51";
import { apiMode } from "../core/config.js?v=51";
import { PERIOD_RE, sameId } from "../core/validation.js?v=51";
import { today } from "../ui/dom.js?v=51";
import { toast, withBusy } from "../ui/toast.js?v=51";
import { promptModal } from "../ui/modal.js?v=51";
import { render } from "../app/router.js?v=51";

export const payrollRowId = (period, employeeId) => "pay_" + period + "_" + employeeId;

// خطة نقية قابلة للاختبار: من يُولَّد له ومن يُتخطى لوجود سجله.
export function planPayrollGeneration(employees, existingRows, period) {
  const done = new Set(
    (existingRows || []).filter(r => String(r.period) === String(period)).map(r => String(r.employee_id))
  );
  const active = (employees || []).filter(e => e.employment_status === "نشط");
  return {
    todo: active.filter(e => !done.has(String(e.id))),
    skipped: active.filter(e => done.has(String(e.id)))
  };
}

// ما يدخل مسير شهر لموظف: مكافآت/خصومات معتمدة لشهر الاستحقاق ولم
// تدخل مسيرًا بعد (payroll_id فارغ) — مرة واحدة فقط.
export function planBonusForPayroll(rows, employeeId, period) {
  const mine = (rows || []).filter(r =>
    sameId(r.employee_id, employeeId) && String(r.period || "") === String(period) &&
    r.status === "معتمد" && !r.payroll_id);
  return {
    bonus: mine.filter(r => r.kind === "مكافأة").reduce((s, r) => s + Number(r.amount || 0), 0),
    deduction: mine.filter(r => r.kind === "خصم").reduce((s, r) => s + Number(r.amount || 0), 0),
    ids: mine.map(r => String(r.id))
  };
}

export async function generatePayroll() {
  assertCanEdit("payroll");
  const period = await promptModal("توليد مسير الرواتب", "شهر المسير بصيغة YYYY-MM", today().slice(0, 7));
  if (!period) return;
  if (!PERIOD_RE.test(period)) { toast("صيغة الشهر غير صحيحة، استخدم YYYY-MM"); return; }
  await withBusy("generate-payroll", async () => {
    await ensureCollections(["employees", "overtime", "loans", "settings", "bonus_deductions"], { background: true }); // قراءة قبل توليد/كتابة: محمية
    await refreshCollections(["payroll"], { background: true }); // أحدث مسير قبل الحكم على الموجود
    const { todo, skipped } = planPayrollGeneration(state.data.employees, state.data.payroll, period);
    let created = 0;
    const failed = [];
    for (const e of todo) {
      try {
        const ot = (state.data.overtime || [])
          .filter(x => sameId(x.employee_id, e.id) && String(x.date).startsWith(period) && x.status === "معتمد")
          .reduce((s, x) => s + Number(x.amount || 0), 0);
        const loan = (state.data.loans || []).find(x =>
          sameId(x.employee_id, e.id) && x.status === "نشط" && (!x.start_period || x.start_period <= period));
        const loanDeduction = loan ? Math.min(Number(loan.installment || 0), Math.max(Number(loan.balance || 0), 0)) : 0;
        const wage = Math.min(Number(e.basic_salary || 0) + Number(e.housing || 0), 45000);
        const gosi = e.is_saudi === "نعم" ? Math.round(wage * getSetting("gosi_saudi_employee_rate", 9.75) / 100) : 0;
        const bd = planBonusForPayroll(state.data.bonus_deductions, e.id, period);
        const gross = Number(e.basic_salary || 0) + Number(e.housing || 0) + Number(e.transport || 0)
          + Number(e.other_allowances || 0) + ot + bd.bonus;
        const deductions = gosi + loanDeduction + bd.deduction;
        await saveRow("payroll", {
          id: payrollRowId(period, e.id), period, employee_id: e.id,
          basic: e.basic_salary, housing: e.housing, transport: e.transport,
          other_allowances: e.other_allowances, overtime_amount: ot, bonus: bd.bonus,
          absence_deduction: 0, gosi_employee: gosi, loan_deduction: loanDeduction,
          other_deductions: bd.deduction, gross, net: gross - deductions,
          iban_last4: e.iban_last4, wps_status: "جاهز للرفع", status: "مسودة"
        }, false);
        // ربط الحركات بالمسير حتى لا تدخل ثانية؛ فشل الربط يُبلَّغ ولا
        // يلغي سجل المسير الذي تولد فعليًا.
        if (bd.ids.length) {
          if (apiMode()) {
            await api("markBonusInPayroll",
              { payroll_id: payrollRowId(period, e.id), ids: bd.ids });
          } else {
            for (const id of bd.ids) {
              const row = (state.data.bonus_deductions || []).find(r => sameId(r.id, id));
              if (row) await saveRow("bonus_deductions",
                { ...row, payroll_id: payrollRowId(period, e.id), status: "دخل المسير" }, false);
            }
          }
        }
        created++;
      } catch (err) {
        failed.push((e.name_ar || e.id) + ": " + (err.message || err));
      }
    }
    if (failed.length) {
      toast("مسير " + period + ": تم توليد " + created + "، تخطي " + skipped.length
        + " موجود، وفشل " + failed.length + " (" + failed[0] + ") — أعد التوليد لإكمال الناقص فقط");
    } else if (!todo.length) {
      toast("مسير " + period + " مكتمل أصلًا: " + skipped.length + " سجل موجود، لا ناقص");
    } else {
      toast("تم توليد مسير " + period + ": " + created + " جديد"
        + (skipped.length ? "، وتخطي " + skipped.length + " موجود" : ""));
    }
    render();
  });
}
