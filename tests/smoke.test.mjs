// دخان بمحاكاة DOM وخادم: دخول بلا bootstrap، كل شاشة تطلب تبعياتها فقط،
// زيارة ثانية صفر طلبات، حفظ/حذف بلا إعادة جلب، توافق رجعي، must-change، انتهاء جلسة.
import test from "node:test";
import assert from "node:assert/strict";

// ---------- DOM stub ----------
const registry = new Map();
class El {
  constructor(sel) {
    this.sel = sel;
    this.value = "";
    this.textContent = "";
    this._innerHTML = "";
    this.dataset = {};
    this.style = {};
    this.disabled = false;
    this.files = [];
    const classes = new Set(sel.includes("hidden") ? ["hidden"] : []);
    this.classList = {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      toggle: (c, force) => { const on = force === undefined ? !classes.has(c) : force; on ? classes.add(c) : classes.delete(c); return on; },
      contains: c => classes.has(c)
    };
  }
  set innerHTML(v) { this._innerHTML = String(v); }
  get innerHTML() { return this._innerHTML; }
  querySelector(sel) { return el(sel); }
  querySelectorAll() { return []; }
  setAttribute() {}
  removeAttribute() {}
  focus() {}
  select() {}
  remove() {}
  appendChild() {}
  click() { if (this.onclick) return this.onclick(); }
}
function el(sel) {
  if (!registry.has(sel)) registry.set(sel, new El(sel));
  return registry.get(sel);
}
for (const id of ["#loginView", "#changePassView", "#appView", "#modal", "#drawer", "#toast", "#demoBox"]) el(id).classList.add("hidden");
el("#loginView").classList.remove("hidden");

const storageMap = new Map();
const storageStub = {
  getItem: k => storageMap.has(k) ? storageMap.get(k) : null,
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: k => storageMap.delete(k)
};
globalThis.localStorage = storageStub;
globalThis.sessionStorage = storageStub;
globalThis.window = globalThis;
globalThis.location = { origin: "https://example.test", pathname: "/", reload() {} };
Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async () => {} } }, configurable: true });
globalThis.document = {
  title: "",
  querySelector: el,
  querySelectorAll: () => [],
  createElement: tag => new El(tag),
  addEventListener() {},
  body: new El("body")
};
globalThis.FormData = class { constructor(form) { this._fd = form._fd || {}; } get(k) { return this._fd[k] ?? ""; } };

