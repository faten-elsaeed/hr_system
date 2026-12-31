// عقود الخادم بأشكال حرفية: يشغّل Code.gs المحلي (إن وجد بجانب المستودع)
// داخل محاكاة Apps Script بذاكرة، دون شيت حقيقي أو شبكة.
// Code.gs لا يُرفع إلى GitHub؛ عند غيابه تُتخطى هذه الاختبارات.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";

const codePath = new URL("../../hr_system/backend/Code.gs", import.meta.url).pathname;
const hasCode = fs.existsSync(codePath);

function makeServer() {
  class Sheet {
    constructor(name) { this.name = name; this.values = []; }
    getName() { return this.name; }
    getLastRow() { return this.values.length; }
    getLastColumn() { return Math.max(1, ...this.values.map(r => r.length)); }
    getRange(row, col, numRows = 1, numCols = 1) {
      const sheet = this;
      return {
        getValues() {
          const out = [];
          for (let i = 0; i < numRows; i++) {
            const line = [];
            for (let j = 0; j < numCols; j++) {
              const v = (sheet.values[row - 1 + i] || [])[col - 1 + j];
              line.push(v === undefined ? "" : v);
            }
            out.push(line);
          }
          return out;
        },
        setValues(vals) {
          vals.forEach((line, i) => {
            while (sheet.values.length < row + i) sheet.values.push([]);
            line.forEach((v, j) => { sheet.values[row - 1 + i][col - 1 + j] = v; });
          });
          return this;
        },
        setValue(v) { return this.setValues([[v]]); },
        setFontWeight() { return this; },
        setBackground() { return this; },
        setFontColor() { return this; }
      };
    }
    appendRow(row) { this.values.push([...row]); }
    setFrozenRows() {}
  }
  const sheets = new Map();
  const spreadsheet = {
    getSheetByName: name => sheets.get(name) || null,
    insertSheet: name => { const s = new Sheet(name); sheets.set(name, s); return s; },
    getSheets: () => [...sheets.values()],
    getId: () => "fake-sheet-id"
  };
  let uuidCounter = 0;
  const props = new Map();
  const sandbox = {
    console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      getUi: () => ({ createMenu: () => ({ addItem() { return this; }, addToUi() {} }), alert() {}, prompt: () => ({ getSelectedButton: () => 0, getResponseText: () => "" }), ButtonSet: { OK_CANCEL: 1 }, Button: { OK: 1 } })
    },
    Utilities: {
      formatDate(date, tz, fmt) {
        const pad = n => String(n).padStart(2, "0");
        const d = new Date(date);
        const base = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
        if (fmt.includes("HH:mm:ss")) return base + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
        if (fmt.includes("HHmm")) return base + "-" + pad(d.getHours()) + pad(d.getMinutes());
        return base;
      },
      getUuid() {
        uuidCounter++;
        return (uuidCounter.toString(16).padStart(8, "0")) + "-0000-4000-8000-" + uuidCounter.toString(16).padStart(12, "0");
      },
      computeDigest: (algo, str) => [...crypto.createHash("sha256").update(String(str)).digest()],
      base64Encode: bytes => Buffer.from(bytes).toString("base64"),
      DigestAlgorithm: { SHA_256: "SHA_256" }
    },
    ContentService: {
      createTextOutput: text => ({ text, setMimeType() { return this; } }),
      MimeType: { JSON: "JSON" }
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    MimeType: { PLAIN_TEXT: "text/plain" },
    DriveApp: (() => {
      const folders = new Map();
      const makeFile = (name, content) => ({
        _name: name, _content: content, _trashed: false,
        getName() { return this._name; }, getId() { return "file-" + this._name; },
        getSize() { return Buffer.byteLength(this._content); },
        getBlob() { const c = this._content; return { getDataAsString: () => c }; },
        setTrashed(v) { this._trashed = v; }, isTrashed() { return this._trashed; }
      });
      const makeFolder = name => ({
        _name: name, files: [],
        getName() { return this._name; }, getId() { return "folder-" + this._name; }, isTrashed() { return false; },
        createFile(n, c) { const f = makeFile(n, c); this.files.push(f); return f; },
        getFiles() { const arr = this.files.filter(f => !f._trashed); let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; }
      });
      return {
        _folders: folders,
        getFoldersByName(name) { const arr = folders.has(name) ? [folders.get(name)] : []; let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; },
        createFolder(name) { const f = makeFolder(name); folders.set(name, f); return f; },
        getFolderById(id) { for (const f of folders.values()) if (f.getId() === id) return f; throw new Error("no folder"); }
      };
    })(),
    ScriptApp: (() => {
      const triggers = [];
      return {
        _triggers: triggers,
        getProjectTriggers: () => triggers,
        newTrigger(handler) {
          const t = { getHandlerFunction: () => handler };
          const chain = { timeBased: () => chain, everyDays: () => chain, atHour: () => chain, nearMinute: () => chain, inTimezone: () => chain, create: () => { triggers.push(t); return t; } };
          return chain;
        }
      };
    })(),
    MailApp: (() => {
      const sent = [];
      return { _sent: sent, sendEmail(to, subject, body) { sent.push({ to, subject, body }); }, getRemainingDailyQuota: () => 100 };
    })(),
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => props.has(k) ? props.get(k) : null,
        setProperty: (k, v) => props.set(k, String(v)),
        deleteProperty: k => props.delete(k),
        getProperties: () => Object.fromEntries(props)
      })
    }
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(codePath, "utf8"), ctx, { filename: "Code.gs" });
  const call = expr => vm.runInContext(expr, ctx);
  const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return { ctx, call, post, sheets };
}

