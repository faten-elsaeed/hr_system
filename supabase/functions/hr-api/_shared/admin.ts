// Admin users, duplicate employees, employee accounts, fingerprint tokens,
// attendance sync — contract parity with the Apps Script backend.
import { insert, select, selectOne, update, updateWhere } from "./db.ts";
import { audit, hashPassword, hashToken, requireUser, revokeUserSessions } from "./auth.ts";
import {
  employeeDefaultPerms, empKeys, mustChangePassword, normId, publicUser,
  requireAdmin, requireHrAdmin, sanitizePerms, type HrUser, type Row,
} from "./permissions.ts";
import { COLLECTIONS, TABLE_COLUMNS } from "./schema.ts";
import { clean, newId, now, randomSecret, tempPassword } from "./util.ts";

async function activeAdmins(): Promise<Row[]> {
  return await select("users",
    `select=id&role=eq.admin&status=eq.${encodeURIComponent("نشط")}&deleted_at=is.null`);
}

export async function saveUser(actor: HrUser, row: Row): Promise<Row> {
  requireAdmin(actor);
  const username = String(row.username || "").trim();
  if (!username) throw new Error("اسم المستخدم مطلوب");
  const roles = ["admin","hr","payroll","manager","supervisor","viewer","employee"];
  if (!roles.includes(String(row.role))) throw new Error("دور غير صحيح");
  const users = await select("users", "select=*");
  const old = row.id
    ? users.find((u) => String(u.id) === String(row.id) && !u.deleted_at) : null;
  if (row.id && !old) throw new Error("المستخدم غير موجود");
  if (users.some((u) => !u.deleted_at && u.username === username &&
      (!old || u.id !== old.id))) throw new Error("اسم المستخدم موجود من قبل");
  const status = row.status === "موقوف" ? "موقوف" : "نشط";
  if (row.employee_id) {
    const emp = await selectOne("employees",
      `select=id&id=eq.${encodeURIComponent(String(row.employee_id))}&deleted_at=is.null`);
    if (!emp) throw new Error("الموظف المرتبط غير موجود");
  }
  if (row.role === "employee") {
    if (!row.employee_id) throw new Error("اختر الموظف المرتبط بالحساب");
    if (users.some((u) => !u.deleted_at && u.role === "employee" &&
        String(u.employee_id) === String(row.employee_id) &&
        (!old || u.id !== old.id))) {
      throw new Error("لهذا الموظف حساب بالفعل");
    }
  }
  if (old && old.id === actor.id && (row.role !== "admin" || status !== "نشط")) {
    throw new Error("لا يمكنك إيقاف نفسك أو إلغاء دورك كمدير نظام");
  }
  if (old && old.role === "admin" && old.status === "نشط" &&
      (row.role !== "admin" || status !== "نشط") && (await activeAdmins()).length <= 1) {
    throw new Error("لا يمكن إيقاف أو تغيير دور آخر مدير نظام نشط");
  }
  const out: Row = {
    id: old ? old.id : newId("usr"), username,
    display_name: String(row.display_name || username).trim(),
    employee_id: String(row.employee_id || (old ? old.employee_id : "") || "") || null,
    role: row.role, branch_scope: String(row.branch_scope || "الكل"),
    department_scope: String(row.department_scope || "الكل"),
    permissions: row.role === "employee"
      ? JSON.stringify(employeeDefaultPerms()) : sanitizePerms(row.permissions),
    status, updated_at: new Date().toISOString(),
  };
  if (!old) {
    if (String(row.password || "").length < 6) throw new Error("كلمة المرور 6 حروف على الأقل");
    out.password_hash = await hashPassword(String(row.password));
    out.password_salt = null; out.failed_attempts = 0;
    out.must_change_password = false;
    out.created_at = new Date().toISOString();
    await insert("users", out);
  } else {
    await update("users", String(out.id), out);
    if (old.role !== out.role || old.status !== out.status ||
        String(old.permissions || "") !== out.permissions ||
        old.branch_scope !== out.branch_scope ||
        old.department_scope !== out.department_scope) {
      await revokeUserSessions(String(out.id));
    }
  }
  await audit(actor, old ? "تعديل مستخدم وصلاحيات" : "إنشاء مستخدم",
    "مديرو النظام والصلاحيات", String(out.id),
    `${username} • ${out.role} • ${out.branch_scope}/${out.department_scope}`,
    old ? JSON.stringify(clean(old)).slice(0, 1000) : "");
  return publicUser({ ...out, last_login_at: old?.last_login_at } as HrUser);
}