// ---------- خادم محاكاة ----------
const ADMIN = { id: "u1", username: "admin", display_name: "مدير النظام", role: "admin", employee_id: "", status: "نشط", permissions: "" };
const DATA = {
  employees: [
    { id: "e1", employee_no: "E1", name_ar: "أحمد", department: "الإدارة", job: "مدير", branch: "المدينة المنورة", employment_status: "نشط", is_saudi: "نعم", mobile: "0512345678", basic_salary: 10000, housing: 2500, transport: 800, other_allowances: 0, hire_date: "2020-01-01", email: "a@example.com", manager: "", nationality: "سعودي", iban_last4: "1234" },
    { id: "e2", employee_no: "E2", name_ar: "سارة", department: "المالية", job: "محاسبة", branch: "المدينة المنورة", employment_status: "نشط", is_saudi: "نعم", mobile: "0512345679", basic_salary: 9000, housing: 2000, transport: 800, other_allowances: 0, hire_date: "2021-01-01", email: "s@example.com", manager: "", nationality: "سعودية", iban_last4: "5678" }
  ],
  settings: [
    { id: "s1", key: "whatsapp_sender_number", value: "+966512345678" },
    { id: "s2", key: "hr_contacts", value: "شؤون العاملين: 0512345678" }
  ],
  users: [ADMIN],
  leaves: [], payroll: [], iqamas: [], alerts: [], contracts: [], custody: [], mailbox: [],
  employee_requests: [], employee_movements: [], discipline: [], medical: [], attendance: [],
  documents: [], work_permits: [], passports: [], gov_tasks: [], whatsapp: [], audit: []
};
let serverMode = "new"; // new | legacy | mustchange | expire
const actions = [];
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  actions.push(body);
  const reply = (data, ok = true, error = null) => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok, data, error }) });
  switch (body.action) {
    case "login":
      if (serverMode === "mustchange") return reply({ token: "t-must", user: { ...ADMIN, must_change_password: true }, must_change_password: true, data: {} });
      return reply({ token: "t1", user: ADMIN, must_change_password: false, data: {} });
    case "logout": return reply({ done: true });
    case "changePassword": return reply({ done: true });
    case "bootstrapLite":
      if (serverMode === "legacy") return reply(null, false, "إجراء غير معروف");
      return reply({ user: ADMIN, settings: DATA.settings, counts: { employees: 2 }, alert_count: 0 });
    case "collections": {
      if (serverMode === "legacy") return reply(null, false, "إجراء غير معروف");
      if (serverMode === "expire") return reply(null, false, "انتهت الجلسة، سجل الدخول من جديد");
      const data = {}, pagination = {};
      for (const k of body.collections) {
        const q = body.queries?.[k];
        let rows = DATA[k] || [];
        if (q) {
          if (q.search) rows = rows.filter(r => JSON.stringify(r).includes(q.search));
          for (const [fk, fv] of Object.entries(q.filters || {})) rows = rows.filter(r => String(r[fk] ?? "") === String(fv));
          const total = rows.length;
          if (!q.export_all) rows = rows.slice(((q.page || 1) - 1) * (q.page_size || 25), (q.page || 1) * (q.page_size || 25));
          if (q.fields) rows = rows.map(r => Object.fromEntries(["id", ...q.fields].map(f => [f, r[f]])));
          pagination[k] = { page: q.page || 1, page_size: q.page_size || 25, total, pages: Math.max(1, Math.ceil(total / (q.page_size || 25))), facets: { status: [] }, server_paged: true };
        }
        data[k] = rows;
      }
      const out = { data, pagination, counts: { employees: 2, dependents: 3 }, alert_count: 0 };
      if (body.summary) out.summary = { employees_active: 2, saudi_active: 2, departments: [["الإدارة", 1], ["المالية", 1]], alerts_total: 0, alerts_nearest: [], iqamas_expiring_90: 0, leaves_pending: 0, payroll_net: 0, users_total: 1, admin_active: 1 };
      return reply(out);
    }
    case "bootstrap": return reply({ data: DATA });
    case "save": return reply(body.row);
    case "delete": return reply({ done: true });
    default: return reply(null, false, "إجراء غير معروف");
  }
};

const tick = () => new Promise(r => setTimeout(r, 20));

