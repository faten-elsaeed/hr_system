// Collections read/write with Apps Script contract parity.
// Reads: SQL RPC (scope+search+filter+sort+page in Postgres) except
// settings/audit/users which need key filtering / shape mapping / secret
// stripping and are small enough for the in-memory query.
import { insert, rpc, select, selectOne, update, updateWhere } from "./db.ts";
import { audit } from "./auth.ts";
import {
  allowed, effectivePerms, employeeInScope, empKeys, filterSettingsRows,
  canBroadcastMail, defaultRolePerms, isScopeLimited, mailboxVisibleToEmployee, mailUnreadFor, ROLES, scopeFor, setRolePermsCache, SPECIAL_PERMS,
  type HrUser, type Row,
} from "./permissions.ts";
import { daysUntil, queryRows, type QueryReq, type QueryResult } from "./query.ts";
import { COLLECTIONS, TABLE_COLUMNS } from "./schema.ts";
import { clean, newId, today } from "./util.ts";
import { createsManagerCycle, validCoords } from "./geo.ts";
import { initRequestApprovals, REQUEST_TYPES, STEP_TYPES } from "./approvals.ts";
import { validateRequestPayload, validateRowValues } from "./validation.ts";

export const SERVER_VERSION = "hr-supabase-2027-01-01";

async function ownScope(user: HrUser): Promise<{ department: string; branchId: string }> {
  if (user.role !== "employee" || !user.employee_id) {
    return { department: "", branchId: "" };
  }
  const emp = await selectOne("employees",
    `select=department,branch_id&id=eq.${encodeURIComponent(String(user.employee_id))}`);
  return { department: String(emp?.department || ""),
    branchId: String(emp?.branch_id || "") };
}
async function scopedFor(user: HrUser): Promise<Record<string, unknown>> {
  const own = await ownScope(user);
  return scopeFor(user, own.department, own.branchId);
}

function shapeAudit(rows: Row[]): Row[] {
  return rows.map((r) => ({ id: r.id, created_at: r.created_at, username: r.username,
    action: r.action, entity: r.entity, entity_id: r.entity_id,
    details: r.after_json || r.reason || "" }));
}

export async function fetchCollection(user: HrUser, c: string,
  req: QueryReq | null): Promise<QueryResult & { all?: Row[] }> {
  const table = COLLECTIONS[c];
  const scope = await scopedFor(user);
  if (c === "settings" || c === "audit" || c === "users") {
    let rows: Row[];
    if (c === "audit") {
      rows = (await select("audit_log", "select=*&order=created_at.desc&limit=500")).map(clean);
      rows = shapeAudit(rows);
    } else if (c === "users") {
      rows = (await select("users", "select=*&deleted_at=is.null&order=created_at.asc")).map(clean);
    } else {
      rows = filterSettingsRows(user,
        (await select("settings", "select=*&deleted_at=is.null&order=key.asc")).map(clean));
    }
    if (!req) {
      return { rows, total: rows.length, page: 1, pages: 1, page_size: rows.length,
        facets: { status: [] }, all: rows };
    }
    const q = queryRows(rows, req);
    return { ...q, all: rows };
  }
  const result = await rpc("hr_collection_query", {
    p_table: table, p_scope: scope,
    p_req: req || { export_all: true },
  }) as QueryResult;
  result.rows = result.rows.map(clean);
  if (req?.fields?.length) {
    const fs = req.fields.filter((f) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(f));
    result.rows = result.rows.map((r) => {
      const o: Row = { id: r.id };
      fs.forEach((f) => { o[f] = r[f] ?? ""; });
      return o;
    });
  }
  return result;
}

async function scopedAll(user: HrUser, c: string, fields: string[]): Promise<Row[]> {
  const q = await fetchCollection(user, c, { export_all: true, fields });
  return q.rows;
}

export async function alertCount(user: HrUser, perms: Record<string, string>): Promise<number> {
  const rows = async (c: string, fields: string[]) =>
    perms[c] ? await scopedAll(user, c, fields) : [];
  let n = 0;
  const t = today();
  n += (await rows("alerts", ["status"])).filter((a) => a.status !== "مكتمل").length;
  const push = (due: unknown) => { if (daysUntil(due, t) <= 90) n++; };
  (await rows("contracts", ["end_date"])).forEach((x) => push(x.end_date));
  (await rows("iqamas", ["expiry_date"])).forEach((x) => push(x.expiry_date));
  (await rows("work_permits", ["expiry_date"])).forEach((x) => push(x.expiry_date));
  (await rows("passports", ["expiry_date"])).forEach((x) => push(x.expiry_date));
  (await rows("medical", ["end_date"])).forEach((x) => push(x.end_date));
  (await rows("documents", ["expiry_date"])).forEach((x) => push(x.expiry_date));
  (await rows("gov_tasks", ["status", "due_date"]))
    .filter((x) => x.status !== "مكتمل").forEach((x) => push(x.due_date));
  (await rows("custody", ["status", "return_due"]))
    .filter((x) => x.status === "مع الموظف").forEach((x) => push(x.return_due));
  return n;
}

export async function mailUnreadCount(user: HrUser, perms: Record<string, string>): Promise<number> {
  if (!perms.mailbox) return 0;
  const rows = await scopedAll(user, "mailbox",
    ["sender_employee_id", "recipient_type", "employee_id", "department", "status", "read_by"]);
  const emp = user.employee_id ? await getEmployee(String(user.employee_id)) : null;
  return rows.filter((m) => mailUnreadFor(m, user, emp)).length;
}