export async function deleteUser(actor: HrUser, id: unknown): Promise<Row> {
  requireAdmin(actor);
  const old = await selectOne("users",
    `select=*&id=eq.${encodeURIComponent(String(id || ""))}&deleted_at=is.null`);
  if (!old) throw new Error("المستخدم غير موجود");
  if (old.id === actor.id) throw new Error("لا يمكنك حذف نفسك");
  if (old.role === "admin" && old.status === "نشط" && (await activeAdmins()).length <= 1) {
    throw new Error("لا يمكن حذف آخر مدير نظام نشط");
  }
  await update("users", String(old.id), { deleted_at: new Date().toISOString(),
    status: "موقوف", updated_at: new Date().toISOString() });
  await revokeUserSessions(String(old.id));
  await audit(actor, "حذف مستخدم", "مديرو النظام والصلاحيات",
    String(old.id), String(old.username));
  return { done: true };
}

export async function resetUserPassword(actor: HrUser, body: Row): Promise<Row> {
  requireAdmin(actor);
  if (String(body.password || "").length < 6) throw new Error("كلمة المرور 6 حروف على الأقل");
  const old = await selectOne("users",
    `select=*&id=eq.${encodeURIComponent(String(body.id || ""))}&deleted_at=is.null`);
  if (!old) throw new Error("المستخدم غير موجود");
  await update("users", String(old.id), {
    password_hash: await hashPassword(String(body.password)), password_salt: null,
    failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
  });
  await revokeUserSessions(String(old.id));
  await audit(actor, "إعادة تعيين كلمة مرور", "مديرو النظام والصلاحيات",
    String(old.id), String(old.username));
  return { done: true };
}

