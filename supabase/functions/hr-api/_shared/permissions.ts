// Permission + scope rules ported 1:1 from the Apps Script backend.
// Pure logic (no I/O) so it is unit-testable locally with node.
import { COLLECTIONS } from "./schema.ts";

export type Row = Record<string, unknown>;
export interface HrUser {
  id: string; username: string; display_name?: string; role: string;
  employee_id?: string; branch_scope?: string; department_scope?: string;
  permissions?: string; status?: string; last_login_at?: string;
  must_change_password?: boolean | string;
  password_hash?: string; password_salt?: string;
  failed_attempts?: number; locked_until?: string;
}

export const ROLE_COLLECTIONS: Record<string, string[]> = {
  admin: Object.keys(COLLECTIONS),
  hr: ["employees","dependents","contracts","iqamas","work_permits","passports","gov_tasks","gosi","medical","attendance","leaves","overtime","eosb","discipline","evaluations","nitaqat","documents","alerts","whatsapp","audit","settings","mailbox","employee_requests","custody","employee_movements","branches","approval_chains","approval_steps","delegations","school_calendar","teacher_schedule","bonus_deductions","tasks","admin_decisions","circulars","circular_reads","leave_balance_adjustments"],
  payroll: ["employees","gosi","attendance","leaves","overtime","payroll","loans","eosb","alerts","whatsapp","mailbox","employee_requests","custody","employee_movements","approval_steps","school_calendar","teacher_schedule","bonus_deductions","tasks","admin_decisions","circulars"],
  manager: ["employees","attendance","leaves","overtime","discipline","evaluations","documents","alerts","whatsapp","mailbox","employee_requests","custody","employee_movements","approval_steps","school_calendar","teacher_schedule","tasks","admin_decisions","circulars"],
  viewer: ["employees","alerts","nitaqat","school_calendar","admin_decisions","circulars"],
  employee: ["employees","contracts","iqamas","medical","attendance","leaves","payroll","loans","discipline","evaluations","documents","alerts","mailbox","employee_requests","custody","employee_movements","settings","approval_steps","school_calendar","teacher_schedule","bonus_deductions","tasks","admin_decisions","circulars","circular_reads","leave_balance_adjustments"],
};

export const PUBLIC_SETTING_KEYS = new Set([
  "whatsapp_sender_number","hr_contacts","gosi_saudi_employee_rate",
  "gosi_saudi_employer_rate","gosi_non_saudi_employer_rate",
  "overtime_multiplier","alert_days","annual_leave_days",
]);

export function employeeDefaultPerms(): Record<string, string> {
  return { my_account:"view", mailbox:"view", employee_requests:"view", custody:"view",
    employee_movements:"view", contracts:"view", iqamas:"view", medical:"view",
    attendance:"view", leaves:"view", payroll:"view", loans:"view", discipline:"view", evaluations:"view", documents:"view", alerts:"view" };
}

export function parsePerms(v: unknown): Record<string, string> | null {
  if (!v) return null;
  try {
    const o = typeof v === "string" ? JSON.parse(v) : v;
    return o && typeof o === "object" ? o as Record<string, string> : null;
  } catch { return null; }
}

export function effectivePerms(user: HrUser): Record<string, string> {
  if (user.role === "employee") {
    return { employees:"view", contracts:"view", iqamas:"view", medical:"view",
      attendance:"view", leaves:"edit", payroll:"view", loans:"view", discipline:"view", evaluations:"view", documents:"view", alerts:"view",
      mailbox:"edit", employee_requests:"edit", custody:"view",
      employee_movements:"view", settings:"view", approval_steps:"view",
      school_calendar:"view", teacher_schedule:"view", bonus_deductions:"view",
      tasks:"view", admin_decisions:"view", circulars:"view",
      circular_reads:"view", leave_balance_adjustments:"view" };
  }
  const out: Record<string, string> = {};
  if (user.role === "admin") {
    Object.keys(COLLECTIONS).forEach((c) => { out[c] = "edit"; });
    return out;
  }
  const custom = parsePerms(user.permissions);
  if (custom) {
    Object.keys(custom).forEach((c) => {
      if (COLLECTIONS[c] && c !== "users" && (custom[c] === "view" || custom[c] === "edit")) out[c] = custom[c];
    });
    const needsPublicSettings = out.whatsapp || out.payroll ||
      custom.reports === "view" || custom.reports === "edit" ||
      custom.my_account === "view" || custom.my_account === "edit";
    if (needsPublicSettings) out.settings = "view";
    if (user.role === "hr") { out.approval_chains = "edit"; out.delegations = "edit"; }
    // التقويم والقرارات والتعاميم عرض للكل؛ التعديل admin/hr فقط.
    if (user.role !== "hr") {
      for (const c of ["school_calendar", "admin_decisions", "circulars"]) {
        if (out[c] === "edit") out[c] = "view";
      }
    }
    if (user.role !== "viewer") out.approval_steps = out.approval_steps || "view";
    return out;
  }
  (ROLE_COLLECTIONS[user.role] || []).forEach((c) => {
    if (c !== "users") out[c] = (user.role === "viewer" || c === "audit") ? "view" : "edit";
  });
  // الفروع: الموارد البشرية تعدّل، وباقي الأدوار الإدارية تطلع فقط (اختيار الفرع في النماذج).
  if (["manager", "payroll", "viewer"].includes(user.role)) out.branches = "view";
  if (["hr","payroll","manager","viewer"].includes(user.role)) out.settings = "view";
  // التقويم والقرارات والتعاميم: عرض لغير الموارد البشرية.
  if (user.role !== "hr") {
    for (const c of ["school_calendar", "admin_decisions", "circulars"]) {
      if (out[c]) out[c] = "view";
    }
  }
  // الجدول الدراسي يعدّله المدير، والرواتب تطلع عليه؛ المكافآت للرواتب.
  if (user.role === "payroll" && out.teacher_schedule) out.teacher_schedule = "view";
  if (user.role === "payroll" && out.tasks) out.tasks = "view";
  return out;
}

