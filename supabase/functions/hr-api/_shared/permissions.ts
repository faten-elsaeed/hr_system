// Permission + scope rules for the Supabase backend.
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
  manager: ["employees","attendance","leaves","overtime","discipline","evaluations","documents","alerts","whatsapp","mailbox","employee_requests","custody","employee_movements","approval_steps","school_calendar","teacher_schedule","tasks","admin_decisions","circulars","branches"],
  supervisor: ["employees","attendance","leaves","evaluations","documents","alerts","mailbox","employee_requests","custody","employee_movements","approval_steps","school_calendar","teacher_schedule","tasks","admin_decisions","circulars","branches"],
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


// ---- نظام الصلاحيات الكامل ----
// الأدوار معرفة هنا مرة واحدة، وصلاحيات كل دور قابلة للتعديل من الواجهة
// وتُحفظ في جدول role_permissions؛ بلا صف محفوظ تسري البذرة الحالية كما هي.
// قيمة صلاحية القسم: "view" عرض، "create" عرض+إضافة، "update" عرض+تعديل،
// "edit" كامل (عرض/إضافة/تعديل/حذف) توافقًا مع القديم، أو كائن CRUD صريح.
export const ROLES: Record<string, { label: string; description: string }> = {
  admin: { label: "مدير نظام", description: "كل الصلاحيات وإدارة المستخدمين والصلاحيات" },
  hr: { label: "شؤون عاملين", description: "إدارة العاملين والوثائق والحضور والإجازات والاعتمادات" },
  payroll: { label: "رواتب", description: "مسير الرواتب والسلف ونهاية الخدمة والتأمينات" },
  manager: { label: "مدير مدرسة/قسم", description: "إشراف أوسع على المدرسة أو القسم واعتماد الطلبات، دون رواتب تفصيلية" },
  supervisor: { label: "مشرف", description: "يرى فريقه وجداولهم واعتماداتهم وتقييماتهم" },
  viewer: { label: "مشاهد", description: "اطلاع فقط دون أي تعديل" },
  employee: { label: "موظف/معلم", description: "منصته الذاتية وجدوله وطلباته وبياناته هو فقط" },
};
export const SPECIAL_PERMS: Record<string, string> = {
  mail_broadcast: "إرسال بريد لجميع الموظفين",
  approve_requests: "اعتماد الطلبات",
  generate_payroll: "توليد مسير الرواتب",
};
export type PermAction = "view" | "create" | "update" | "delete";
export function permAllows(value: unknown, action: PermAction): boolean {
  if (!value) return false;
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    return o[action] === true || (action === "view" && (o.create || o.update || o.delete) === true);
  }
  const v = String(value);
  if (v === "edit") return true;
  if (v === "view") return action === "view";
  if (v === "create") return action === "view" || action === "create";
  if (v === "update") return action === "view" || action === "update";
  if (v === "delete") return action === "view" || action === "delete";
  return false;
}
export function hasSpecial(user: HrUser, key: string): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  const perms = effectivePerms(user);
  if (perms[key] === true || perms[key] === "edit") return true;
  // إن وُجدت مصفوفة محفوظة (دور معدل أو مخصص) فغياب الخاصة يعني منعها.
  const custom = parsePerms(user.permissions);
  if ((custom && Object.keys(custom).length) || rolePermsFromDb(user.role)) {
    if (key === "mail_broadcast") return canBroadcastMail(user, perms);
    if (key === "generate_payroll") return permAllows(perms.payroll, "create") && perms.generate_payroll !== false && !!perms.generate_payroll;
    return false;
  }
  // بذرة: الاعتماد لمن في سلسلة الاعتماد فعليًا (يُتحقق من الخطوة نفسها)،
  // وتوليد المسير لمن يعدّل الرواتب، والبث للإدارة/شؤون العاملين.
  if (key === "approve_requests") return user.role !== "viewer";
  if (key === "generate_payroll") return permAllows(perms.payroll, "create");
  if (key === "mail_broadcast") return canBroadcastMail(user, perms as Record<string,string>);
  return false;
}
// صلاحيات أدوار محفوظة في قاعدة البيانات، تُحمّل في بداية كل طلب.
let rolePermsCache: Record<string, Record<string, unknown>> = {};
export function setRolePermsCache(rows: Row[]): void {
  rolePermsCache = {};
  for (const r of rows || []) {
    const parsed = parsePerms(r.permissions as string);
    if (r.role && parsed) rolePermsCache[String(r.role)] = parsed as Record<string, unknown>;
  }
}
export function rolePermsFromDb(role: string): Record<string, unknown> | null {
  return rolePermsCache[role] || null;
}

export function defaultRolePerms(role: string): Record<string, unknown> {
  const user = { role } as HrUser;
  return seedPerms(user);
}
function seedPerms(user: HrUser): Record<string, unknown> {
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
  (ROLE_COLLECTIONS[user.role] || []).forEach((c) => {
    if (c !== "users") out[c] = (user.role === "viewer" || c === "audit") ? "view" : "edit";
  });
  // الفروع: الموارد البشرية تعدّل، وباقي الأدوار الإدارية تطلع فقط (اختيار الفرع في النماذج).
  if (["manager", "supervisor", "payroll", "viewer"].includes(user.role)) out.branches = "view";
  if (["hr","payroll","manager","supervisor","viewer"].includes(user.role)) out.settings = "view";
  // التقويم والقرارات والتعاميم: عرض لغير الموارد البشرية.
  if (user.role !== "hr") {
    for (const c of ["school_calendar", "admin_decisions", "circulars"]) {
      if (out[c]) out[c] = "view";
    }
  }
  // الجدول الدراسي يعدّله المدير، والرواتب تطلع عليه؛ المكافآت للرواتب.
  if (user.role === "payroll" && out.teacher_schedule) out.teacher_schedule = "view";
  if (user.role === "payroll" && out.tasks) out.tasks = "view";
  if (user.role === "supervisor") {
    for (const c of ["employees","attendance","leaves","documents","alerts","custody","employee_movements"]) {
      if (out[c]) out[c] = "view";
    }
  }
  return out;
}