// ---------- duplicate employees ----------
function empCompleteness(e: Row): number {
  return Object.keys(e).filter((k) => e[k] !== "" && e[k] != null && k !== "_row").length;
}
async function duplicateGroups(): Promise<Row[]> {
  const emps = await select("employees", "select=*&deleted_at=is.null");
  const parent: Record<string, string> = {};
  emps.forEach((e) => { parent[String(e.id)] = String(e.id); });
  const find = (x: string): string => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const byKey: Record<string, Row[]> = {};
  emps.forEach((e) => empKeys(e).forEach((k) => { (byKey[k] ||= []).push(e); }));
  Object.values(byKey).forEach((list) => {
    for (let i = 1; i < list.length; i++) {
      const a = find(String(list[0].id)), b = find(String(list[i].id));
      if (a !== b) parent[b] = a;
    }
  });
  const byRoot: Record<string, Row[]> = {};
  emps.forEach((e) => { (byRoot[find(String(e.id))] ||= []).push(e); });
  const labels: Record<string, string> = {
    "id:": "رقم الهوية/الإقامة", "mob:": "رقم الجوال", "no:": "الرقم الوظيفي" };
  return Object.values(byRoot).filter((g) => g.length > 1).map((g) => {
    const reasons: string[] = [];
    Object.keys(labels).forEach((prefix) => {
      const vals: Record<string, number> = {};
      g.forEach((e) => empKeys(e).forEach((k) => {
        if (k.startsWith(prefix)) vals[k] = (vals[k] || 0) + 1;
      }));
      if (Object.values(vals).some((v) => v > 1)) reasons.push(labels[prefix]);
    });
    const records = g.slice().sort((a, b) =>
      empCompleteness(b) - empCompleteness(a) ||
      String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")))
      .map((e) => ({ id: e.id, name_ar: e.name_ar || "", national_id: e.national_id || "",
        mobile: e.mobile || "", employee_no: e.employee_no || "", branch: e.branch || "",
        department: e.department || "", employment_status: e.employment_status || "",
        completeness: empCompleteness(e), created_at: e.created_at || "",
        updated_at: e.updated_at || "" }));
    return { ids: records.map((e) => String(e.id)), keeper_id: records[0].id,
      reasons, records };
  });
}
export async function duplicateEmployees(user: HrUser): Promise<Row> {
  requireAdmin(user);
  const groups = await duplicateGroups();
  await audit(user, "كشف موظفين مكررين", "ملفات العاملين", "", groups.length + " مجموعة مكررة");
  groups.forEach((g) => { g.employees = g.records; });
  return { groups, duplicate_groups: groups, total_groups: groups.length,
    total_records: groups.reduce((a, g) => a + (g.ids as string[]).length, 0) };
}
export async function mergeDuplicateEmployees(user: HrUser, body: Row): Promise<Row> {
  requireAdmin(user);
  const ids = (body?.ids || []) as unknown[];
  if (!Array.isArray(ids) || ids.length < 2) {
    throw new Error("اختر مجموعة مكررة فيها سجلان على الأقل");
  }
  const group = (await duplicateGroups()).find((g) =>
    ids.every((id) => (g.ids as string[]).includes(String(id))));
  if (!group) throw new Error("هذه المجموعة لم تعد مكررة، أعد الفحص");
  const records: Row[] = [];
  for (const id of group.ids as string[]) {
    const e = await selectOne("employees",
      `select=*&id=eq.${encodeURIComponent(id)}&deleted_at=is.null`);
    if (e) records.push(e);
  }
  if (records.length < 2) throw new Error("السجلات غير موجودة");
  records.sort((a, b) => empCompleteness(b) - empCompleteness(a) ||
    String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")));
  const keeper: Row = { ...records[0] }, dupes = records.slice(1);
  dupes.forEach((d) => Object.keys(d).forEach((k) => {
    if ((keeper[k] == null || keeper[k] === "") && d[k] != null && d[k] !== "" &&
        k !== "id" && k !== "deleted_at") keeper[k] = d[k];
  }));
  const keeperPatch: Row = { updated_at: new Date().toISOString(), deleted_at: null };
  Object.keys(keeper).forEach((k) => {
    if (k !== "id" && (TABLE_COLUMNS.employees || []).includes(k)) keeperPatch[k] = keeper[k];
  });
  await update("employees", String(keeper.id), keeperPatch);
  let moved = 0;
  for (const c of Object.keys(COLLECTIONS)) {
    const tab = COLLECTIONS[c];
    if (["employees", "audit_log"].includes(tab)) continue;
    if (!(TABLE_COLUMNS[tab] || []).includes("employee_id")) continue;
    const dupeIds = dupes.map((d) => encodeURIComponent(String(d.id))).join(",");
    const linked = await select(tab, `select=id&employee_id=in.(${dupeIds})`);
    if (linked.length) {
      await updateWhere(tab, `employee_id=in.(${dupeIds})`,
        { employee_id: keeper.id, updated_at: new Date().toISOString() });
      moved += linked.length;
    }
  }
  for (const d of dupes) {
    await update("employees", String(d.id), {
      deleted_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      notes: `${d.notes || ""} [دمج مكرر في ${keeper.id} بتاريخ ${now()}]`.trim(),
    });
    await audit(user, "دمج موظف مكرر (حذف ناعم)", "ملفات العاملين", String(d.id),
      `دمج في ${keeper.id} • ${d.name_ar || ""}`);
  }
  await audit(user, "دمج مجموعة موظفين مكررين", "ملفات العاملين", String(keeper.id),
    `أبقى على الأكمل «${keeper.name_ar || ""}» وحذف ناعمًا ${dupes.length} نسخة ونقل ${moved} سجل مرتبط`);
  return { keeper_id: keeper.id, merged: dupes.length, moved_records: moved,
    remaining_groups: (await duplicateGroups()).length };
}

// ---------- employee accounts ----------
function isActiveEmployee(e: Row): boolean {
  const s = String(e.employment_status || e.status || "").trim().toLowerCase();
  return !["منتهي","منتهية","مفصول","موقوف","غير نشط","terminated","inactive","left"].includes(s);
}
function employeeUsername(e: Row, used: Set<string>): string {
  let base = String(e.employee_no || "").trim() || String(e.mobile || "").trim() ||
    String(e.national_id || "").trim() || String(e.id || "").replace(/^emp_/, "");
  base = base.replace(/[^0-9A-Za-z_.-]/g, "").toLowerCase();
  if (!base) base = crypto.randomUUID().slice(0, 8);
  let name = base, n = 2;
  while (used.has(name)) name = `${base}_${n++}`;
  used.add(name);
  return name;
}
export async function generateEmployeeAccounts(body: Row, user: HrUser): Promise<Row> {
  requireHrAdmin(user);
  let wanted: string[] | null = null;
  if (Array.isArray(body.employee_ids) && body.employee_ids.length) {
    wanted = (body.employee_ids as unknown[]).map(String);
  } else if (body.employee_id) wanted = [String(body.employee_id)];
  const employees = (await select("employees", "select=*&deleted_at=is.null"))
    .filter((e) => (!wanted || wanted.includes(String(e.id))) &&
      (body.include_inactive === true || isActiveEmployee(e)));
  const users = await select("users", "select=id,username,employee_id,deleted_at");
  const used = new Set<string>(), byEmployee: Record<string, Row> = {};
  users.forEach((u) => {
    if (u.username) used.add(String(u.username).toLowerCase());
    if (!u.deleted_at && u.employee_id) byEmployee[String(u.employee_id)] = u;
  });
  const created: Row[] = [], skipped: Row[] = [];
  for (const e of employees) {
    const old = byEmployee[String(e.id)];
    if (old) {
      skipped.push({ user_id: old.id, employee_id: e.id, name: e.name_ar || "",
        name_ar: e.name_ar || "", username: old.username, reason: "existing" });
      continue;
    }
    const username = employeeUsername(e, used);
    const password = String(body.password || "") || tempPassword();
    if (password.length < 6) throw new Error("كلمة المرور 6 حروف على الأقل");
    const row: Row = { id: newId("usr"), username,
      display_name: e.name_ar || e.name_en || username, role: "employee",
      employee_id: e.id, status: "نشط",
      permissions: JSON.stringify(employeeDefaultPerms()),
      password_hash: await hashPassword(password), password_salt: null,
      failed_attempts: 0, must_change_password: true,
      temp_password_issued_at: new Date().toISOString(),
      created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    await insert("users", row);
    created.push({ user_id: row.id, employee_id: e.id,
      name: e.name_ar || e.name_en || "", name_ar: e.name_ar || "", username,
      temp_password: password, pin: password, must_change_password: true });
  }
  await audit(user, "توليد حسابات الموظفين", "حسابات الموظفين", "",
    `${created.length} حساب جديد، ${skipped.length} موجود مسبقًا`);
  return { created, accounts: created, skipped, created_count: created.length,
    skipped_count: skipped.length, total_employees: employees.length };
}
export async function resetEmployeeAccount(body: Row, user: HrUser): Promise<Row> {
  requireHrAdmin(user);
  let target: Row | null = null;
  if (body.user_id || body.id) {
    target = await selectOne("users",
      `select=*&id=eq.${encodeURIComponent(String(body.user_id || body.id))}&deleted_at=is.null`);
  }
  if (!target && body.employee_id) {
    target = await selectOne("users",
      `select=*&employee_id=eq.${encodeURIComponent(String(body.employee_id))}&deleted_at=is.null`);
  }
  if (!target && body.username) {
    target = await selectOne("users",
      `select=*&username=eq.${encodeURIComponent(String(body.username).trim())}&deleted_at=is.null`);
  }
  if (!target) throw new Error("حساب الموظف غير موجود؛ ولّد الحسابات أولًا");
  if (target.role !== "employee") throw new Error("إعادة التعيين هنا لحسابات الموظفين فقط");
  const password = String(body.password || body.newPassword || "") || tempPassword();
  if (password.length < 6) throw new Error("كلمة المرور 6 حروف على الأقل");
  await update("users", String(target.id), {
    password_hash: await hashPassword(password), password_salt: null,
    failed_attempts: 0, locked_until: null, status: "نشط",
    must_change_password: true, temp_password_issued_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  await revokeUserSessions(String(target.id));
  const emp = await selectOne("employees",
    `select=name_ar&id=eq.${encodeURIComponent(String(target.employee_id))}`);
  await audit(user, "إعادة تعيين حساب موظف", "حسابات الموظفين",
    String(target.id), String(target.username));
  return { done: true, user_id: target.id, employee_id: target.employee_id,
    name: emp?.name_ar || "", name_ar: emp?.name_ar || "", username: target.username,
    temp_password: password, pin: password, must_change_password: true };
}

// ---------- fingerprint tokens + attendance sync ----------
export async function fingerprintToken(body: Row, user: HrUser): Promise<Row> {
  requireHrAdmin(user);
  const employeeId = body.employee_id ? String(body.employee_id) : "";
  let emp: Row | null = null;
  if (employeeId) {
    emp = await selectOne("employees",
      `select=*&id=eq.${encodeURIComponent(employeeId)}&deleted_at=is.null`);
    if (!emp) throw new Error("الموظف غير موجود");
  }
  const existing = await selectOne("fingerprint_tokens",
    `select=*&revoked_at=is.null&employee_id=${employeeId ? `eq.${encodeURIComponent(employeeId)}` : "is.null"}&order=issued_at.desc`);
  if (["status", "test", "readiness"].includes(String(body.mode))) {
    return { done: true, configured: !!existing,
      scope: employeeId ? "employee" : "device", employee_id: employeeId,
      issued_at: existing?.issued_at || "", device_name: existing?.device_name || "" };
  }
  if (body.revoke === true || body.mode === "revoke") {
    await updateWhere("fingerprint_tokens",
      `revoked_at=is.null&employee_id=${employeeId ? `eq.${encodeURIComponent(employeeId)}` : "is.null"}`,
      { revoked_at: new Date().toISOString() });
    await audit(user, "إلغاء رمز بصمة", "البصمة", employeeId,
      employeeId ? "للموظف" : "للجهاز");
    return { done: true, revoked: true, scope: employeeId ? "employee" : "device",
      employee_id: employeeId };
  }
  const token = "fp_" + randomSecret("", 40);
  await updateWhere("fingerprint_tokens",
    `revoked_at=is.null&employee_id=${employeeId ? `eq.${encodeURIComponent(employeeId)}` : "is.null"}`,
    { revoked_at: new Date().toISOString() });
  await insert("fingerprint_tokens", { id: newId("fpt"),
    employee_id: employeeId || null, token_hash: await hashToken(token),
    device_name: String(body.device_name || ""),
    issued_at: new Date().toISOString(), created_at: new Date().toISOString(),
    updated_at: new Date().toISOString() });
  if (emp && (body.fingerprint_id || body.device_user_id)) {
    await update("employees", employeeId, {
      fingerprint_id: String(body.fingerprint_id || body.device_user_id),
      updated_at: new Date().toISOString() });
    emp.fingerprint_id = String(body.fingerprint_id || body.device_user_id);
  }
  await audit(user, "توليد رمز بصمة", "البصمة", employeeId,
    employeeId ? "للموظف" : "للجهاز");
  return { done: true, fingerprintToken: token, token,
    scope: employeeId ? "employee" : "device", employee_id: employeeId,
    name_ar: emp?.name_ar || "", fingerprint_id: emp?.fingerprint_id || "",
    issued_at: now(), note: "يظهر الرمز مرة واحدة؛ احفظه في جهاز/خدمة البصمة" };
}
export async function verifyFingerprintToken(body: Row): Promise<Row> {
  const supplied = String(body.fingerprintToken || body.fingerprint_token ||
    body.device_token || body.token || "");
  if (!supplied) return { valid: false };
  const row = await selectOne("fingerprint_tokens",
    `select=*&token_hash=eq.${await hashToken(supplied)}&revoked_at=is.null`);
  if (!row) return { valid: false };
  if (body.employee_id) {
    const ok = String(row.employee_id || "") === String(body.employee_id);
    return { valid: ok, scope: ok ? "employee" : "",
      employee_id: ok ? String(body.employee_id) : "" };
  }
  return { valid: true, scope: row.employee_id ? "employee" : "device",
    employee_id: row.employee_id || "" };
}

function syncDate(v: unknown): string {
  const s = String(v || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}
function syncTime(v: unknown): string {
  const m = String(v || "").trim().match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}${m[3] ? ":" + m[3] : ""}` : "";
}
export async function attendanceSync(body: Row): Promise<Row> {
  let auth: { type: string; scope: string; employee_id: string;
    user: { id: string; username: string } };
  if (body.token && !String(body.token).startsWith("fp_")) {
    try {
      const u = await requireUser(body.token);
      if (mustChangePassword(u)) throw new Error("يجب تغيير كلمة المرور المؤقتة أولًا");
      if (!["admin","hr","payroll","manager"].includes(u.role)) {
        throw new Error("صلاحية مزامنة الحضور غير متاحة لهذا الحساب");
      }
      auth = { type: "session", scope: "device", employee_id: "", user: u };
    } catch (e) {
      if (!body.fingerprintToken && !body.fingerprint_token && !body.device_token) throw e;
      auth = null as never;
    }
  } else auth = null as never;
  if (!auth) {
    const v = await verifyFingerprintToken(body);
    if (!v.valid) {
      throw new Error("رمز البصمة غير صحيح أو منتهي؛ ولّد رمزًا جديدًا من fingerprintToken");
    }
    auth = { type: "fingerprint", scope: String(v.scope),
      employee_id: String(v.employee_id || ""),
      user: { id: "fingerprint", username: "fingerprint-sync" } };
  }
  const records = (Array.isArray(body.records) ? body.records
    : Array.isArray(body.attendance) ? body.attendance
    : Array.isArray(body.items) ? body.items
    : [body.record || body]) as Row[];
  const employees = await select("employees",
    "select=id,employee_no,national_id,mobile,fingerprint_id&deleted_at=is.null");
  const byKey: Record<string, Row> = {};
  employees.forEach((e) => {
    [e.id, e.employee_no, e.national_id, e.mobile, e.fingerprint_id].forEach((v) => {
      if (v) { byKey[String(v).trim()] = e; byKey[normId(v)] = e; }
    });
  });
  let inserted = 0, updated = 0, skipped = 0;
  const errors: Row[] = [], results: Row[] = [];
  for (let index = 0; index < records.length; index++) {
    const r = records[index];
    try {
      if (!r || typeof r !== "object") throw new Error("سجل غير صالح");
      const ref = r.employee_id || r.employeeId || r.employee_no ||
        r.fingerprint_id || r.device_user_id || r.national_id || r.mobile ||
        auth.employee_id;
      const emp = byKey[String(ref || "").trim()] || byKey[normId(ref)];
      if (!emp) throw new Error("الموظف غير معروف: " + String(ref || ""));
      if (auth.scope === "employee" && String(auth.employee_id) !== String(emp.id)) {
        throw new Error("رمز البصمة لا يخص هذا الموظف");
      }
      const date = syncDate(r.date || r.attendance_date || r.timestamp ||
        r.check_in_at || r.time);
      if (!date) throw new Error("تاريخ الحضور مطلوب بصيغة YYYY-MM-DD");
      const external = String(r.external_id || r.device_record_id || r.sync_id || "");
      let old: Row | null = null;
      if (external) {
        old = await selectOne("attendance",
          `select=*&external_id=eq.${encodeURIComponent(external)}`);
      }
      if (!old) {
        old = await selectOne("attendance",
          `select=*&employee_id=eq.${encodeURIComponent(String(emp.id))}&date=eq.${date}`);
      }
      const row: Row = { employee_id: emp.id, date };
      const ci = syncTime(r.check_in || r.checkIn || r.in_time || r.check_in_at);
      const co = syncTime(r.check_out || r.checkOut || r.out_time || r.check_out_at);
      if (ci) row.check_in = ci;
      if (co) row.check_out = co;
      if (r.late_minutes !== undefined && r.late_minutes !== "") {
        row.late_minutes = Number(r.late_minutes) || 0;
      }
      if (r.overtime_minutes !== undefined && r.overtime_minutes !== "") {
        row.overtime_minutes = Number(r.overtime_minutes) || 0;
      }
      if (r.absence_type !== undefined) row.absence_type = r.absence_type;
      row.source = String(r.source || body.source || "fingerprint");
      row.status = String(r.status || old?.status || (ci || old?.check_in ? "حاضر" : "غائب"));
      if (r.notes !== undefined) row.notes = r.notes;
      row.external_id = external || old?.external_id || null;
      row.fingerprint_id = String(r.fingerprint_id || r.device_user_id ||
        emp.fingerprint_id || "") || null;
      row.synced_at = new Date().toISOString();
      row.updated_at = new Date().toISOString();
      row.deleted_at = null;
      if (old) { await update("attendance", String(old.id), row); updated++; }
      else {
        await insert("attendance", { id: newId("att"),
          created_at: new Date().toISOString(), ...row });
        inserted++;
      }
      results.push({ index, employee_id: emp.id, date, ok: true });
    } catch (e) {
      skipped++;
      errors.push({ index, error: String((e as Error).message || e) });
      results.push({ index, ok: false, error: String((e as Error).message || e) });
    }
  }
  return { done: true, inserted, updated, skipped, errors, results,
    total: records.length };
}