// دليل موظفين آمن لاختيار مستلم البريد: الاسم والقسم والفرع فقط.
export async function employeeDirectory(): Promise<Row> {
  const rows = await select("employees",
    "select=id,name_ar,department,branch,employment_status&deleted_at=is.null&order=name_ar.asc&limit=2000");
  return { employees: rows.filter((r) => r.employment_status !== "منتهية خدمته")
    .map((r) => ({ id: r.id, name_ar: r.name_ar, department: r.department || "", branch: r.branch || "" })) };
}

export async function dashboardSummary(user: HrUser,
  perms: Record<string, string>): Promise<Row> {
  const rows = async (c: string, fields: string[]) =>
    perms[c] ? await scopedAll(user, c, fields) : [];
  const t = today();
  const emps = await rows("employees",
    ["id", "name_ar", "department", "employment_status", "is_saudi"]);
  const active = emps.filter((e) => e.employment_status === "نشط");
  const depts: Record<string, number> = {};
  active.forEach((e) => {
    const d = String(e.department || "غير محدد");
    depts[d] = (depts[d] || 0) + 1;
  });
  const payroll = await rows("payroll", ["period", "net"]);
  const periods = [...new Set(payroll.map((r) => String(r.period || "")).filter(Boolean))].sort();
  const lastPeriod = periods.length ? periods[periods.length - 1] : "";
  const name = (id: unknown) => {
    const e = emps.find((x) => String(x.id) === String(id));
    return e ? String(e.name_ar || "") : "";
  };
  const alerts: Row[] = [];
  (await rows("alerts", ["title", "alert_type", "due_date", "severity", "status"]))
    .filter((a) => a.status !== "مكتمل")
    .forEach((a) => alerts.push({ title: a.title, alert_type: a.alert_type,
      due_date: a.due_date, severity: a.severity, days: daysUntil(a.due_date, t) }));
  const push = (type: string, title: string, due: unknown) => {
    const d = daysUntil(due, t);
    if (d <= 90) alerts.push({ title, alert_type: type, due_date: due,
      severity: d < 0 ? "حرج" : d <= 30 ? "عالي" : "متوسط", days: d });
  };
  (await rows("contracts", ["employee_id", "end_date"]))
    .forEach((x) => push("عقد", "انتهاء عقد " + name(x.employee_id), x.end_date));
  (await rows("iqamas", ["employee_id", "expiry_date"]))
    .forEach((x) => push("إقامة", "انتهاء إقامة " + name(x.employee_id), x.expiry_date));
  (await rows("work_permits", ["employee_id", "expiry_date"]))
    .forEach((x) => push("رخصة عمل", "انتهاء رخصة عمل " + name(x.employee_id), x.expiry_date));
  (await rows("passports", ["employee_id", "expiry_date"]))
    .forEach((x) => push("جواز", "انتهاء جواز " + name(x.employee_id), x.expiry_date));
  (await rows("medical", ["employee_id", "end_date"]))
    .forEach((x) => push("تأمين طبي", "انتهاء تأمين " + name(x.employee_id), x.end_date));
  (await rows("documents", ["employee_id", "expiry_date"]))
    .forEach((x) => push("مستند", "انتهاء مستند " + name(x.employee_id), x.expiry_date));
  (await rows("gov_tasks", ["employee_id", "task_type", "status", "due_date"]))
    .filter((x) => x.status !== "مكتمل")
    .forEach((x) => push("مهمة حكومية", `${x.task_type || ""} - ${name(x.employee_id)}`, x.due_date));
  (await rows("custody", ["asset_name", "status", "return_due"]))
    .filter((x) => x.status === "مع الموظف")
    .forEach((x) => push("عهدة", `موعد إرجاع عهدة ${x.asset_name || ""} - ${name(x.employee_id)}`, x.return_due));
  alerts.sort((a, b) => Number(a.days) - Number(b.days));
  const iqamas = await rows("iqamas", ["expiry_date"]);
  const leaves = await rows("leaves", ["status"]);
  const users = perms.users ? await scopedAll(user, "users", ["role", "status"]) : null;
  return {
    employees_total: emps.length, employees_active: active.length,
    saudi_active: active.filter((e) => e.is_saudi === "نعم").length,
    departments: Object.entries(depts).sort((a, b) => b[1] - a[1]),
    alerts_total: alerts.length, alerts_nearest: alerts.slice(0, 50),
    iqamas_expiring_90: iqamas.filter((x) => daysUntil(x.expiry_date, t) <= 90).length,
    leaves_pending: leaves.filter((x) => x.status === "قيد الإجراء").length,
    payroll_period: lastPeriod,
    payroll_net: payroll.filter((r) => r.period === lastPeriod)
      .reduce((s, r) => s + Number(r.net || 0), 0),
    users_total: users ? users.length : null,
    admin_active: users ? users.filter((u) => u.role === "admin" && u.status === "نشط").length : null,
  };
}