function seed(server) {
  const { ctx, call } = server;
  call("setupSystem()");
  // موظفون: e1 كامل، e2 مكرر جوال بصيغة أخرى وأقل اكتمالًا، e3 نشط بلا حساب
  const emp = (id, extra) => ctx.appendRow("employees", {
    id, employee_no: "E" + id.slice(1), name_ar: "موظف " + id, nationality: "سعودي", is_saudi: "نعم",
    mobile: "0512345678", email: id + "@example.com", branch: "المدينة المنورة", department: "الإدارة",
    job: "موظف", hire_date: "2020-01-01", employment_status: "نشط", basic_salary: 8000,
    housing: 2000, transport: 800, other_allowances: 0, iban_last4: "1234",
    created_at: "2026-01-01 00:00:00", updated_at: "2026-01-01 00:00:00", deleted_at: "", ...extra
  });
  emp("e1", { national_id: "1011111111" });
  emp("e2", { name_ar: "نسخة", mobile: "+966512345678", email: "", job: "", basic_salary: "" });
  emp("e3", { mobile: "0599999999", national_id: "1033333333" });
  // إعدادات: عامة + IP بصمة + رمز حساس لا يجب أن يخرج لأي دور
  const setting = (id, key, value) => ctx.appendRow("settings", { id, key, value, effective_from: "2026-01-01", description: "", updated_by: "", updated_at: "", deleted_at: "" });
  // setupSystem بذر whatsapp_sender_number فارغًا (set1) ونسب GOSI؛ نحدّث ولا نكرر
  ctx.upsertRow("settings", { id: "set1", key: "whatsapp_sender_number", value: "+966512345678", effective_from: "2026-01-01", description: "", updated_by: "", updated_at: "", deleted_at: "" });
  setting("s2", "hr_contacts", "شؤون العاملين: 0512345678");
  setting("s4", "fingerprint_ip", "192.168.1.201");
  setting("s5", "fingerprint_agent_token", "fp_secret_value");
  // مستخدمون
  ctx.createOrResetUser("admin", "secret1", "admin", "مدير النظام");
  ctx.createOrResetUser("hr1", "secret1", "hr", "شؤون العاملين");
  ctx.createOrResetUser("pay1", "secret1", "payroll", "الرواتب");
  ctx.createOrResetUser("mgr1", "secret1", "manager", "مدير قسم");
  ctx.createOrResetUser("view1", "secret1", "viewer", "مشاهد");
  // حساب موظف قديم بصلاحيات "{}" كما كان يولّدها الخادم
  const salt = ctx.Utilities ? "salt1" : "salt1";
  ctx.appendRow("users", {
    id: "u_emp1", username: "E1", display_name: "موظف e1", employee_id: "e1",
    password_hash: call(`hashPassword("123456","${salt}")`), password_salt: salt,
    role: "employee", branch_scope: "الكل", department_scope: "الكل", permissions: "{}",
    status: "نشط", last_login_at: "", failed_attempts: 0, locked_until: "",
    created_at: "", updated_at: "", deleted_at: ""
  });
  const login = (username, password = "secret1") => {
    const out = server.post({ action: "login", username, password });
    assert.ok(out.ok, JSON.stringify(out));
    return out.data;
  };
  return { login };
}

