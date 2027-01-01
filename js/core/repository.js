// طبقة البيانات: حفظ/حذف السجلات مع حراس صلاحية داخل الدالة نفسها،
// تحقق مدخلات، تحديث الكاش محليًا دون إعادة جلب، وتدقيق/حفظ الوضع التجريبي.
// محوّل التجريبي يُحقن من main بعد تحميل demo-data كسولًا حتى لا يُحمَّل في الإنتاج.
import { MODULES, EMPLOYEE_RELATED_COLLECTIONS } from "../domain/modules-registry.js?v=49";
import { ALERT_BUNDLE } from "../domain/alerts.js?v=49";
import { state } from "./state.js?v=49";
import { api } from "./api-client.js?v=49";
import { apiMode } from "./config.js?v=49";
import { dataStore } from "./data-store.js?v=49";
import { assertAdmin, assertCanEdit } from "./permissions.js?v=49";
import { validateRow, assertNoDuplicateEmployee, sameId } from "./validation.js?v=49";
import { toast } from "../ui/toast.js?v=49";

let demoAdapter = null;
export function setDemoAdapter(adapter) { demoAdapter = adapter; }
export function saveDemo() { if (!apiMode() && demoAdapter) demoAdapter.saveDemo(); }
export function audit(action, entity, id, details) {
  if (apiMode() || !demoAdapter) return;
  demoAdapter.auditLocal(action, entity, id, details);
}

// حارس كتابة مركزي: إخفاء الزر وحده لا يكفي.
export function assertCanWrite(key, obj = {}) {
  if (key === "audit") throw new Error("سجل التدقيق لا يُعدل");
  if (key === "approval_chains" || key === "delegations") {
    if (!["admin", "hr"].includes(state.user?.role)) {
      throw new Error("إعدادات الاعتمادات والتفويضات لمدير النظام أو الموارد البشرية فقط");
    }
    return;
  }
  if (key === "settings" || key === "users") { assertAdmin(key === "settings" ? "إعدادات الشركة للمدير فقط" : "إدارة المستخدمين لمدير النظام فقط"); return; }
  const user = state.user;
  if (!user) throw new Error("انتهت الجلسة، سجل الدخول من جديد");
  if (user.role === "employee") {
    const own = user.employee_id;
    if (!own) throw new Error("الحساب غير مرتبط بموظف");
    if (key === "mailbox") return; // إرسال للشؤون وتعليم كمقروءة؛ الخادم يقيّد الحقول
    if (key === "custody" && sameId(obj.employee_id, own)) return; // إقرار الاستلام المقصود
    if ((key === "employee_requests" || key === "leaves") && sameId(obj.employee_id, own)) return;
    if (key === "tasks" && sameId(obj.employee_id, own)) return; // تحديث حالة مهمتي؛ الخادم يقيّد الحقول
    throw new Error("حساب الموظف للاطلاع فقط في هذا القسم");
  }
  assertCanEdit(key);
}

export async function saveRow(key, obj, notify = true) {
  assertCanWrite(key, obj);
  const original = (state.data[key] || []).find(r => sameId(r.id, obj.id)) || null;
  const warnings = validateRow(key, obj, MODULES[key]?.fields || [], original);
  if (key === "employees") assertNoDuplicateEmployee(obj, state.data.employees || []);
  const existed = Boolean(original);
  let saved = obj;
  if (apiMode()) {
    const res = await api("save", { collection: key, row: obj });
    if (res && typeof res === "object") saved = res;
  }
  dataStore.upsertLocal(key, saved, { isNew: !existed });
  if (apiMode()) {
    dataStore.invalidateAudit(); // الخادم أضاف سجل تدقيق
    if (key === "alerts" || ALERT_BUNDLE.includes(key)) dataStore.invalidateAlertCount();
  }
  if (!apiMode()) {
    audit(existed ? "تعديل" : "إضافة", MODULES[key]?.title || key, saved.id, JSON.stringify(saved).slice(0, 300));
    saveDemo();
  }
  if (notify) toast(warnings.length ? "تم الحفظ — تنبيه: " + warnings[0] : "تم الحفظ");
  return saved;
}

// الحذف بعد تأكيد الواجهة؛ يعيد true عند النجاح.
export async function deleteRow(key, id) {
  assertCanWrite(key, {});
  if (apiMode()) await api("delete", { collection: key, id });
  dataStore.removeLocal(key, id);
  if (apiMode()) {
    dataStore.invalidateAudit();
    // حذف موظف يمس كل مجموعاته المرتبطة وعدّاد التنبيهات (بما فيها whatsapp/audit).
    if (key === "employees") dataStore.invalidate(EMPLOYEE_RELATED_COLLECTIONS);
    else if (key === "alerts" || ALERT_BUNDLE.includes(key)) dataStore.invalidateAlertCount();
  }
  if (!apiMode()) {
    audit("حذف", MODULES[key]?.title || key, id, "");
    saveDemo();
  }
  toast("تم الحذف");
  return true;
}