export async function collectionsAction(user: HrUser, body: Row): Promise<Row> {
  const requested = Array.isArray(body.collections) ? body.collections as string[] : [];
  const seen = new Set<string>(), keys: string[] = [], unknown: string[] = [];
  requested.forEach((c) => {
    if (seen.has(c)) return;
    seen.add(c);
    if (!COLLECTIONS[c]) { unknown.push(c); return; }
    keys.push(c);
  });
  const perms = effectivePerms(user);
  const paging: Record<string, QueryReq> = {
    ...((body.pagination as Record<string, QueryReq>) || {}),
    ...((body.queries as Record<string, QueryReq>) || {}),
  };
  const data: Record<string, Row[]> = {}, counts: Record<string, number> = {},
    denied: string[] = [], pagination: Record<string, Row> = {};
  for (const c of keys) {
    if (!perms[c]) { denied.push(c); continue; }
    const req = paging[c];
    if (req && typeof req === "object") {
      const q = await fetchCollection(user, c, req);
      data[c] = q.rows;
      counts[c] = q.all ? q.all.length : q.total;
      pagination[c] = { page: q.page, page_size: q.page_size, total: q.total,
        pages: q.pages, facets: q.facets, server_paged: true };
    } else {
      const q = await fetchCollection(user, c, null);
      data[c] = q.rows;
      counts[c] = q.total;
    }
  }
  const out: Row = { data, counts, pagination, alert_count: null,
    unknown_collections: unknown, denied_collections: denied,
    server_version: SERVER_VERSION };
  if (body.summary === true) out.summary = await dashboardSummary(user, perms);
  if (body.with_counts === true) {
    const scope = await scopedFor(user);
    const tables = Object.keys(COLLECTIONS)
      .filter((c) => perms[c] && counts[c] === undefined && !["settings","audit","users"].includes(c))
      .map((c) => COLLECTIONS[c]);
    if (tables.length) {
      const byTable = await rpc("hr_collection_counts",
        { p_tables: tables, p_scope: scope }) as Record<string, number>;
      Object.keys(COLLECTIONS).forEach((c) => {
        if (perms[c] && counts[c] === undefined && byTable[COLLECTIONS[c]] !== undefined) {
          counts[c] = Number(byTable[COLLECTIONS[c]]);
        }
      });
    }
    for (const c of ["settings", "audit", "users"]) {
      if (perms[c] && counts[c] === undefined) {
        counts[c] = (await fetchCollection(user, c, null)).total;
      }
    }
    out.alert_count = await alertCount(user, perms);
    out.mail_unread_count = await mailUnreadCount(user, perms);
  }
  return out;
}


// ---- صلاحيات الأدوار المحفوظة ----
export async function loadRolePerms(): Promise<void> {
  try {
    const rows = await select("role_permissions", "select=role,permissions");
    setRolePermsCache(rows);
  } catch { /* قبل تطبيق migration: بذرة الكود تسري */ }
}
export async function getRolePermissions(user: HrUser): Promise<Row> {
  if (user.role !== "admin") throw new Error("إدارة صلاحيات الأدوار لمدير النظام فقط");
  await loadRolePerms();
  const saved = await select("role_permissions", "select=role,permissions,updated_by,updated_at")
    .catch(() => [] as Row[]);
  const roles: Record<string, Row> = {};
  for (const [role, meta] of Object.entries(ROLES)) {
    const row = saved.find((r) => r.role === role);
    roles[role] = { ...meta, saved: !!row,
      permissions: row ? row.permissions : defaultRolePerms(role),
      updated_by: row?.updated_by || "", updated_at: row?.updated_at || "" };
  }
  return { roles, specials: SPECIAL_PERMS };
}
export async function saveRolePermissions(user: HrUser, body: Row): Promise<Row> {
  if (user.role !== "admin") throw new Error("إدارة صلاحيات الأدوار لمدير النظام فقط");
  const role = String(body.role || "");
  if (!ROLES[role]) throw new Error("دور غير صحيح");
  if (role === "admin") throw new Error("صلاحيات مدير النظام كاملة دائمًا ولا تُعدّل حتى لا يُقفل النظام");
  const input = (body.permissions || {}) as Record<string, unknown>;
  const cleanPerms: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SPECIAL_PERMS[k]) { if (v === true) cleanPerms[k] = true; continue; }
    if (!COLLECTIONS[k] || k === "users") continue;
    if (["view", "create", "update", "delete", "edit"].includes(String(v))) cleanPerms[k] = v;
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const crud = ["view", "create", "update", "delete"].filter((a) => o[a] === true);
      if (crud.length) cleanPerms[k] = Object.fromEntries(crud.map((a) => [a, true]));
    }
  }
  const existing = await selectOne("role_permissions", `select=role&role=eq.${role}`);
  const payload = { role, permissions: cleanPerms, updated_by: user.username,
    updated_at: new Date().toISOString() };
  if (existing) await updateWhere("role_permissions", `role=eq.${role}`, payload);
  else await insert("role_permissions", payload);
  await loadRolePerms();
  await audit(user, "تعديل صلاحيات دور", "مديرو النظام والصلاحيات", role, ROLES[role].label);
  return { done: true, role, permissions: cleanPerms };
}

export async function bootstrap(user: HrUser): Promise<Record<string, Row[]>> {
  const perms = effectivePerms(user);
  const data: Record<string, Row[]> = {};
  for (const c of Object.keys(COLLECTIONS)) {
    if (perms[c]) data[c] = (await fetchCollection(user, c, null)).rows;
  }
  return data;
}

export async function bootstrapLite(user: HrUser): Promise<Row> {
  const { publicUser } = await import("./permissions.ts");
  const perms = effectivePerms(user);
  const counts: Record<string, number> = {};
  const scope = await scopedFor(user);
  const tables = Object.keys(COLLECTIONS)
    .filter((c) => perms[c] && !["settings","audit","users"].includes(c))
    .map((c) => COLLECTIONS[c]);
  if (tables.length) {
    const byTable = await rpc("hr_collection_counts",
      { p_tables: tables, p_scope: scope }) as Record<string, number>;
    Object.keys(COLLECTIONS).forEach((c) => {
      if (perms[c] && byTable[COLLECTIONS[c]] !== undefined) {
        counts[c] = Number(byTable[COLLECTIONS[c]]);
      }
    });
  }
  for (const c of ["settings", "audit", "users"]) {
    if (perms[c]) counts[c] = (await fetchCollection(user, c, null)).total;
  }
  return {
    user: publicUser(user),
    settings: perms.settings ? (await fetchCollection(user, "settings", null)).rows : [],
    counts, alert_count: await alertCount(user, perms),
    mail_unread_count: await mailUnreadCount(user, perms),
    effective_permissions: perms,
    server_version: SERVER_VERSION,
  };
}