test("دخان كامل: تحميل عند الطلب وتوافق رجعي وجلسة", async () => {
  await import("../js/main.js?v=42");
  const { goTo } = await import("../js/app/router.js?v=42");
  const { dataStore } = await import("../js/core/data-store.js?v=42");
  const { saveRow, deleteRow } = await import("../js/core/repository.js?v=42");
  const { state } = await import("../js/core/state.js?v=42");

  const login = async () => {
    el("#loginUser").value = "admin";
    el("#loginPass").value = "secret1";
    await el("#loginForm").onsubmit({ preventDefault() {}, target: el("#loginForm") });
    await tick();
  };

  // 1) دخول بخادم جديد: login ثم ملخص لوحة محسوب خادميًا، بلا أي مجموعة كاملة
  await login();
  assert.deepEqual(actions.map(a => a.action), ["login", "collections"]);
  assert.deepEqual(actions[1].collections, []);
  assert.equal(actions[1].summary, true);
  assert.match(el("#content").innerHTML, /العاملون النشطون/);
  assert.equal(el("#loginPass").value, ""); // كلمة المرور مُسحت
  assert.equal(storageMap.get("hr_token"), "t1");

  // 2) التقارير: settings + قائمة موظفين خفيفة الحقول فقط
  actions.length = 0;
  await goTo("reports");
  assert.deepEqual(actions.map(a => a.action), ["collections", "collections"]);
  assert.deepEqual(actions[0].collections, ["settings"]);
  assert.deepEqual(actions[1].collections, ["employees"]);
  assert.ok(actions[1].queries.employees.fields.includes("name_ar"));
  assert.match(el("#content").innerHTML, /حاسبة التأمينات/);

  // 3) زيارة ثانية للوحة: صفر طلبات
  actions.length = 0;
  await goTo("dashboard");
  assert.equal(actions.length, 0);

  // 4) حفظ وحذف بلا إعادة جلب
  await saveRow("leaves", { id: "lv9", employee_id: "e1", leave_type: "سنوية", start_date: "2026-01-01", end_date: "2026-01-03", status: "قيد الإجراء" });
  await deleteRow("leaves", "lv9");
  assert.deepEqual(actions.map(a => a.action), ["save", "delete"]);

  // 5) طلبان متزامنان لنفس المجموعة = طلب واحد
  actions.length = 0;
  await Promise.all([dataStore.ensureCollections(["dependents"]), dataStore.ensureCollections(["dependents"])]);
  assert.equal(actions.filter(a => a.action === "collections").length, 1);

  // 6) خروج فوري محلي ثم must-change
  await el("#logoutBtn").onclick();
  assert.equal(storageMap.get("hr_token"), undefined);
  assert.ok(!el("#loginView").classList.contains("hidden"));
  serverMode = "mustchange";
  actions.length = 0;
  await login();
  assert.ok(!el("#changePassView").classList.contains("hidden"));
  el("#cpCurrent").value = "temp123";
  el("#cpNew").value = "newpass1";
  el("#cpConfirm").value = "newpass1";
  await el("#changePassForm").onsubmit({ preventDefault() {}, target: el("#changePassForm") });
  await tick();
  assert.ok(actions.some(a => a.action === "changePassword"));
  assert.ok(!actions.some(a => a.action === "bootstrap"));
  assert.match(el("#content").innerHTML, /العاملون النشطون/);

  // 7) انتهاء جلسة مركزي عند طلب شاشة جديدة
  serverMode = "expire";
  await goTo("gosi");
  await tick();
  assert.ok(!el("#loginView").classList.contains("hidden"));
  assert.equal(storageMap.get("hr_token"), undefined);
  assert.equal(state.user, null);

  // 8) خادم قديم: collections مجهولة => bootstrap مرة واحدة ثم كل شيء محمّل
  serverMode = "legacy";
  actions.length = 0;
  await login();
  // logClientError: فشل collections على الخادم القديم يُسجَّل لمراقبة الأخطاء.
  assert.deepEqual(actions.map(a => a.action), ["login", "collections", "logClientError", "collections", "bootstrap"]);
  assert.match(el("#content").innerHTML, /العاملون النشطون/);
  actions.length = 0;
  await goTo("dependents");
  await goTo("mailbox");
  assert.equal(actions.length, 0);
});

test("تجريبي: بذرة وحفظ وتدقيق محلي بلا شبكة", async () => {
  const demo = await import("../js/domain/demo-data.js?v=42");
  const { state } = await import("../js/core/state.js?v=42");
  const data = demo.loadDemo();
  assert.ok(data.employees.length >= 12);
  assert.ok(data.users.some(u => u.username === "admin"));
  state.data = data;
  state.user = { username: "admin", role: "admin" };
  demo.auditLocal("اختبار", "النظام", "1", "تفاصيل");
  assert.equal(state.data.audit[0].action, "اختبار");
  const again = demo.loadDemo();
  assert.equal(again.audit[0].action, "اختبار");
  state.user = null;
  state.data = {};
});