export function effectivePerms(user: HrUser): Record<string, unknown> {
  if (user.role === "admin") {
    const out: Record<string, unknown> = {};
    Object.keys(COLLECTIONS).forEach((c) => { out[c] = "edit"; });
    Object.keys(SPECIAL_PERMS).forEach((k) => { out[k] = true; });
    return out;
  }
  const custom = parsePerms(user.permissions);
  const base: Record<string, unknown> = custom && Object.keys(custom).length
    ? { ...custom }
    : { ...(rolePermsFromDb(user.role) || seedPerms(user)) };
  const out: Record<string, unknown> = {};
  Object.keys(base).forEach((c) => {
    if (SPECIAL_PERMS[c]) { if (base[c] === true || base[c] === "edit") out[c] = true; return; }
    if (COLLECTIONS[c] && c !== "users" && base[c]) out[c] = base[c];
  });
  // ضمانات لا تُقفل المنصة: إعدادات عامة عند الحاجة، وخطوات الاعتماد عرضًا.
  if (out.whatsapp || out.payroll) out.settings = out.settings || "view";
  if (user.role === "employee") out.settings = out.settings || "view";
  if (user.role !== "viewer") out.approval_steps = out.approval_steps || "view";
  if (user.role === "hr" && !custom) { out.approval_chains = "edit"; out.delegations = "edit"; }
  return out;
}

export function allowed(user: HrUser, collection: string, write: boolean | PermAction): void {
  const action: PermAction = write === true ? "update" : write === false ? "view" : write;
  if (!COLLECTIONS[collection]) throw new Error("قسم غير معروف");
  if (collection === "users" && user.role !== "admin") {
    throw new Error("قسم مديري النظام والصلاحيات للمدير فقط");
  }
  if ((collection === "approval_chains" || collection === "delegations") &&
      !["admin", "hr"].includes(user.role)) {
    throw new Error("إعدادات الاعتمادات والتفويضات لمدير النظام أو الموارد البشرية فقط");
  }
  if (action !== "view" && collection === "approval_steps") {
    throw new Error("خطوات الاعتماد تُدار من إجراءات الاعتماد فقط");
  }
  if (action !== "view" && collection === "circular_reads") {
    throw new Error("قراءات التعاميم تُسجل من تأكيد القراءة فقط");
  }
  const perm = effectivePerms(user)[collection];
  if (!perm) throw new Error("ليس لديك صلاحية لهذا القسم");
  if (!permAllows(perm, action) &&
      !(user.role === "employee" && action === "update" && ["custody", "tasks"].includes(collection))) {
    throw new Error(action === "view" ? "ليس لديك صلاحية لهذا القسم"
      : action === "create" ? "ليس لديك صلاحية إضافة في هذا القسم"
      : action === "delete" ? "ليس لديك صلاحية حذف في هذا القسم"
      : "صلاحيتك لهذا القسم للعرض فقط");
  }
  if (action !== "view" && collection === "audit") throw new Error("سجل التدقيق لا يُعدل");
  if (action !== "view" && collection === "settings" && user.role !== "admin") {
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
  return /(token|secret|password|pepper)/i.test(String(k || "")) ||
    /^fingerprint_/i.test(String(k || "")); // retired device settings
}
export function filterSettingsRows(user: HrUser, rows: Row[]): Row[] {
  return rows.filter((r) => !isSensitiveSettingKey(r.key) &&
    (user.role === "admin" || PUBLIC_SETTING_KEYS.has(String(r.key))));
}

// الإرسال للكل: admin/hr أو من له صلاحية تعديل البريد صراحة؛
// الموظف العادي لا يبثّ أبدًا ولو كانت كتابة البريد متاحة له لرسائله.
export function canBroadcastMail(user: HrUser, perms: Record<string, unknown>): boolean {
  if (!user || user.role === "employee" || user.role === "viewer") return false;
  return user.role === "admin" || user.role === "hr" || perms.mail_broadcast === true || perms.mailbox === "edit";
}

// رسالة غير مقروءة لهذا المستخدم: ليست منه، وموجهة إليه (أو لشؤون
// العاملين إن كان منها، أو للكل/قسمه)، ولم يقرأها بعد.
export function mailUnreadFor(m: Row, user: HrUser, emp: Row | null): boolean {
  if (!m || !user) return false;
  const own = String(user.employee_id || "");
  if (own && String(m.sender_employee_id || "") === own) return false;
  const readers = String(m.read_by || "").split(",").map((x) => x.trim()).filter(Boolean);
  if ((own && readers.includes(own)) || readers.includes(String(user.username || ""))) return false;
  if (m.recipient_type === "employee") {
    return !!own && String(m.employee_id || "") === own && m.status !== "مقروءة";
  }
  if (m.recipient_type === "hr") {
    return ["admin", "hr"].includes(user.role) && m.status !== "مقروءة";
  }
  if (m.recipient_type === "all") return user.role === "employee" || !!own;
  if (m.recipient_type === "department") {
    return !!emp && m.department === emp.department;
  }
  return false;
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