test("عقود خادم: حسابات ومكررون وcollections وإعدادات وحقول مسموحة", { skip: !hasCode && "Code.gs المحلي غير موجود" }, () => {
  const server = makeServer();
  const { login } = seed(server);
  const admin = login("admin");

  // login بلا بيانات (data:{}) وشكل المستخدم كما تتوقعه الواجهتان
  assert.deepEqual(admin.data, {});
  assert.equal(admin.user.role, "admin");

  // موظف permissions="{}" يدخل وصلاحياته في الرد افتراضية لا فارغة
  const empLogin = login("E1", "123456");
  const empPerms = JSON.parse(empLogin.user.permissions);
  assert.equal(empPerms.my_account, "view");
  assert.equal(empPerms.mailbox, "view");

  // توليد حسابات: user_id وname كما تتوقع الواجهة + صلاحيات مخزنة غير فارغة
  const gen = server.post({ action: "generateEmployeeAccounts", token: admin.token });
  assert.ok(gen.ok, JSON.stringify(gen));
  assert.ok(gen.data.created.length >= 1);
  for (const c of gen.data.created) {
    assert.ok(c.user_id, "user_id");
    assert.ok(c.name, "name");
    assert.ok(c.pin, "pin");
    assert.ok(c.username, "username");
  }
  const users = server.call("readRows('users')");
  const generated = users.find(u => u.id === gen.data.created[0].user_id);
  assert.notEqual(generated.permissions, "{}");
  assert.equal(JSON.parse(generated.permissions).my_account, "view");

  // resetEmployeePin يعمل بالاسم الذي ترسله الواجهة، والقديم يبقى يعمل
  const reset = server.post({ action: "resetEmployeePin", token: admin.token, id: "u_emp1" });
  assert.ok(reset.ok, JSON.stringify(reset));
  assert.match(String(reset.data.pin), /^\d{6}$/);
  assert.equal(reset.data.user_id, "u_emp1");
  const resetOld = server.post({ action: "resetEmployeeAccount", token: admin.token, id: "u_emp1" });
  assert.ok(resetOld.ok, JSON.stringify(resetOld));

  // مكررون: reasons وkeeper_id والأكمل أولًا
  const dup = server.post({ action: "duplicateEmployees", token: admin.token });
  assert.ok(dup.ok, JSON.stringify(dup));
  assert.equal(dup.data.groups.length, 1);
  const g = dup.data.groups[0];
  assert.ok(g.reasons.includes("رقم الجوال"), JSON.stringify(g.reasons));
  assert.equal(g.keeper_id, "e1");
  assert.equal(g.employees[0].id, "e1");
  assert.equal(typeof g.employees[0].completeness, "number");

  // collections بمجموعة مجهولة: تُتخطى ويُبلَّغ عنها والدفعة تنجح
  const cols = server.post({ action: "collections", token: admin.token, collections: ["employees", "bogus_xyz", "settings"], with_counts: true });
  assert.ok(cols.ok, JSON.stringify(cols));
  assert.ok(Array.isArray(cols.data.data.employees));
  assert.deepEqual(cols.data.unknown_collections, ["bogus_xyz"]);
  assert.deepEqual(cols.data.denied_collections, []);

  // عقد pagination: صفحة واحدة + meta، والإجمالي في counts، وبلا معامل يرجع الكل.
  const totalEmps = cols.data.data.employees.length;
  const paged = server.post({ action: "collections", token: admin.token, collections: ["employees"], pagination: { employees: { page: 2, page_size: 1 } } });
  assert.ok(paged.ok, JSON.stringify(paged));
  assert.equal(paged.data.data.employees.length, Math.min(1, Math.max(0, totalEmps - 1)));
  assert.equal(paged.data.pagination.employees.page, Math.min(2, Math.max(1, totalEmps)));
  assert.equal(paged.data.pagination.employees.total, totalEmps);
  assert.equal(paged.data.pagination.employees.server_paged, true);
  assert.equal(paged.data.counts.employees, totalEmps);
  const clamped = server.post({ action: "collections", token: admin.token, collections: ["employees"], pagination: { employees: { page: 999, page_size: 9999 } } });
  assert.equal(clamped.data.pagination.employees.page_size, 200);
  assert.equal(clamped.data.pagination.employees.page, 1);

  // استعلام خادمي كامل: بحث وفلترة وترتيب وإسقاط حقول وملخص لوحة
  const queried = server.post({ action: "collections", token: admin.token, collections: ["employees"],
    queries: { employees: { page: 1, page_size: 25, search: "E1", filters: { status: "نشط" }, sort: { field: "name_ar", dir: "desc" } } } });
  assert.ok(queried.ok, JSON.stringify(queried));
  assert.ok(queried.data.data.employees.every(e => JSON.stringify(e).includes("E1")));
  assert.ok(queried.data.pagination.employees.facets.status.length >= 1);
  const lookup = server.post({ action: "collections", token: admin.token, collections: ["employees"],
    queries: { employees: { export_all: true, fields: ["name_ar"] } } });
  assert.ok(lookup.data.data.employees.every(e => Object.keys(e).sort().join(",") === "id,name_ar"));
  const summary = server.post({ action: "collections", token: admin.token, collections: [], summary: true, with_counts: true });
  assert.ok(summary.ok && typeof summary.data.summary.employees_active === "number");
  assert.equal(summary.data.server_version, "hr-error-monitoring-2026-12-31");

  // إعدادات مفلترة: موظف/HR/رواتب/مدير/مشاهد يرون العامة فقط،
  // والمدير يرى IP البصمة، ورمز البصمة لا يخرج لأي دور.
  const settingKeys = token => {
    const out = server.post({ action: "collections", token, collections: ["settings"] });
    assert.ok(out.ok, JSON.stringify(out));
    return out.data.data.settings.map(s => s.key);
  };
  for (const username of ["hr1", "pay1", "mgr1", "view1"]) {
    const keys = settingKeys(login(username).token);
    assert.ok(keys.includes("whatsapp_sender_number"), username + " sender");
    assert.ok(keys.includes("gosi_saudi_employee_rate"), username + " rates");
    assert.ok(!keys.includes("fingerprint_ip"), username + " no fp ip");
    assert.ok(!keys.includes("fingerprint_agent_token"), username + " no token");
  }
  const empSession = login("E1", String(resetOld.data.pin));
  // الرقم مؤقت: تغييره أولًا كما في الاستخدام الحقيقي ثم قراءة الإعدادات
  const changed = server.post({ action: "changePassword", token: empSession.token, currentPassword: String(resetOld.data.pin), newPassword: "654321" });
  assert.ok(changed.ok, JSON.stringify(changed));
  const empKeys = settingKeys(empSession.token);
  assert.ok(empKeys.includes("hr_contacts"));
  assert.ok(!empKeys.includes("fingerprint_ip"));
  assert.ok(!empKeys.includes("fingerprint_agent_token"));
  const adminKeys = settingKeys(admin.token);
  assert.ok(adminKeys.includes("fingerprint_ip"));
  assert.ok(!adminKeys.includes("fingerprint_agent_token"));

  // bootstrapLite للموظف: إعدادات مفلترة أيضًا
  const lite = server.post({ action: "bootstrapLite", token: login("hr1").token });
  assert.ok(lite.ok);
  assert.ok(!lite.data.settings.some(s => s.key === "fingerprint_ip"));

  // مجموعة بلا صلاحية تُبلَّغ denied ولا تسقط الدفعة
  const denied = server.post({ action: "collections", token: login("view1").token, collections: ["employees", "payroll"] });
  assert.ok(denied.ok);
  assert.deepEqual(denied.data.denied_collections, ["payroll"]);
  assert.ok(Array.isArray(denied.data.data.employees));
});

