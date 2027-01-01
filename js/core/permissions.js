// صلاحيات الأدوار والأقسام — نفس قواعد النظام القائمة حرفيًا،
// مع حراس تُستدعى داخل الدوال الحساسة لا إخفاء أزرار فقط.
import { MODULES, ROLE_MODULES, PERM_MODULES, MY_MODULES } from "../domain/modules-registry.js?v=47";
import { state } from "./state.js?v=47";

export function parsePerms(v) {
  if (!v) return null;
  if (typeof v === "object") return v;
  try {
    const o = JSON.parse(v);
    return o && typeof o === "object" ? o : null;
  } catch (e) {
    return null;
  }
}

export function defaultPerms(role) {
  const o = {};
  (ROLE_MODULES[role] || []).forEach(m => {
    if (m !== "dashboard" && m !== "about") o[m] = (role === "viewer" || role === "employee" || m === "audit" || (m === "branches" && role !== "hr") || (["school_calendar","admin_decisions","circulars"].includes(m) && role !== "hr") || (role === "payroll" && ["teacher_schedule","tasks"].includes(m))) ? "view" : "edit";
  });
  return o;
}

export function userPerms(u = state.user) {
  if (!u) return {};
  if (u.role === "admin") {
    const o = {};
    PERM_MODULES.forEach(m => o[m] = "edit");
    return o;
  }
  // الموظف كالخادم تمامًا: صلاحيات ثابتة، وأي permissions مخصصة
  // (ومنها "{}" التي كان يولّدها الخادم) تُتجاهل حتى لا تُقفل بوابته.
  if (u.role === "employee") return defaultPerms("employee");
  return parsePerms(u.permissions) || defaultPerms(u.role);
}

export function canEdit(m) {
  if (!state.user) return false;
  if (state.user.role === "employee") return false;
  if (state.user.role === "admin") return true;
  if (m === "users" || m === "audit" || m === "settings") return false;
  if (m) return userPerms()[m] === "edit";
  return Object.values(userPerms()).includes("edit");
}

export function canModule(m) {
  if (!state.user) return false;
  if (m === "dashboard" || m === "about") return true;
  if (MY_MODULES.includes(m)) return true; // منصة الموظف: البيانات مقيدة بالموظف المرتبط
  if (m === "users") return state.user.role === "admin";
  if (m === "approval_settings") return ["admin", "hr"].includes(state.user.role);
  if (m === "settings_center") return ["admin", "hr", "payroll", "manager"].includes(state.user.role);
  if (state.user.role === "admin") return true;
  return Boolean(userPerms()[m]);
}

export function ownEmployeeId() {
  return state.user?.role === "employee" ? state.user.employee_id : "";
}

// كتابة البريد: الموظف لرسائله، ومن له تعديل البريد؛ العرض فقط لا يكتب.
export function canWriteMailbox() {
  return state.user?.role === "employee" || canEdit("mailbox");
}

export function assertAdmin(message = "هذه العملية لمدير النظام فقط") {
  if (state.user?.role !== "admin") throw new Error(message);
}

export function assertCanEdit(moduleKey, message) {
  if (!canEdit(moduleKey)) {
    throw new Error(message || ("صلاحيتك في قسم «" + (MODULES[moduleKey]?.title || moduleKey) + "» للعرض فقط"));
  }
}