// ---------- writes ----------
const INTERNAL_FIELDS = new Set(["_row","deleted_at","created_at","updated_at",
  "request_no","current_step","approval_status","submitted_at",
  "applied_record_id","applied_at","payroll_id","completed_at","read_at",
  "password_hash","password_salt","token_hash","failed_attempts","locked_until",
  "must_change_password","temp_password_issued_at","resolved_at","updated_by","uploaded_by"]);
const SUBSTANTIVE_FIELDS: Record<string, string[]> = {
  leaves: ["leave_type","start_date","end_date","days","reason"],
  employee_requests: ["request_type","title","details","attachment_url","payload"],
};
function substantiveChanged(collection: string, out: Row, before: Row | null): boolean {
  if (!before) return false;
  const norm = (v: unknown) => v && typeof v === "object"
    ? JSON.stringify(v) : String(v ?? "");
  return (SUBSTANTIVE_FIELDS[collection] || []).some((k) =>
    Object.prototype.hasOwnProperty.call(out, k) &&
    norm(out[k]) !== norm(before[k]));
}

async function getRow(table: string, id: string): Promise<Row | null> {
  if (!id) return null;
  return await selectOne(table, `select=*&id=eq.${encodeURIComponent(id)}`);
}
async function getEmployee(id: unknown): Promise<Row | null> {
  if (!id) return null;
  return await getRow("employees", String(id));
}

async function assertScopeForSave(user: HrUser, collection: string,
  row: Row, before: Row | null): Promise<void> {
  if (!isScopeLimited(user)) return;
  const check = async (employeeId: unknown) => {
    if (!employeeId) return;
    const emp = await getEmployee(employeeId);
    if (!employeeInScope(user, emp)) {
      throw new Error("هذا السجل لموظف خارج نطاق الفرع/القسم المسموح لك");
    }
  };
  if (collection === "employees") {
    if (before && !employeeInScope(user, before)) {
      throw new Error("هذا الموظف خارج نطاق الفرع/القسم المسموح لك");
    }
    const merged = { ...(before || {}), ...row };
    if (!employeeInScope(user, merged)) {
      throw new Error("لا يمكنك إنشاء أو نقل موظف خارج نطاق الفرع/القسم المسموح لك");
    }
    return;
  }
  if (before) { await check(before.employee_id); await check(before.sender_employee_id); }
  if (row) { await check(row.employee_id); await check(row.sender_employee_id); }
}