test("عقود خادم: حفظ بحقول مسموحة وهوية مرسل واعتماد إجازة", { skip: !hasCode && "Code.gs المحلي غير موجود" }, () => {
  const server = makeServer();
  const { login } = seed(server);
  const admin = login("admin");
  const hr = login("hr1");

  // حمولة نموذج واجهة حرفية: انتشار سجل كامل مع deleted_at فارغ وحقول زائدة
  const saveEmp = server.post({
    action: "save", token: admin.token, collection: "employees",
    row: {
      id: "e1", employee_no: "E1", name_ar: "موظف e1", national_id: "1011111111",
      mobile: "0512345678", department: "المالية", employment_status: "نشط",
      basic_salary: 9000, device_user_id: "42", deleted_at: "",
      created_at: "1999-01-01 00:00:00", evil_field: "x", password_hash: "مزيف"
    }
  });
  assert.ok(saveEmp.ok, JSON.stringify(saveEmp));
  assert.equal(saveEmp.data.department, "المالية");
  assert.equal(saveEmp.data.device_user_id, "42");
  assert.equal(saveEmp.data.evil_field, undefined);
  assert.equal(saveEmp.data.password_hash, undefined);
  assert.equal(saveEmp.data.created_at, "2026-01-01 00:00:00"); // لا يُغيَّر من العميل

  // deleted_at بقيمة من العميل يُرفض
  const badDelete = server.post({
    action: "save", token: admin.token, collection: "employees",
    row: { id: "e3", name_ar: "موظف e3", deleted_at: "2026-12-31 00:00:00" }
  });
  assert.equal(badDelete.ok, false);
  assert.match(badDelete.error, /deleted_at/);

  // استيراد بأعمدة زائدة لا ينكسر وتُحذف الزيادة
  const imported = server.post({
    action: "save", token: admin.token, collection: "contracts",
    row: { id: "c1", employee_id: "e1", contract_type: "محدد المدة", start_date: "2026-01-01", end_date: "2027-01-01", status: "نشط", "عمود زائد": "قيمة", _row: 5 }
  });
  assert.ok(imported.ok, JSON.stringify(imported));
  assert.equal(imported.data["عمود زائد"], undefined);
  assert.equal(imported.data._row, undefined);

  // موظف يعتمد إجازته بنفسه: حقول الاعتماد تُحفظ خادميًا
  const emp = login("E1", "123456");
  const leave = server.post({
    action: "save", token: emp.token, collection: "leaves",
    row: {
      id: "lv1", employee_id: "e1", leave_type: "سنوية", start_date: "2027-01-01", end_date: "2027-01-05",
      days: 5, balance_before: 99, paid_ratio: 100,
      manager_status: "معتمد", hr_status: "معتمد", status: "معتمد", reason: "سفر"
    }
  });
  assert.ok(leave.ok, JSON.stringify(leave));
  assert.equal(leave.data.manager_status, "قيد الإجراء");
  assert.equal(leave.data.hr_status, "قيد الإجراء");
  assert.equal(leave.data.status, "قيد الإجراء");
  assert.equal(leave.data.paid_ratio, "");
  // HR يعتمد فعلًا
  const approved = server.post({
    action: "save", token: hr.token, collection: "leaves",
    row: { ...leave.data, manager_status: "معتمد", hr_status: "معتمد", status: "معتمد", paid_ratio: 100 }
  });
  assert.ok(approved.ok, JSON.stringify(approved));
  assert.equal(approved.data.status, "معتمد");
  // حفظ بلا تغيير جوهري (محاولة تغيير الحالة فقط): الاعتماد يبقى
  const untouched = server.post({
    action: "save", token: emp.token, collection: "leaves",
    row: { ...approved.data, status: "مرفوض" }
  });
  assert.ok(untouched.ok, JSON.stringify(untouched));
  assert.equal(untouched.data.status, "معتمد");
  // الموظف يحرر السبب (جوهري) بعد الاعتماد: يعود لقيد الإجراء
  // بدل بقاء معتمد بمحتوى مختلف، وأرقام الاعتماد تُمسح.
  const edited = server.post({
    action: "save", token: emp.token, collection: "leaves",
    row: { ...approved.data, reason: "سفر عائلي", status: "مرفوض" }
  });
  assert.ok(edited.ok, JSON.stringify(edited));
  assert.equal(edited.data.status, "قيد الإجراء");
  assert.equal(edited.data.manager_status, "قيد الإجراء");
  assert.equal(edited.data.hr_status, "قيد الإجراء");
  assert.equal(edited.data.paid_ratio, "");
  assert.equal(edited.data.reason, "سفر عائلي");

  // هوية مرسل البريد من الجلسة لا من الحمولة، وتُحفظ عند التعليم كمقروءة
  const mail = server.post({
    action: "save", token: hr.token, collection: "mailbox",
    row: {
      id: "m1", sender_employee_id: "e1", sender_name: "اسم مزيف", recipient_type: "employee",
      employee_id: "e1", department: "الإدارة", subject: "تنبيه", body: "نص",
      attachment_name: "", attachment_url: "", parent_id: "", read_by: "",
      status: "جديدة", created_at: "2026-12-31"
    }
  });
  assert.ok(mail.ok, JSON.stringify(mail));
  assert.equal(mail.data.sender_name, "شؤون العاملين");
  assert.equal(mail.data.sender_employee_id, "");
  const read = server.post({
    action: "save", token: emp.token, collection: "mailbox",
    row: { ...mail.data, status: "مقروءة", read_by: "e1" }
  });
  assert.ok(read.ok, JSON.stringify(read));
  assert.equal(read.data.sender_name, "شؤون العاملين");
  assert.equal(read.data.status, "مقروءة");

  // واتساب: sent_by من الجلسة
  const wa = server.post({
    action: "save", token: hr.token, collection: "whatsapp",
    row: { id: "wa1", employee_id: "e1", template: "تنبيه", recipient_name: "موظف e1", mobile: "+966512345678", message: "مرحبا", status: "أُرسل يدويًا", sent_by: "مزيف", created_at: "2026-12-31" }
  });
  assert.ok(wa.ok, JSON.stringify(wa));
  assert.equal(wa.data.sent_by, "hr1");

  // إعداد حساس لا يُحفظ في settings حتى من المدير
  const badSetting = server.post({
    action: "save", token: admin.token, collection: "settings",
    row: { id: "sx", key: "fingerprint_agent_token", value: "fp_x", effective_from: "2026-01-01", description: "" }
  });
  assert.equal(badSetting.ok, false);
});