export function allowed(user: HrUser, collection: string, write: boolean): void {
  if (!COLLECTIONS[collection]) throw new Error("قسم غير معروف");
  if (collection === "users" && user.role !== "admin") {
    throw new Error("قسم مديري النظام والصلاحيات للمدير فقط");
  }
  if ((collection === "approval_chains" || collection === "delegations") &&
      !["admin", "hr"].includes(user.role)) {
    throw new Error("إعدادات الاعتمادات والتفويضات لمدير النظام أو الموارد البشرية فقط");
  }
  if (write && collection === "approval_steps") {
    throw new Error("خطوات الاعتماد تُدار من إجراءات الاعتماد فقط");
  }
  if (write && collection === "circular_reads") {
    throw new Error("قراءات التعاميم تُسجل من تأكيد القراءة فقط");
  }
  const perm = effectivePerms(user)[collection];
  if (!perm) throw new Error("ليس لديك صلاحية لهذا القسم");
  if (write && perm !== "edit" &&
      !(user.role === "employee" && ["custody", "tasks"].includes(collection))) {
    throw new Error("صلاحيتك لهذا القسم للعرض فقط");
  }
  if (write && collection === "audit") throw new Error("سجل التدقيق لا يُعدل");
  if (write && collection === "settings" && user.role !== "admin") {
    throw new Error("إعدادات الشركة للمدير فقط");
  }
}

export function requireAdmin(user: HrUser): void {
  if (user.role !== "admin") throw new Error("قسم مديري النظام والصلاحيات للمدير فقط");
}
export function requireHrAdmin(user: HrUser): void {
  if (!["admin","hr"].includes(user.role)) {
    throw new Error("هذه العملية لمدير النظام أو الموارد البشرية فقط");
  }
}

export function isScopeLimited(user: HrUser): boolean {
  return !!user && user.role !== "admin" && user.role !== "employee" &&
    ((!!user.branch_scope && user.branch_scope !== "الكل") ||
     (!!user.department_scope && user.department_scope !== "الكل"));
}

export function employeeInScope(user: HrUser, emp: Row | null | undefined): boolean {
  return !!emp &&
    (!user.branch_scope || user.branch_scope === "الكل" || emp.branch === user.branch_scope) &&
    (!user.department_scope || user.department_scope === "الكل" || emp.department === user.department_scope);
}

// Scope descriptor handed to the SQL query RPC.
export function scopeFor(user: HrUser, ownDepartment = "",
  ownBranchId = ""): Record<string, unknown> {
  if (user.role === "employee") {
    return { mode: "employee", employee_id: String(user.employee_id || ""),
      department: ownDepartment, branch_id: ownBranchId };
  }
  if (isScopeLimited(user)) {
    return { mode: "branch_department",
      branch: user.branch_scope || "الكل", department: user.department_scope || "الكل" };
  }
  return { mode: "all" };
}

export function isSensitiveSettingKey(k: unknown): boolean {
  return /(token|secret|password|pepper)/i.test(String(k || ""));
}
export function filterSettingsRows(user: HrUser, rows: Row[]): Row[] {
  return rows.filter((r) => !isSensitiveSettingKey(r.key) &&
    (user.role === "admin" || PUBLIC_SETTING_KEYS.has(String(r.key))));
}

export function mailboxVisibleToEmployee(m: Row, own: string, emp: Row | null): boolean {
  if (!m || !own) return false;
  return String(m.sender_employee_id || "") === String(own) ||
    String(m.employee_id || "") === String(own) ||
    m.recipient_type === "all" ||
    (m.recipient_type === "department" && !!emp && m.department === emp.department);
}

export function mustChangePassword(user: HrUser | null): boolean {
  if (!user) return false;
  const v = user.must_change_password;
  return v === true || ["نعم","true","1","yes"].includes(String(v ?? "").trim().toLowerCase());
}

export function publicUser(u: HrUser): Row {
  return {
    id: u.id, username: u.username, display_name: u.display_name || u.username,
    role: u.role, employee_id: u.employee_id || "",
    branch_scope: u.branch_scope || "الكل", department_scope: u.department_scope || "الكل",
    permissions: u.role === "employee" ? JSON.stringify(employeeDefaultPerms()) : (u.permissions || ""),
    status: u.status, last_login_at: u.last_login_at || "",
    must_change_password: mustChangePassword(u),
  };
}

export function sanitizePerms(v: unknown): string {
  const p = parsePerms(typeof v === "string" ? v : JSON.stringify(v || {})) || {};
  const out: Record<string, string> = {};
  Object.keys(p).forEach((c) => {
    if (((COLLECTIONS[c] && c !== "users") || c === "reports" || c === "my_account") &&
        (p[c] === "view" || p[c] === "edit")) out[c] = p[c];
  });
  return JSON.stringify(out);
}

export function normId(v: unknown): string {
  let s = String(v ?? "").replace(/[^0-9A-Za-z]/g, "");
  if (s.startsWith("966") && s.length === 12) s = "0" + s.slice(3);
  return s.toLowerCase();
}
export function empKeys(e: Row): string[] {
  const k: string[] = [];
  if (normId(e.national_id)) k.push("id:" + normId(e.national_id));
  if (normId(e.mobile)) k.push("mob:" + normId(e.mobile));
  if (normId(e.employee_no)) k.push("no:" + normId(e.employee_no));
  return k;
}