async function validate(collection: string, row: Row, before: Row | null): Promise<void> {
  validateRowValues(collection, row);
  if (collection === "employee_requests") {
    validateRequestPayload(String(row.request_type || ""), row.payload);
  }
  // سجل واحد لكل موظف في الشهر/اليوم: التكرار يفسد المسير والحضور.
  if (collection === "payroll" && row.employee_id && row.period) {
    const dup = await select("payroll",
      `select=id&employee_id=eq.${encodeURIComponent(String(row.employee_id))}` +
      `&period=eq.${encodeURIComponent(String(row.period))}&deleted_at=is.null`);
    if (dup.some((r) => String(r.id) !== String(row.id || ""))) {
      throw new Error("يوجد سجل مسير لهذا الموظف في هذا الشهر بالفعل");
    }
  }
  if (collection === "attendance" && row.employee_id && row.date) {
    const dup = await select("attendance",
      `select=id&employee_id=eq.${encodeURIComponent(String(row.employee_id))}` +
      `&date=eq.${encodeURIComponent(String(row.date).slice(0, 10))}&deleted_at=is.null`);
    if (dup.some((r) => String(r.id) !== String(row.id || ""))) {
      throw new Error("يوجد سجل حضور لهذا الموظف في هذا اليوم بالفعل");
    }
  }
  if (collection === "teacher_schedule" && row.employee_id && row.weekday) {
    const same = await select("teacher_schedule",
      `select=id,period_no,start_time,end_time&employee_id=eq.${
        encodeURIComponent(String(row.employee_id))}&weekday=eq.${
        encodeURIComponent(String(row.weekday))}&deleted_at=is.null`);
    const clash = same.find((r) => String(r.id) !== String(row.id || "") &&
      ((row.period_no && String(r.period_no) === String(row.period_no)) ||
       (row.start_time && row.end_time && r.start_time && r.end_time &&
        String(row.start_time).slice(0, 5) < String(r.end_time).slice(0, 5) &&
        String(r.start_time).slice(0, 5) < String(row.end_time).slice(0, 5))));
    if (clash) throw new Error("تعارض في الجدول: للمعلم حصة أخرى في نفس الوقت");
  }
  if (collection === "employees" && !row.name_ar && !(before && !before.name_ar)) {
    throw new Error("اسم العامل مطلوب");
  }
  if (collection === "employees") {
    const keysUnchanged = before && empKeys(row).join("|") === empKeys(before).join("|");
    if (!keysUnchanged) {
      const keys = empKeys(row);
      if (keys.length) {
        const emps = await select("employees",
          "select=id,name_ar,national_id,mobile,employee_no&deleted_at=is.null");
        const dup = emps.find((e) => String(e.id) !== String(row.id || "") &&
          empKeys(e).some((k) => keys.includes(k)));
        if (dup) {
          throw new Error("يوجد عامل مسجل بنفس الهوية أو الجوال أو الرقم الوظيفي: " +
            (dup.name_ar || dup.id));
        }
      }
    }
  }
  if (collection === "employees") {
    // الفرع والمدير المباشر معرفات حقيقية؛ النصان القديمتان يُزامَنان منهما
    // حتى تبقى النطاقات والفلاتر النصية القائمة تعمل.
    if (row.branch_id) {
      const branch = await getRow("branches", String(row.branch_id));
      if (!branch || branch.deleted_at) throw new Error("الفرع المختار غير موجود");
      row.branch = branch.name || row.branch || "";
    }
    if (row.manager_id) {
      const managerId = String(row.manager_id);
      if (row.id && managerId === String(row.id)) {
        throw new Error("لا يمكن أن يكون الموظف مديرًا مباشرًا لنفسه");
      }
      const manager = await getEmployee(managerId);
      if (!manager || manager.deleted_at) throw new Error("المدير المباشر المختار غير موجود");
      const all = await select("employees", "select=id,manager_id&deleted_at=is.null");
      const managerOf = new Map(all.map((e) => [String(e.id), e.manager_id ? String(e.manager_id) : null]));
      if (row.id) managerOf.set(String(row.id), managerId);
      if (createsManagerCycle(String(row.id || ""), managerId, (id) => managerOf.get(id))) {
        throw new Error("هذا التعيين يصنع دائرة في الهيكلية: المدير المختار يتبع هذا الموظف أصلًا");
      }
      row.manager = manager.name_ar || row.manager || "";
    }
  }
  if (collection === "branches") {
    if (!row.name && !(before && !before.name)) throw new Error("اسم الفرع مطلوب");
    const hasLat = row.latitude !== "" && row.latitude !== null && row.latitude !== undefined;
    const hasLng = row.longitude !== "" && row.longitude !== null && row.longitude !== undefined;
    if (hasLat !== hasLng) throw new Error("أدخل خط العرض وخط الطول معًا أو اتركهما فارغين");
    if (hasLat && !validCoords(row.latitude, row.longitude)) {
      throw new Error("إحداثيات الفرع غير صحيحة");
    }
    const radius = Number(row.geofence_radius_m);
    if (row.geofence_radius_m !== "" && row.geofence_radius_m !== null &&
        row.geofence_radius_m !== undefined &&
        (!Number.isFinite(radius) || radius < 10 || radius > 5000)) {
      throw new Error("نطاق البصمة يجب أن يكون بين 10 و5000 متر");
    }
    for (const key of ["manager_employee_id", "hr_employee_id"]) {
      if (row[key]) {
        const emp = await getEmployee(row[key]);
        if (!emp || emp.deleted_at) throw new Error("الموظف المختار لقيادة الفرع غير موجود");
      }
    }
  }
  if (collection === "employee_requests" && row.request_type &&
      !REQUEST_TYPES.includes(String(row.request_type))) {
    throw new Error("نوع الطلب غير معروف");
  }
  if (collection === "approval_chains") {
    if (!row.request_type) throw new Error("نوع الطلب مطلوب لسلسلة الاعتماد");
    let steps = row.steps;
    if (typeof steps === "string") {
      try { steps = JSON.parse(steps); } catch { throw new Error("خطوات السلسلة غير صالحة"); }
    }
    if (!Array.isArray(steps)) throw new Error("خطوات السلسلة يجب أن تكون قائمة مرتبة");
    for (const st of steps) {
      if (!st || !STEP_TYPES.includes(st.type)) throw new Error("نوع خطوة اعتماد غير معروف");
      if (st.type === "specific") {
        if (!st.employee_id) throw new Error("خطوة المعتمد المحدد تحتاج اختيار موظف");
        const emp = await getEmployee(st.employee_id);
        if (!emp || emp.deleted_at) throw new Error("المعتمد المحدد غير موجود");
      }
    }
    row.steps = steps;
  }
  if (collection === "delegations") {
    if (!row.employee_id || !row.delegate_employee_id) {
      throw new Error("الموظف والبديل مطلوبان للتفويض");
    }
    if (String(row.employee_id) === String(row.delegate_employee_id)) {
      throw new Error("لا يمكن تفويض الموظف لنفسه");
    }
    const delegate = await getEmployee(row.delegate_employee_id);
    if (!delegate || delegate.deleted_at) throw new Error("البديل المختار غير موجود");
    if (row.from_date && row.to_date &&
        String(row.from_date).slice(0, 10) > String(row.to_date).slice(0, 10)) {
      throw new Error("تاريخ بداية التفويض بعد تاريخ نهايته");
    }
  }
  if (collection === "school_calendar") {
    if (!row.title && !(before && !before.title)) throw new Error("عنوان الحدث مطلوب");
    if (row.start_date && row.end_date &&
        String(row.start_date).slice(0, 10) > String(row.end_date).slice(0, 10)) {
      throw new Error("تاريخ بداية الحدث بعد تاريخ نهايته");
    }
  }
  if (collection === "teacher_schedule") {
    if (!row.employee_id) throw new Error("المعلم مطلوب في الجدول الدراسي");
    if (!row.weekday) throw new Error("يوم الأسبوع مطلوب في الجدول الدراسي");
    if (row.start_time && row.end_time &&
        String(row.start_time) >= String(row.end_time)) {
      throw new Error("وقت بداية الحصة يجب أن يكون قبل نهايتها");
    }
  }
  if (collection === "bonus_deductions") {
    if (!row.employee_id) throw new Error("الموظف مطلوب للمكافأة/الخصم");
    if (!["مكافأة", "خصم"].includes(String(row.kind || "مكافأة"))) {
      throw new Error("نوع الحركة مكافأة أو خصم فقط");
    }
    if (!(Number(row.amount) > 0)) throw new Error("مبلغ المكافأة/الخصم يجب أن يكون موجبًا");
    if (row.period && !/^\d{4}-\d{2}$/.test(String(row.period))) {
      throw new Error("شهر الاستحقاق بصيغة YYYY-MM");
    }
    if (before && before.status === "دخل المسير" &&
        (String(row.amount) !== String(before.amount) ||
         String(row.period || "") !== String(before.period || "") ||
         String(row.kind || "") !== String(before.kind || ""))) {
      throw new Error("حركة دخلت المسير لا تُعدل؛ أنشئ حركة تصحيحية");
    }
  }
  if (collection === "tasks") {
    if (!row.title && !(before && !before.title)) throw new Error("عنوان المهمة مطلوب");
    if (!row.employee_id) throw new Error("المسند إليه مطلوب للمهمة");
  }
  if (collection === "admin_decisions" && !row.title && !(before && !before.title)) {
    throw new Error("عنوان القرار الإداري مطلوب");
  }
  if (collection === "circulars") {
    if (!row.title && !(before && !before.title)) throw new Error("عنوان التعميم مطلوب");
    if (row.audience === "فرع" && !row.branch_id) {
      throw new Error("اختر الفرع الموجه إليه التعميم");
    }
    if (row.audience === "قسم" && !row.department) {
      throw new Error("اختر القسم الموجه إليه التعميم");
    }
  }
  if (collection === "leave_balance_adjustments") {
    if (!row.employee_id) throw new Error("الموظف مطلوب لتعديل الرصيد");
    if (!Number(row.year)) throw new Error("سنة تعديل الرصيد مطلوبة");
    if (!Number(row.days)) throw new Error("أيام تعديل الرصيد لا تكون صفرًا");
    if (!row.reason) throw new Error("سبب تعديل الرصيد مطلوب للتوثيق");
  }
  // إجازة متداخلة مع معتمدة، أو سنوية تتجاوز الرصيد المتبقي.
  const leaveSpan = collection === "leaves"
    ? { emp: row.employee_id, start: row.start_date, end: row.end_date,
        days: Number(row.days || 0), type: String(row.leave_type || "") }
    : collection === "employee_requests" && row.request_type === "إجازة"
    ? { emp: row.employee_id,
        start: (row.payload as Row)?.start_date,
        end: (row.payload as Row)?.end_date,
        days: Number((row.payload as Row)?.days || 0),
        type: String((row.payload as Row)?.leave_type || "") }
    : null;
  if (leaveSpan?.emp && leaveSpan.start && leaveSpan.end) {
    const approved = await select("leaves",
      `select=id,start_date,end_date,days,leave_type&employee_id=eq.${
        encodeURIComponent(String(leaveSpan.emp))}&status=eq.${
        encodeURIComponent("معتمد")}&deleted_at=is.null`);
    const s = String(leaveSpan.start).slice(0, 10),
      e = String(leaveSpan.end).slice(0, 10);
    if (approved.some((l) => String(l.id) !== String(row.id || "") &&
        String(l.start_date).slice(0, 10) <= e &&
        String(l.end_date).slice(0, 10) >= s)) {
      throw new Error("الإجازة متداخلة مع إجازة معتمدة أخرى لنفس الموظف");
    }
    if (leaveSpan.type === "سنوية" && leaveSpan.days > 0) {
      const year = Number(s.slice(0, 4));
      const [setting, adjustments] = await Promise.all([
        selectOne("settings",
          "select=value&key=eq.annual_leave_days&deleted_at=is.null"),
        select("leave_balance_adjustments",
          `select=days&employee_id=eq.${encodeURIComponent(String(leaveSpan.emp))}` +
          `&year=eq.${year}&deleted_at=is.null`),
      ]);
      const entitlement = Number(setting?.value || 21);
      const adj = adjustments.reduce((sum, a) => sum + Number(a.days || 0), 0);
      const used = approved
        .filter((l) => l.leave_type === "سنوية" &&
          String(l.start_date).slice(0, 4) === String(year) &&
          String(l.id) !== String(row.id || ""))
        .reduce((sum, l) => sum + Number(l.days || 0), 0);
      if (leaveSpan.days > entitlement + adj - used) {
        throw new Error(
          `أيام الإجازة السنوية تتجاوز الرصيد المتبقي (${entitlement + adj - used} يوم)`);
      }
    }
  }
  if (collection === "leave_balance_adjustments" && row.employee_id) {
    const year = Number(row.year);
    const [setting, adjustments, approved] = await Promise.all([
      selectOne("settings",
        "select=value&key=eq.annual_leave_days&deleted_at=is.null"),
      select("leave_balance_adjustments",
        `select=id,days&employee_id=eq.${encodeURIComponent(String(row.employee_id))}` +
        `&year=eq.${year}&deleted_at=is.null`),
      select("leaves",
        `select=days&employee_id=eq.${encodeURIComponent(String(row.employee_id))}` +
        `&leave_type=eq.${encodeURIComponent("سنوية")}&status=eq.${
        encodeURIComponent("معتمد")}&deleted_at=is.null`),
    ]);
    const entitlement = Number(setting?.value || 21);
    const adj = adjustments
      .filter((a) => String(a.id) !== String(row.id || ""))
      .reduce((sum, a) => sum + Number(a.days || 0), 0) + Number(row.days || 0);
    const used = approved.reduce((sum, l) => sum + Number(l.days || 0), 0);
    if (entitlement + adj - used < 0) {
      throw new Error("تعديل الرصيد يجعل رصيد الإجازة سالبًا");
    }
  }
  if (collection === "users" && !row.username) throw new Error("اسم المستخدم مطلوب");
  if (row.employee_id && collection !== "employees" &&
      !(before && String(before.employee_id) === String(row.employee_id))) {
    const emp = await getEmployee(row.employee_id);
    if (!emp || emp.deleted_at) throw new Error("العامل غير موجود");
  }
  Object.keys(row).forEach((k) => { if (/password|token|secret/i.test(k)) delete row[k]; });
}

