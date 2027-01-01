// التنبيهات المحسوبة من تواريخ الانتهاء + التنبيهات المحفوظة.
import { state, empName } from "../core/state.js?v=50";
import { daysUntil } from "../ui/dom.js?v=50";

// مجموعات حساب التنبيهات (اسم الموظف يأتي داخل الصف من الخادم).
export const ALERT_BUNDLE = ["alerts", "contracts", "iqamas", "work_permits", "passports", "medical", "documents", "gov_tasks", "custody"];

export function computedAlerts() {
  const out = [];
  const push = (emp, type, title, due, name) => {
    const d = daysUntil(due);
    // employee_name داخل الصف نفسه: state.data.employees قد تكون صفحة
    // واحدة فقط (pagination خادمي) فلا يصلح empName وحده لعمود العامل.
    if (d <= 90) out.push({ id: "calc_" + type + "_" + emp + "_" + due, employee_id: emp, employee_name: name || empName(emp), alert_type: type, title, due_date: due, severity: d < 0 ? "حرج" : d <= 30 ? "عالي" : "متوسط", assignee: "شؤون العاملين", status: "نشط", days: d });
  };
  (state.data.contracts || []).forEach(x => push(x.employee_id, "عقد", "انتهاء عقد " + (x.employee_name||empName(x.employee_id)), x.end_date, x.employee_name));
  (state.data.iqamas || []).forEach(x => push(x.employee_id, "إقامة", "انتهاء إقامة " + (x.employee_name||empName(x.employee_id)), x.expiry_date, x.employee_name));
  (state.data.work_permits || []).forEach(x => push(x.employee_id, "رخصة عمل", "انتهاء رخصة عمل " + (x.employee_name||empName(x.employee_id)), x.expiry_date, x.employee_name));
  (state.data.passports || []).forEach(x => push(x.employee_id, "جواز", "انتهاء جواز " + (x.employee_name||empName(x.employee_id)), x.expiry_date, x.employee_name));
  (state.data.medical || []).forEach(x => push(x.employee_id, "تأمين طبي", "انتهاء تأمين " + (x.employee_name||empName(x.employee_id)), x.end_date, x.employee_name));
  (state.data.documents || []).forEach(x => push(x.employee_id, "مستند", "انتهاء مستند " + (x.employee_name||empName(x.employee_id)), x.expiry_date, x.employee_name));
  (state.data.gov_tasks || []).filter(x => x.status !== "مكتمل").forEach(x => push(x.employee_id, "مهمة حكومية", x.task_type + " - " + (x.employee_name||empName(x.employee_id)), x.due_date, x.employee_name));
  (state.data.custody || []).filter(x => x.status === "مع الموظف").forEach(x => push(x.employee_id, "عهدة", "موعد إرجاع عهدة " + x.asset_name + " - " + (x.employee_name||empName(x.employee_id)), x.return_due, x.employee_name));
  return out.sort((a, b) => a.days - b.days);
}

export function allAlerts() {
  return [...(state.data.alerts || []).filter(a => a.status !== "مكتمل"), ...computedAlerts()];
}