test("عقود خادم: بريد موظف رؤية وتعليم بلا تغيير حالة جماعية", { skip: !hasCode && "Code.gs المحلي غير موجود" }, () => {
  const server = makeServer();
  const { login } = seed(server);
  const hr = login("hr1");
  const emp = login("E1", "123456"); // e1، قسمه الإدارة
  const mail = (id, extra) => {
    const out = server.post({
      action: "save", token: hr.token, collection: "mailbox",
      row: {
        id, recipient_type: "employee", employee_id: "e1", department: "الإدارة",
        subject: "موضوع " + id, body: "نص", attachment_name: "", attachment_url: "",
        parent_id: "", read_by: "", status: "جديدة", ...extra
      }
    });
    assert.ok(out.ok, JSON.stringify(out));
    return out.data;
  };
  const mine = mail("m_mine");
  const other = mail("m_other", { employee_id: "e3" });
  const all = mail("m_all", { recipient_type: "all", employee_id: "" });
  const deptMine = mail("m_dept", { recipient_type: "department", employee_id: "", department: "الإدارة" });
  const deptOther = mail("m_dept_other", { recipient_type: "department", employee_id: "", department: "المالية" });
  const mark = (row, status, read_by) => server.post({
    action: "save", token: emp.token, collection: "mailbox",
    row: { ...row, status, read_by: read_by ?? row.read_by }
  });

  // رسائل غيره وقسم آخر: تعليم أو أرشفة مرفوضان
  assert.equal(mark(other, "مقروءة").ok, false);
  assert.equal(mark(other, "مؤرشفة").ok, false);
  assert.equal(mark(deptOther, "مقروءة").ok, false);
  assert.equal(mark(deptOther, "مؤرشفة").ok, false);

  // الكل/القسم: التعليم يضيفه لقائمة القرّاء فقط والحالة الجماعية تبقى،
  // وread_by من الحمولة لا يمحو ولا يزوّر قرّاء آخرين ولا يتكرر.
  const readAll = mark(all, "مقروءة", "e3,مزيف");
  assert.ok(readAll.ok, JSON.stringify(readAll));
  assert.equal(readAll.data.status, "جديدة");
  assert.equal(readAll.data.read_by, "e1");
  const readAllAgain = mark(readAll.data, "مقروءة", "");
  assert.ok(readAllAgain.ok, JSON.stringify(readAllAgain));
  assert.equal(readAllAgain.data.read_by, "e1");
  const readDept = mark(deptMine, "مقروءة");
  assert.ok(readDept.ok, JSON.stringify(readDept));
  assert.equal(readDept.data.status, "جديدة");
  assert.equal(readDept.data.read_by, "e1");
  // أرشفة الجماعية من الموظف مرفوضة والحالة لا تتغير
  assert.equal(mark(all, "مؤرشفة").ok, false);
  assert.equal(mark(deptMine, "مؤرشفة").ok, false);

  // الموجهة إليه شخصيًا: التعليم يغيّر حالتها، والأرشفة ليست له
  const readMine = mark(mine, "مقروءة");
  assert.ok(readMine.ok, JSON.stringify(readMine));
  assert.equal(readMine.data.status, "مقروءة");
  assert.equal(readMine.data.read_by, "e1");
  assert.equal(mark(readMine.data, "مؤرشفة").ok, false);

  // صادره لشؤون العاملين: التعليم لا يغيّر حالة وارد الإدارة
  const sent = server.post({
    action: "save", token: emp.token, collection: "mailbox",
    row: { id: "m_sent", subject: "طلب", body: "نص", status: "جديدة", read_by: "" }
  });
  assert.ok(sent.ok, JSON.stringify(sent));
  assert.equal(sent.data.recipient_type, "hr");
  const readSent = mark(sent.data, "مقروءة");
  assert.ok(readSent.ok, JSON.stringify(readSent));
  assert.equal(readSent.data.status, "جديدة");
  assert.equal(readSent.data.read_by, "e1");
  assert.equal(mark(sent.data, "مؤرشفة").ok, false);

  // الإدارة ما زالت تؤرشف الجماعية
  const archived = server.post({
    action: "save", token: hr.token, collection: "mailbox",
    row: { ...readAll.data, status: "مؤرشفة" }
  });
  assert.ok(archived.ok, JSON.stringify(archived));
  assert.equal(archived.data.status, "مؤرشفة");
});