function sanitizeClientRow(collection: string, row: Row, before: Row | null): Row {
  if (row.deleted_at) throw new Error("لا يمكن تعيين deleted_at من العميل، استخدم إجراء الحذف");
  const fields = TABLE_COLUMNS[COLLECTIONS[collection]] || [];
  const out: Row = {};
  fields.forEach((k) => {
    if (INTERNAL_FIELDS.has(k)) return;
    if (Object.prototype.hasOwnProperty.call(row, k)) {
      out[k] = row[k] === "" ? null : row[k];
    }
  });
  out.id = row.id || (before ? before.id : "");
  return out;
}

export async function saveCollection(user: HrUser, collection: string,
  input: Row): Promise<Row> {
  allowed(user, collection, input && input.id ? "update" : "create");
  if (collection === "users") {
    throw new Error("إدارة المستخدمين من قسم مديري النظام والصلاحيات فقط");
  }
  let row: Row = { ...(input || {}) };
  const table = COLLECTIONS[collection];
  const before = row.id ? await getRow(table, String(row.id)) : null;
  const revivePayroll = collection === "payroll" && before && before.deleted_at &&
    String(before.period || "") === String(row.period || "") &&
    String(before.employee_id || "") === String(row.employee_id || "");
  if (before && before.deleted_at && !revivePayroll) {
    throw new Error("هذا السجل محذوف، حدّث الصفحة");
  }
  if (user.role === "employee") {
    const own = String(user.employee_id || "");
    if (!own) throw new Error("الحساب غير مرتبط بموظف");
    if (collection === "mailbox") {
      if (before) {
        const myEmp = await getEmployee(own);
        if (!mailboxVisibleToEmployee(before, own, myEmp)) {
          throw new Error("هذه الرسالة ليست موجهة إليك");
        }
        const requested = row.status || before.status;
        if (requested !== before.status && requested !== "مقروءة") {
          throw new Error("لا يمكنك أرشفة هذه الرسالة أو تغيير حالتها");
        }
        const readers = String(before.read_by || "").split(",")
          .map((x) => x.trim()).filter(Boolean);
        if (!readers.includes(own)) readers.push(own);
        const personal = before.recipient_type === "employee" &&
          String(before.employee_id || "") === own;
        row = { ...before, status: personal ? "مقروءة" : before.status,
          read_by: readers.join(",") };
      } else {
        const emp = await getEmployee(own);
        row.sender_employee_id = own;
        row.sender_name = emp ? emp.name_ar : user.display_name;
        const rt = String(row.recipient_type || "hr");
        if (rt === "all") {
          throw new Error("الإرسال لجميع الموظفين متاح للإدارة وشؤون العاملين فقط");
        }
        if (!["employee", "department", "hr"].includes(rt)) {
          throw new Error("نوع مستلم الرسالة غير صالح");
        }
        row.recipient_type = rt;
        if (rt === "employee") {
          if (!row.employee_id || String(row.employee_id) === own) {
            throw new Error("اختر موظفًا مستلمًا غيرك");
          }
          if (!(await getEmployee(String(row.employee_id)))) {
            throw new Error("الموظف المستلم غير موجود");
          }
          row.department = "";
        } else if (rt === "department") {
          if (!String(row.department || "").trim()) throw new Error("اختر القسم المستلم");
          row.employee_id = "";
        } else {
          row.employee_id = "";
          row.department = emp ? emp.department : "";
        }
      }
    } else if (["employee_requests", "leaves"].includes(collection)) {
      if (before && String(before.employee_id) !== own) {
        throw new Error("لا يمكنك تعديل طلب موظف آخر");
      }
      row.employee_id = own;
    } else if (collection === "tasks") {
      if (!before || String(before.employee_id) !== own) {
        throw new Error("هذه المهمة ليست مسندة إليك");
      }
      const requested = String(row.status || before.status);
      if (!["جديدة", "قيد التنفيذ", "مكتملة"].includes(requested)) {
        throw new Error("حالة المهمة غير صالحة");
      }
      row = { ...before, status: requested };
    } else if (collection === "custody") {
      if (!before || String(before.employee_id) !== own) {
        throw new Error("العهدة ليست مسجلة باسمك");
      }
      row = { ...before,
        acknowledgment: row.acknowledgment || before.acknowledgment,
        acknowledged_at: row.acknowledged_at || new Date().toISOString() };
    } else {
      throw new Error("حساب الموظف لا يعدل هذا القسم");
    }
  }
  await validate(collection, row, before);
  const out = sanitizeClientRow(collection, row, before);
  if (!out.id) out.id = newId(collection.slice(0, 3));
  if (collection === "mailbox") {
    if (before) {
      out.sender_employee_id = before.sender_employee_id;
      out.sender_name = before.sender_name;
    } else if (user.role !== "employee") {
      out.sender_employee_id = user.employee_id || null;
      out.sender_name = user.display_name || user.username;
      const rt = String(out.recipient_type || "employee");
      if (!["employee", "department", "all", "hr"].includes(rt)) {
        throw new Error("نوع مستلم الرسالة غير صالح");
      }
      if (rt === "all" && !canBroadcastMail(user, effectivePerms(user))) {
        throw new Error("الإرسال لجميع الموظفين متاح للإدارة وشؤون العاملين أو من له صلاحية البريد فقط");
      }
      if (rt === "employee" && !out.employee_id) throw new Error("اختر الموظف المستلم");
      if (rt === "department" && !String(out.department || "").trim()) {
        throw new Error("اختر القسم المستلم");
      }
      out.recipient_type = rt;
    }
  }
  if (collection === "whatsapp") {
    out.sent_by = before ? (before.sent_by || user.username) : user.username;
    const sender = await selectOne("settings",
      "select=value&key=eq.whatsapp_sender_number&deleted_at=is.null");
    if (!sender || !/^\+9665\d{8}$/.test(String(sender.value || ""))) {
      throw new Error("لا يوجد رقم واتساب إرسال للشركة، لابد من إضافته أولًا من إعدادات الشركة قبل الإرسال");
    }
    if (!out.message) throw new Error("نص رسالة واتساب مطلوب");
  }
  if (collection === "settings") {
    const { isSensitiveSettingKey } = await import("./permissions.ts");
    if (isSensitiveSettingKey(out.key)) {
      throw new Error("لا تُحفظ مفاتيح حساسة (رمز/سر) في الإعدادات");
    }
    if (out.key === "whatsapp_sender_number" && out.value &&
        !/^\+9665\d{8}$/.test(String(out.value))) {
      throw new Error("رقم واتساب الإرسال يجب أن يكون جوالًا سعوديًا بصيغة +9665xxxxxxxx");
    }
    out.updated_by = user.username;
  }
  if (collection === "documents") {
    out.uploaded_by = before ? (before.uploaded_by || user.username) : user.username;
  }
  if (collection === "alerts") {
    out.resolved_at = out.status === "مكتمل"
      ? (before && before.status === "مكتمل" ? (before.resolved_at || new Date().toISOString())
        : new Date().toISOString())
      : (before ? (before.resolved_at || null) : null);
  }
  if (collection === "tasks") {
    out.assigned_by = before ? (before.assigned_by || user.username) : user.username;
    if (!before && user.employee_id) out.assigned_by_employee_id = user.employee_id;
    out.completed_at = out.status === "مكتملة"
      ? (before && before.status === "مكتملة"
        ? (before.completed_at || new Date().toISOString())
        : new Date().toISOString())
      : null;
  }
  if (collection === "leave_balance_adjustments") {
    out.created_by = before ? (before.created_by || user.username) : user.username;
  }
  if (collection === "bonus_deductions" && before && before.status === "دخل المسير") {
    out.status = "دخل المسير";
  }
  const isSelf = user.role === "employee" ||
    (!!user.employee_id && String(user.employee_id) === String(out.employee_id) &&
     user.role !== "admin");
  if (collection === "leaves" && isSelf) {
    out.manager_status = before ? before.manager_status : "قيد الإجراء";
    out.hr_status = before ? before.hr_status : "قيد الإجراء";
    out.status = before ? before.status : "قيد الإجراء";
    out.balance_before = before ? before.balance_before : null;
    out.paid_ratio = before ? before.paid_ratio : null;
    const leaveApproved = before && (before.status === "معتمد" ||
      before.manager_status === "معتمد" || before.hr_status === "معتمد");
    if (leaveApproved && substantiveChanged(collection, out, before)) {
      out.manager_status = "قيد الإجراء"; out.hr_status = "قيد الإجراء";
      out.status = "قيد الإجراء"; out.balance_before = null; out.paid_ratio = null;
    }
  }
  if (collection === "employee_requests" && isSelf) {
    out.response = before ? before.response : null;
    out.status = before ? before.status : "جديد";
    if (before && (before.status === "معتمد" || before.status === "مكتمل") &&
        substantiveChanged(collection, out, before)) out.status = "قيد الإجراء";
  }
  if (collection === "employee_requests") delete out.branch_id;
  await assertScopeForSave(user, collection, out, before);
  const nowIso = new Date().toISOString();
  let saved: Row;
  if (before) {
    saved = (await update(table, String(out.id),
      { ...out, deleted_at: revivePayroll ? null : before.deleted_at,
        updated_at: nowIso })) as Row;
  } else {
    saved = await insert(table, { ...out, created_at: nowIso, updated_at: nowIso });
  }
  if (collection === "employee_requests" &&
      (!before || substantiveChanged(collection, out, before))) {
    saved = await initRequestApprovals(saved);
  }
  await audit(user,
    revivePayroll ? "إحياء بعد حذف ناعم (إعادة توليد)" : (before ? "تعديل" : "إضافة"),
    collection, String(out.id),
    JSON.stringify(clean(out)).slice(0, 1000),
    before ? JSON.stringify(clean(before)).slice(0, 1000) : "");
  return clean(saved);
}

export async function deleteCollection(user: HrUser, collection: string,
  id: unknown): Promise<Row> {
  allowed(user, collection, "delete");
  if (collection === "users") {
    throw new Error("حذف المستخدمين من قسم مديري النظام والصلاحيات فقط");
  }
  const table = COLLECTIONS[collection];
  const row = await getRow(table, String(id || ""));
  if (!row || row.deleted_at) throw new Error("السجل غير موجود");
  if (collection === "bonus_deductions" && row.status === "دخل المسير") {
    throw new Error("حركة دخلت المسير لا تُحذف؛ أنشئ حركة تصحيحية");
  }
  await assertScopeForSave(user, collection, row, row);
  const fields = TABLE_COLUMNS[table] || [];
  if (fields.includes("deleted_at")) {
    await update(table, String(row.id),
      { deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  } else {
    throw new Error("هذا القسم لا يدعم الحذف");
  }
  if (collection === "employee_requests") {
    await updateWhere("approval_steps",
      `request_id=eq.${encodeURIComponent(String(row.id))}&deleted_at=is.null`,
      { deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  }
  await audit(user, "حذف ناعم", collection, String(row.id), "");
  return { done: true };
}
