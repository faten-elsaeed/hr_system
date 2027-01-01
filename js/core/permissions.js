// صلاحيات الأدوار والأقسام — نفس قواعد النظام القائمة حرفيًا،
// مع حراس تُستدعى داخل الدوال الحساسة لا إخفاء أزرار فقط.
import { MODULES, ROLE_MODULES, PERM_MODULES, MY_MODULES } from "../domain/modules-registry.js?v=54";
import { state } from "./state.js?v=54";


// الأدوار معرفة هنا مرة واحدة (نفس تعريف الخادم) مع وصف لكل دور.
export const ROLES = {
  admin: { label: "مدير نظام", description: "كل الصلاحيات وإدارة المستخدمين والصلاحيات" },
  hr: { label: "موارد بشرية", description: "إدارة العاملين والوثائق والحضور والإجازات والاعتمادات" },
  payroll: { label: "رواتب", description: "مسير الرواتب والسلف ونهاية الخدمة والتأمينات" },
  manager: { label: "مدير مدرسة/قسم", description: "إشراف أوسع على المدرسة أو القسم واعتماد الطلبات، دون رواتب تفصيلية" },
  supervisor: { label: "مشرف", description: "يرى فريقه وجداولهم واعتماداتهم وتقييماتهم" },
  viewer: { label: "مشاهد", description: "اطلاع فقط دون أي تعديل" },
  employee: { label: "موظف/معلم", description: "منصته الذاتية وجدوله وطلباته وبياناته هو فقط" }
};
export const SPECIAL_PERMS = {
  mail_broadcast: "إرسال بريد لجميع الموظفين",
  approve_requests: "اعتماد الطلبات",
  generate_payroll: "توليد مسير الرواتب"
};
// قيمة القسم: view/create/update/delete/edit(كامل) أو كائن CRUD.
export function permAllows(value, action) {
  if (!value) return false;
  if (typeof value === "object") return value[action] === true || (action === "view" && (value.create || value.update || value.delete) === true);
  if (value === "edit") return true;
  if (value === "view") return action === "view";
  return action === "view" || action === value;
}
export function canSpecial(key) {
  const u = state.user;
  if (!u) return false;
  if (u.role === "admin") return true;
  const perms = userPerms();
  if (perms[key] === true || perms[key] === "edit") return true;
  const custom = parsePerms(u.permissions);
  if ((custom && Object.keys(custom).length) || state.rolePerms?.[u.role]) {
    if (key === "mail_broadcast") return u.role === "hr" || perms.mailbox === "edit";
    return false;
  }
  if (key === "approve_requests") return u.role !== "viewer";
  if (key === "generate_payroll") return permAllows(perms.payroll, "create");
  if (key === "mail_broadcast") return ["hr"].includes(u.role) || perms.mailbox === "edit";
  return false;
}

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
  if (state.rolePerms?.[role]) return { ...state.rolePerms[role] };
  const o = {};
  (ROLE_MODULES[role] || []).forEach(m => {
    if (m !== "dashboard" && m !== "about") o[m] = (role === "viewer" || role === "employee" || m === "audit" || (m === "branches" && role !== "hr") || (["school_calendar","admin_decisions","circulars"].includes(m) && role !== "hr") || (role === "payroll" && ["teacher_schedule","tasks"].includes(m)) || (role === "supervisor" && ["employees","attendance","leaves","documents","alerts","custody","employee_movements"].includes(m))) ? "view" : "edit";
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
  const custom = parsePerms(u.permissions);
  if (custom && Object.keys(custom).length) return custom;
  if (u === state.user && state.effectivePermissions) return state.effectivePermissions;
  return defaultPerms(u.role);
}

export function canAction(m, action) {
  if (!state.user) return false;
  if (state.user.role === "admin") return true;
  if (m === "users") return false;
  if ((m === "audit" || m === "settings") && action !== "view") return false;
  if (m) return permAllows(userPerms()[m], action);
  return Object.values(userPerms()).some(v => permAllows(v, action));
}
export function canEdit(m) { return canAction(m, "update"); }
export function canCreate(m) { return canAction(m, "create"); }
export function canDelete(m) { return canAction(m, "delete"); }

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