test("عقود خادم: طلب معتمد يتغير محتواه من صاحبه فيعود لقيد الإجراء", { skip: !hasCode && "Code.gs المحلي غير موجود" }, () => {
  const server = makeServer();
  const { login } = seed(server);
  const hr = login("hr1");
  const emp = login("E1", "123456");
  const created = server.post({
    action: "save", token: emp.token, collection: "employee_requests",
    row: {
      id: "req1", employee_id: "e1", request_type: "مستند", title: "شهادة",
      details: "شهادة راتب", attachment_url: "", response: "مزيف", status: "معتمد"
    }
  });
  assert.ok(created.ok, JSON.stringify(created));
  assert.equal(created.data.status, "جديد");
  assert.equal(created.data.response, "");
  const approved = server.post({
    action: "save", token: hr.token, collection: "employee_requests",
    row: { ...created.data, status: "معتمد", response: "تم الاعتماد" }
  });
  assert.ok(approved.ok, JSON.stringify(approved));
  // بلا تغيير جوهري يبقى معتمدًا ولو حاول تغيير الحالة
  const untouched = server.post({
    action: "save", token: emp.token, collection: "employee_requests",
    row: { ...approved.data, status: "مكتمل" }
  });
  assert.ok(untouched.ok, JSON.stringify(untouched));
  assert.equal(untouched.data.status, "معتمد");
  // تغيير التفاصيل يعيده لقيد الإجراء ورد الإدارة يبقى
  const edited = server.post({
    action: "save", token: emp.token, collection: "employee_requests",
    row: { ...approved.data, details: "شهادة راتب وتعريف" }
  });
  assert.ok(edited.ok, JSON.stringify(edited));
  assert.equal(edited.data.status, "قيد الإجراء");
  assert.equal(edited.data.response, "تم الاعتماد");
  // إعادة اعتماد ثم تغيير المرفق يعيده أيضًا
  const reapproved = server.post({
    action: "save", token: hr.token, collection: "employee_requests",
    row: { ...edited.data, status: "مكتمل" }
  });
  assert.ok(reapproved.ok, JSON.stringify(reapproved));
  const edited2 = server.post({
    action: "save", token: emp.token, collection: "employee_requests",
    row: { ...reapproved.data, attachment_url: "https://example.com/a.pdf" }
  });
  assert.ok(edited2.ok, JSON.stringify(edited2));
  assert.equal(edited2.data.status, "قيد الإجراء");
});

test("عقود خادم: رواتب توليد ثم حذف ثم إعادة توليد تحيي نفس المعرف", { skip: !hasCode && "Code.gs المحلي غير موجود" }, () => {
  const server = makeServer();
  const { login } = seed(server);
  const pay = login("pay1");
  const row = basic => ({
    id: "pay_2026-12_e1", period: "2026-12", employee_id: "e1",
    basic, housing: 2000, transport: 800, other_allowances: 0,
    overtime_amount: 0, bonus: 0, absence_deduction: 0, gosi_employee: 0,
    loan_deduction: 0, other_deductions: 0, gross: basic + 2800,
    net: basic + 2800, iban_last4: "1234", wps_status: "جاهز للرفع", status: "مسودة"
  });
  const gen1 = server.post({ action: "save", token: pay.token, collection: "payroll", row: row(8000) });
  assert.ok(gen1.ok, JSON.stringify(gen1));
  const del = server.post({ action: "delete", token: pay.token, collection: "payroll", id: "pay_2026-12_e1" });
  assert.ok(del.ok, JSON.stringify(del));
  // إعادة التوليد بنفس المعرف الثابت: إحياء لا فشل ولا مكرر
  const gen2 = server.post({ action: "save", token: pay.token, collection: "payroll", row: row(9000) });
  assert.ok(gen2.ok, JSON.stringify(gen2));
  assert.equal(gen2.data.id, "pay_2026-12_e1");
  assert.equal(gen2.data.basic, 9000);
  assert.ok(!gen2.data.deleted_at);
  const stored = server.call("readRows('payroll_items', true)").filter(r => r.id === "pay_2026-12_e1");
  assert.equal(stored.length, 1);
  assert.ok(!stored[0].deleted_at);
  const visible = server.post({ action: "collections", token: pay.token, collections: ["payroll"] });
  assert.ok(visible.ok, JSON.stringify(visible));
  assert.equal(visible.data.data.payroll.filter(r => r.id === "pay_2026-12_e1").length, 1);
  // حذف ثانٍ ثم إحياء بفترة/موظف مختلفين مرفوض
  assert.ok(server.post({ action: "delete", token: pay.token, collection: "payroll", id: "pay_2026-12_e1" }).ok);
  const mismatch = server.post({
    action: "save", token: pay.token, collection: "payroll",
    row: { ...row(9000), period: "2026-11" }
  });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.error, /محذوف/);
  // مجموعة أخرى محذوفة لا تُحيا بحفظ قديم
  const hr = login("hr1");
  const contract = { id: "c_del", employee_id: "e1", contract_type: "محدد المدة", status: "نشط" };
  assert.ok(server.post({ action: "save", token: hr.token, collection: "contracts", row: contract }).ok);
  assert.ok(server.post({ action: "delete", token: hr.token, collection: "contracts", id: "c_del" }).ok);
  const resurrect = server.post({ action: "save", token: hr.token, collection: "contracts", row: contract });
  assert.equal(resurrect.ok, false);
  assert.match(resurrect.error, /محذوف/);
});

