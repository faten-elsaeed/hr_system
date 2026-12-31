// انحدار تعليق «مديرو النظام والصلاحيات» الصامت (2026-12-31):
// تنقّل بلا مؤشر تحميل فوري + Promise.all يحجب القسم على أبطأ طلب ثانوي
// + lookup موظفين كامل عند فتح القسم + مهلة/إعادات طويلة.
import test from "node:test";
import assert from "node:assert/strict";

const registry = new Map();
class El {
  constructor(sel) {
    this.sel = sel; this.value = ""; this.textContent = ""; this._innerHTML = "";
    this.dataset = {}; this.style = {}; this.disabled = false; this.files = [];
    const classes = new Set();
    this.classList = {
      add: c => classes.add(c), remove: c => classes.delete(c),
      toggle: (c, force) => { const on = force === undefined ? !classes.has(c) : force; on ? classes.add(c) : classes.delete(c); return on; },
      contains: c => classes.has(c)
    };
  }
  set innerHTML(v) { this._innerHTML = String(v); }
  get innerHTML() { return this._innerHTML; }
  querySelector(sel) { return el(sel); }
  querySelectorAll() { return []; }
  setAttribute() {} focus() {} click() { if (this.onclick) return this.onclick(); }
}
function el(sel) { if (!registry.has(sel)) registry.set(sel, new El(sel)); return registry.get(sel); }
const storageStub = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.localStorage = storageStub;
globalThis.sessionStorage = storageStub;
globalThis.window = globalThis;
globalThis.location = { origin: "https://example.test", pathname: "/", reload() {} };
globalThis.document = { title: "", querySelector: el, querySelectorAll: () => [], createElement: t => new El(t), addEventListener() {}, body: new El("body") };

const ADMIN = { id: "u1", username: "admin", display_name: "مدير النظام", role: "admin", status: "نشط", permissions: "" };
const calls = [];
let usersGate = null; // وعد معلّق لاختبار مؤشر التحميل الفوري
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  calls.push(body);
  const reply = (data, ok = true, error = null) => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok, data, error }) });
  if (body.action !== "collections") return reply({});
  const key = (body.collections || [])[0];
  if (key === "settings") return reply({ data: { settings: [] }, pagination: {}, counts: {}, alert_count: 0 });
  if (key === "audit") return reply(null, false, "تعذر قراءة سجل التدقيق");
  if (key === "users") {
    if (usersGate) await usersGate;
    const q = body.queries.users;
    const rows = q.filters ? [] : [ADMIN];
    const total = q.filters?.role ? 1 : q.filters ? 1 : 1;
    return reply({ data: { users: rows }, pagination: { users: { page: 1, page_size: q.page_size, total, pages: 1, facets: { status: ["نشط"] }, server_paged: true } }, counts: { users: 1 }, alert_count: 0 });
  }
  return reply({ data: {}, pagination: {}, counts: {}, alert_count: 0 });
};

test("تنقّل للمديرين: تحميل فوري، فشل التدقيق لا يحجب القائمة، بلا lookup موظفين", async () => {
  const { state } = await import("../js/core/state.js?v=32");
  const { goTo } = await import("../js/app/router.js?v=32");
  state.user = ADMIN;
  state.token = "t1";
  el("#content").innerHTML = "محتوى القسم السابق";

  let release;
  usersGate = new Promise(r => { release = r; });
  const nav = goTo("users");
  await new Promise(r => setTimeout(r, 30));
  // أثناء انتظار الخادم يظهر التحميل لا محتوى القسم السابق.
  assert.match(el("#content").innerHTML, /جارٍ تحميل بيانات مديرو النظام والصلاحيات/);
  assert.doesNotMatch(el("#content").innerHTML, /محتوى القسم السابق/);
  release();
  usersGate = null;
  await nav;

  const html = el("#content").innerHTML;
  assert.match(html, /1 مستخدم/);
  assert.match(html, /تعذر تحميل سجل التدقيق الآن/);
  assert.match(html, /auditRetry/);
  // لا جلب لقائمة الموظفين الكاملة عند فتح القسم.
  assert.ok(!calls.some(c => (c.collections || []).includes("employees")));
});

test("تنبيه إقامة محسوب يحمل اسم الموظف داخل الصف", async () => {
  const { state } = await import("../js/core/state.js?v=32");
  const { computedAlerts } = await import("../js/domain/alerts.js?v=32");
  state.data = {
    employees: [], // صفحة موظفين أخرى: empName وحده كان يرجع «—»
    iqamas: [{ id: "iq1", employee_id: "e9", employee_name: "موظف الإقامة", expiry_date: "2020-01-01" }]
  };
  const alerts = computedAlerts();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].employee_name, "موظف الإقامة");
  state.data = {};
});

test("قراءة فاشلة: محاولة أصلية + إعادة واحدة فقط", async () => {
  const { createApiClient } = await import("../js/core/api-client.js?v=32");
  let attempts = 0;
  const { api } = createApiClient({
    fetchImpl: async () => { attempts++; throw new Error("down"); },
    getToken: () => "t", getUrl: () => "https://example.test/exec", sleep: async () => {}
  });
  await assert.rejects(() => api("collections", {}), err => err.kind === "network");
  assert.equal(attempts, 2);
});