test("عقود خادم: إعدادات عامة لصلاحيات reports/my_account المخصصة", { skip: !hasCode && "Code.gs المحلي غير موجود" }, () => {
  const server = makeServer();
  const { login } = seed(server);
  const admin = login("admin");
  const makeUser = (username, permissions) => {
    const out = server.post({
      action: "saveUser", token: admin.token,
      row: {
        id: "", username, display_name: username, role: "hr", employee_id: "",
        branch_scope: "الكل", department_scope: "الكل",
        permissions: JSON.stringify(permissions), status: "نشط", password: "secret1"
      }
    });
    assert.ok(out.ok, JSON.stringify(out));
    return login(username).token;
  };
  const settingKeys = token => {
    const out = server.post({ action: "collections", token, collections: ["settings"] });
    assert.ok(out.ok, JSON.stringify(out));
    return out.data;
  };
  for (const [username, perms] of [
    ["rep1", { reports: "view" }],
    ["my1", { my_account: "view" }],
    ["wa1u", { whatsapp: "view" }]
  ]) {
    const data = settingKeys(makeUser(username, perms));
    const keys = data.data.settings.map(s => s.key);
    assert.ok(keys.includes("whatsapp_sender_number"), username);
    assert.ok(keys.includes("hr_contacts"), username);
    assert.ok(keys.includes("gosi_saudi_employee_rate"), username);
    assert.ok(!keys.includes("fingerprint_ip"), username);
    assert.ok(!keys.includes("fingerprint_agent_token"), username);
  }
  // بلا أي قسم يحتاجها: settings ممنوعة
  const none = settingKeys(makeUser("none1", { employees: "view" }));
  assert.deepEqual(none.denied_collections, ["settings"]);
  // reports/my_account يبقيان في الصلاحيات المخزنة بعد الحفظ
  const stored = server.call("readRows('users')");
  assert.equal(JSON.parse(stored.find(u => u.username === "rep1").permissions).reports, "view");
  assert.equal(JSON.parse(stored.find(u => u.username === "my1").permissions).my_account, "view");
});


test("نسخ احتياطي مجدول: Drive بلا أسرار + احتفاظ + مشغّل + حالة", { skip: !hasCode && "Code.gs المحلي غير موجود" }, () => {
  const server = makeServer();
  const { login } = seed(server);
  const admin = login("admin");
  const hr = login("hr1");

  // غير المدير مرفوض
  assert.equal(server.post({ action: "adminBackupNow", token: hr.token }).ok, false);
  assert.equal(server.post({ action: "adminBackupStatus", token: hr.token }).ok, false);

  // نسخ فوري على Drive
  const out = server.post({ action: "adminBackupNow", token: admin.token });
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(out.data.backup.status, "ناجحة");
  assert.ok(out.data.backup.total_rows > 0);
  assert.ok(out.data.backup.size_bytes > 0);
  assert.match(out.data.backup.file_name, /^HR-backup-\d{4}-\d{2}-\d{2}-\d{4}-manual\.json$/);

  // محتوى الملف: بلا sessions وبلا أعمدة أسرار وقيم إعدادات حساسة محجوبة
  const folder = server.ctx.DriveApp._folders.get("HR - نسخ احتياطية");
  assert.ok(folder, "مجلد النسخ");
  const payload = JSON.parse(folder.files[0]._content);
  assert.equal(payload.sheets.sessions, undefined);
  const userHeaders = payload.sheets.users.headers;
  assert.ok(!userHeaders.includes("password_hash") && !userHeaders.includes("password_salt"));
  const secretSetting = payload.sheets.settings.rows.find(r => r.key === "fingerprint_agent_token");
  assert.equal(secretSetting.value, "");
  assert.equal(payload.total_rows, out.data.backup.total_rows);

  // الحالة تعكس آخر نسخة ناجحة والمشغّل غير مفعّل بعد
  let status = server.post({ action: "adminBackupStatus", token: admin.token }).data;
  assert.equal(status.last_success.total_rows, out.data.backup.total_rows);
  assert.equal(status.trigger_installed, false);

  // تفعيل المشغّل مرة واحدة فقط
  const inst = server.post({ action: "adminBackupInstallTrigger", token: admin.token });
  assert.ok(inst.ok && inst.data.installed && !inst.data.already);
  const inst2 = server.post({ action: "adminBackupInstallTrigger", token: admin.token });
  assert.equal(inst2.data.already, true);
  assert.equal(server.ctx.ScriptApp._triggers.length, 1);
  status = server.post({ action: "adminBackupStatus", token: admin.token }).data;
  assert.equal(status.trigger_installed, true);

  // الاحتفاظ: 30 يومًا متتاليًا -> آخر 14 + أسبوعي لما قبلها
  const names = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(2026, 11, 31 - i);
    const pad = n => String(n).padStart(2, "0");
    names.push(`HR-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-0200-daily.json`);
  }
  const keep = server.call(`backupRetentionKeep_(${JSON.stringify(names)})`);
  const kept = names.filter(n => keep[n]);
  assert.ok(kept.length >= 14 && kept.length <= 14 + 8, "kept=" + kept.length);
  assert.ok(keep[names[0]] && keep[names[13]], "آخر 14 محفوظة");
  assert.ok(!keep[names[29]] || kept.length > 14, "الأقدم لا يبقى إلا كأسبوعي");
});

test("عقود خادم: مراقبة الأخطاء تسجيل وتجميع ومراجعة وملخص بريدي", { skip: !hasCode && "Code.gs المحلي غير موجود" }, () => {
  const server = makeServer();
  const { login } = seed(server);
  const admin = login("admin");
  const hr = login("hr1");

  // تسجيل خطأ واجهة بجلسة صالحة ثم تكراره: مجموعة واحدة بعدّاد 2
  const payload = { action: "logClientError", token: admin.token, message: "TypeError تجريبي token=سر https://x.example/?a=1", context: "api:save", severity: "عالية", app_version: "hr-web-v32" };
  assert.ok(server.post(payload).ok);
  assert.ok(server.post(payload).ok);
  let rows = server.call("errorRows_()");
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].count), 2);
  assert.equal(rows[0].username, "admin");
  assert.doesNotMatch(rows[0].message, /https|سر/);
  assert.equal(rows[0].status, "جديد");

  // تسجيل بلا جلسة (شاشة الدخول) يعمل ومستخدمه فارغ
  assert.ok(server.post({ action: "logClientError", message: "خطأ شاشة دخول تجريبي", context: "window.onerror" }).ok);
  rows = server.call("errorRows_()");
  assert.equal(rows.length, 2);
  assert.equal(rows.find(r => r.context === "window.onerror").username || "", "");

  // خطأ خادم متوقع (صلاحية) لا يُسجَّل، وغير المتوقع يُسجَّل
  const denied = server.post({ action: "adminErrorLog", token: hr.token });
  assert.equal(denied.ok, false);
  assert.equal(server.call("errorRows_()").length, 2);
  server.call(`logServerError_(new Error("انفجار داخلي تجريبي"), "save", { username: "admin", role: "admin" })`);
  rows = server.call("errorRows_()");
  assert.equal(rows.length, 3);
  assert.equal(rows.find(r => r.source === "خادم").severity, "عالية");

  // عرض المدير: pagination خادمي وملخص 24 ساعة/7 أيام
  const view = server.post({ action: "adminErrorLog", token: admin.token, page: 1, page_size: 2 });
  assert.ok(view.ok, JSON.stringify(view));
  assert.equal(view.data.total, 3);
  assert.equal(view.data.rows.length, 2);
  assert.equal(view.data.summary.last24_groups, 3);
  assert.equal(view.data.summary.unreviewed, 3);
  assert.equal(view.data.summary.digest_trigger_installed, false);

  // مراجعة ثم تكرار نفس الخطأ يعيد فتحه
  const target = rows[0];
  assert.ok(server.post({ action: "adminErrorReview", token: admin.token, id: target.id }).ok);
  assert.equal(server.call("errorRows_()").find(r => r.id === target.id).status, "تمت مراجعته");
  server.post(payload);
  const reopened = server.call("errorRows_()").find(r => r.id === target.id);
  assert.equal(reopened.status, "جديد");
  assert.equal(Number(reopened.count), 3);

  // ملخص بريدي: بلا بريد مضبوط لا إرسال، وبعده إرسال واحد ثم صفر جديد = لا بريد
  let digest = server.post({ action: "adminErrorDigestNow", token: admin.token });
  assert.equal(digest.data.sent, false);
  server.call(`setErrorSetting_("error_alert_email", "admin@example.com", "اختبار")`);
  digest = server.post({ action: "adminErrorDigestNow", token: admin.token });
  assert.ok(digest.data.sent, JSON.stringify(digest));
  assert.equal(server.ctx.MailApp._sent.length, 1);
  assert.match(server.ctx.MailApp._sent[0].subject, /ملخص أخطاء/);
  assert.doesNotMatch(server.ctx.MailApp._sent[0].body, /token=سر/);
  const again = server.call("sendErrorDigest_(false)");
  assert.equal(again.sent, false);
  assert.equal(server.ctx.MailApp._sent.length, 1);

  // مشغّل الملخص اليومي مرة واحدة
  const inst = server.post({ action: "adminErrorDigestInstallTrigger", token: admin.token });
  assert.ok(inst.ok && inst.data.installed && !inst.data.already);
  const inst2 = server.post({ action: "adminErrorDigestInstallTrigger", token: admin.token });
  assert.equal(inst2.data.already, true);
});
