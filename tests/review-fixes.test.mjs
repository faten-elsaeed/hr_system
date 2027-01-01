// اختبارات إصلاحات المراجعة المستقلة: صلاحيات موظف، سباق جلسة/كاش،
// إبطال أثناء التحميل، تحقق لا يمنع بيانات قائمة، رواتب قابلة للاستئناف،
// CSV، بريد، مهلة جسم الرد، إصدار كاش موحد، بذرة واتساب تجريبية.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { state } from "../js/core/state.js?v=49";
import { userPerms, canModule, canEdit, canWriteMailbox } from "../js/core/permissions.js?v=49";
import { createDataStore } from "../js/core/data-store.js?v=49";
import { createApiClient } from "../js/core/api-client.js?v=49";
import { validateRow } from "../js/core/validation.js?v=49";
import { MODULES } from "../js/domain/modules-registry.js?v=49";
import { planPayrollGeneration, payrollRowId } from "../js/features/payroll.js?v=49";
import { csvEscape } from "../js/features/export-backup.js?v=49";
import { mailboxVisible } from "../js/features/mailbox.js?v=49";
import { fieldInput } from "../js/ui/modal.js?v=49";

const tick = () => new Promise(r => setTimeout(r, 0));

test("موظف permissions={} لا تُقفل بوابته، والمخصصة تتجاوز دوره كالخادم", () => {
  state.user = { username: "e", role: "employee", employee_id: "emp1", permissions: "{}" };
  assert.ok(canModule("my_account"));
  assert.ok(canModule("mailbox"));
  assert.ok(canModule("my_payslips"));
  assert.ok(canModule("my_warnings"));
  assert.ok(!canModule("payroll")); // أقسام الإدارة ليست للموظف؛ منصته بدلًا منها
  assert.ok(!canEdit("my_payslips"));
  assert.ok(canWriteMailbox());
  assert.equal(userPerms().my_account, "view");
  state.user = { username: "e", role: "employee", employee_id: "emp1", permissions: JSON.stringify({ payroll: "edit" }) };
  assert.ok(canEdit("payroll")); // مخصصة صريحة تتجاوز الدور، والنطاق الخادمي يقيّده ببياناته
  assert.ok(canModule("my_account"));
  state.user = null;
});

test("سباق جلسة: طلب مؤجل ثم خروج ودخول آخر ثم رد قديم يُهمل", async () => {
  let resolveOld;
  const oldResponse = new Promise(r => { resolveOld = r; });
  let call = 0;
  const apiFn = async (action, payload) => {
    call++;
    if (call === 1) return oldResponse; // طلب الجلسة الأولى المؤجل
    return {
      data: Object.fromEntries(payload.collections.map(k => [k, [{ id: "new-" + k }]])),
      counts: { employees: 99 }, alert_count: 42
    };
  };
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const epoch0 = store.epoch();
  const pending = store.ensureCollections(["employees"]);
  await tick(); // الطلب انطلق وبانتظار الرد
  store.reset(); // خروج
  assert.ok(store.epoch() > epoch0);
  store.reset(); // بدء دخول مستخدم آخر
  await store.ensureCollections(["contracts"]);
  assert.deepEqual(store.rows("contracts").map(r => r.id), ["new-contracts"]);
  assert.equal(store.alertCount(), 42);
  // الرد القديم يصل الآن: لا يلمس كاش الجلسة الجديدة ولا عدّاداتها.
  resolveOld({ data: { employees: [{ id: "old-emp" }] }, counts: { employees: 1 }, alert_count: 1 });
  await pending;
  assert.equal(store.statusOf("employees"), "idle");
  assert.deepEqual(store.rows("employees"), []);
  assert.equal(store.countFor("employees"), 99);
  assert.equal(store.alertCount(), 42);
  assert.deepEqual(state.data.contracts.map(r => r.id), ["new-contracts"]);
  assert.equal(state.data.employees, undefined);
});

test("إبطال مجموعة أثناء تحميلها: dirty تُعاد بعد استقرارها", async () => {
  let call = 0;
  const apiFn = async (action, payload) => {
    call++;
    await new Promise(r => setTimeout(r, 5));
    return { data: Object.fromEntries(payload.collections.map(k => [k, [{ id: "v" + call }]])) };
  };
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const pending = store.ensureCollections(["leaves"]);
  await tick();
  store.invalidate(["leaves"]); // أثناء التحميل
  await pending;
  assert.equal(call, 2); // أُعيدت تلقائيًا
  assert.deepEqual(store.rows("leaves").map(r => r.id), ["v2"]);
});

test("حفظ وحذف أثناء التحميل لا يختفيان تحت الرد", async () => {
  const apiFn = async (action, payload) => {
    await new Promise(r => setTimeout(r, 5));
    return { data: Object.fromEntries(payload.collections.map(k => [k, [{ id: "a" }, { id: "b" }]])) };
  };
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const pending = store.ensureCollections(["custody"]);
  await tick();
  store.upsertLocal("custody", { id: "c", asset_name: "جديد" }, { isNew: true });
  store.removeLocal("custody", "a");
  await pending;
  assert.deepEqual(store.rows("custody").map(r => r.id).sort(), ["b", "c"]);
});

test("إبطال حزمة التنبيهات يصفّر عدّاد التنبيهات ويعيد طلب العدّادات", async () => {
  const payloads = [];
  const apiFn = async (action, payload) => {
    payloads.push(payload);
    return { data: Object.fromEntries(payload.collections.map(k => [k, []])), counts: {}, alert_count: 5 };
  };
  const store = createDataStore({ apiFn, isApiMode: () => true });
  await store.ensureCollections(["contracts"]);
  assert.equal(store.alertCount(), 5);
  store.invalidate(["contracts", "whatsapp", "audit"]);
  assert.equal(store.alertCount(), null);
  await store.ensureCollections(["contracts"]);
  assert.equal(payloads[1].with_counts, true);
});

test("تحقق: required جوهري فقط وبيانات قائمة لا تُمنع", () => {
  // مهام/مستندات/تنبيهات عامة بلا موظف مسموحة
  validateRow("gov_tasks", { task_type: "تجديد إقامة" }, MODULES.gov_tasks.fields);
  validateRow("documents", { title: "سياسة" }, MODULES.documents.fields);
  validateRow("alerts", { title: "تنبيه عام" }, MODULES.alerts.fields);
  // إجازة جديدة بلا موظف تُمنع، وقائمة بلا موظف تُحرَّر في حقل آخر
  assert.throws(() => validateRow("leaves", { start_date: "2026-01-01", end_date: "2026-01-02" }, MODULES.leaves.fields), /مطلوب/);
  const oldLeave = { id: "l1", employee_id: "", start_date: "2026-01-10", end_date: "2026-01-02", reason: "قديم" };
  const warnings = validateRow("leaves", { ...oldLeave, reason: "معدّل" }, MODULES.leaves.fields, oldLeave);
  assert.equal(warnings.length, 1); // تاريخان مخالفان قديمان: تحذير لا منع
  assert.match(warnings[0], /قبل/);
  // تغيير التاريخين لمخالفة جديدة يُمنع
  assert.throws(() => validateRow("leaves",
    { ...oldLeave, employee_id: "e1", start_date: "2026-02-10", end_date: "2026-02-02" },
    MODULES.leaves.fields, oldLeave), /قبل/);
});

test("تحقق: سالب تصحيحي أو قديم غير متغير، وperiod حيث مؤكد فقط", () => {
  // خصم بالسالب تصحيح مشروع
  validateRow("payroll", { period: "2026-12", employee_id: "e1", other_deductions: -200 }, MODULES.payroll.fields);
  validateRow("loans", { employee_id: "e1", balance: -50 }, MODULES.loans.fields);
  // سالب جديد في راتب يُمنع، وقديم غير متغير يمر عند تحرير حقل آخر
  assert.throws(() => validateRow("employees", { name_ar: "أ", basic_salary: -5 }, MODULES.employees.fields), /سالبة/);
  const oldEmp = { id: "e1", name_ar: "أ", basic_salary: -5, department: "س" };
  validateRow("employees", { ...oldEmp, department: "ص" }, MODULES.employees.fields, oldEmp);
  // GOSI/تقييمات فترة سنة تمر، ورواتب فترة معدّلة خاطئة تُمنع وقديمة تمر
  validateRow("gosi", { employee_id: "e1", period: "2026" }, MODULES.gosi.fields);
  validateRow("nitaqat", { period: "2026-Q4" }, MODULES.nitaqat.fields);
  const oldPay = { id: "p1", period: "2026-1", employee_id: "e1", basic: 100 };
  validateRow("payroll", { ...oldPay, basic: 200 }, MODULES.payroll.fields, oldPay);
  assert.throws(() => validateRow("payroll", { ...oldPay, period: "2026-13" }, MODULES.payroll.fields, oldPay), /YYYY-MM/);
});

test("رواتب قابلة للاستئناف: تخطي الموجود وإكمال الناقص ومفتاح ثابت", () => {
  const employees = [
    { id: "e1", employment_status: "نشط" },
    { id: "e2", employment_status: "نشط" },
    { id: "e3", employment_status: "منتهية خدمته" }
  ];
  const existing = [{ id: "x", period: "2026-12", employee_id: "e1" }, { id: "y", period: "2026-11", employee_id: "e2" }];
  const plan = planPayrollGeneration(employees, existing, "2026-12");
  assert.deepEqual(plan.todo.map(e => e.id), ["e2"]);
  assert.deepEqual(plan.skipped.map(e => e.id), ["e1"]);
  assert.equal(payrollRowId("2026-12", "e2"), "pay_2026-12_e2");
});

test("CSV: هروب ترويسة وقيم تبدأ بمسافة ثم علامة صيغة", () => {
  assert.equal(csvEscape(" =SUM(A1:A2)"), "' =SUM(A1:A2)");
  assert.equal(csvEscape("+9665"), "'+9665");
  assert.equal(csvEscape("اسم, بفاصلة"), '"اسم, بفاصلة"');
  assert.equal(csvEscape('قال "مرحبا"'), '"قال ""مرحبا"""');
  assert.equal(csvEscape("عادي"), "عادي");
});

test("mailboxVisible يوحد نوع المعرّفات", () => {
  state.data.employees = [{ id: 7, department: "المالية" }];
  state.user = { username: "e", role: "employee", employee_id: "7" };
  assert.ok(mailboxVisible({ sender_employee_id: "7", recipient_type: "hr" }));
  assert.ok(mailboxVisible({ employee_id: 7, recipient_type: "employee" }));
  assert.ok(!mailboxVisible({ employee_id: 8, recipient_type: "employee" }));
  assert.ok(mailboxVisible({ recipient_type: "department", department: "المالية" }));
  state.user = null;
  state.data = {};
});

test("مهلة API تشمل قراءة جسم الرد", async () => {
  const fetchImpl = async (url, opts) => ({
    ok: true, status: 200,
    text: () => new Promise((_, reject) => {
      opts.signal.addEventListener("abort", () => {
        const e = new Error("aborted"); e.name = "AbortError"; reject(e);
      });
    })
  });
  const { api } = createApiClient({
    fetchImpl, getToken: () => "tok", getUrl: () => "https://example.test/exec",
    timeoutMs: 20, readRetries: 0, sleep: async () => {}
  });
  await assert.rejects(() => api("save", {}), err => err.kind === "timeout");
});

test("رد انتهاء جلسة قديم لا يقتل جلسة أحدث", async () => {
  let token = "old-token";
  let expired = 0;
  const fetchImpl = async () => {
    token = "new-token"; // خرج ودخل آخر أثناء الطلب
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: false, error: "انتهت الجلسة، سجل الدخول من جديد" }) };
  };
  const { api } = createApiClient({
    fetchImpl, getToken: () => token, getUrl: () => "https://example.test/exec",
    sleep: async () => {}, onSessionExpired: () => expired++
  });
  await assert.rejects(() => api("collections", {}), err => err.kind === "session");
  assert.equal(expired, 0);
});

test("إصدار كاش موحد ?v=49 على كل الاستيرادات الداخلية والديناميكية والأصول", () => {
  const root = new URL("..", import.meta.url).pathname;
  const jsFiles = [];
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
    if (e.isDirectory()) walk(dir + e.name + "/");
    else if (e.name.endsWith(".js")) jsFiles.push(dir + e.name);
  });
  walk(root + "js/");
  assert.ok(jsFiles.length >= 25);
  for (const file of jsFiles) {
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?:from\s+|import\()\s*"([^"]+)"/g)) {
      assert.ok(m[1].endsWith(".js?v=49"), file + " -> " + m[1]);
    }
  }
  const html = fs.readFileSync(root + "index.html", "utf8");
  for (const m of html.matchAll(/(?:href|src)="((?:css|js|assets)\/[^"]+)"/g)) {
    assert.ok(m[1].includes("?v=49"), "index.html -> " + m[1]);
  }
  const logoCss = fs.readFileSync(root + "css/logo.css", "utf8");
  assert.match(logoCss, /school-logo\.svg\?v=49/);
});

test("بذرة تجريبية فيها واتساب ورقم إرسال وأرقام تواصل", async () => {
  const demo = await import("../js/domain/demo-data.js?v=49");
  const data = demo.seedData();
  assert.ok(Array.isArray(data.whatsapp) && data.whatsapp.length > 0);
  assert.ok(data.whatsapp[0].message);
  const settings = Object.fromEntries(data.settings.map(s => [s.key, s.value]));
  assert.match(settings.whatsapp_sender_number, /^\+9665\d{8}$/);
  assert.ok(settings.hr_contacts.includes("05"));
});

test("بطاقة خطأ رسم مع إعادة محاولة بدل موت الشاشة", async () => {
  const registry = new Map();
  const makeEl = () => ({
    innerHTML: "", onclick: null,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
  });
  globalThis.document = {
    querySelector: sel => {
      if (!registry.has(sel)) registry.set(sel, makeEl());
      return registry.get(sel);
    },
    querySelectorAll: () => []
  };
  const { renderErrorCard } = await import("../js/ui/dom.js?v=49");
  let retried = 0;
  renderErrorCard(new Error("انكسر الرسم"), () => { retried++; });
  assert.match(registry.get("#content").innerHTML, /انكسر الرسم/);
  assert.match(registry.get("#content").innerHTML, /إعادة المحاولة/);
  await registry.get("#retryRender").onclick();
  await tick();
  assert.equal(retried, 1);
});

test("نموذج: required لا يمنع تحرير سجل قديم ناقص وvalidateRow يحكم الإنشاء", () => {
  const leaveEmp = MODULES.leaves.fields.find(f => f.key === "employee_id");
  const empName = MODULES.employees.fields.find(f => f.key === "name_ar");
  const payPeriod = MODULES.payroll.fields.find(f => f.key === "period");
  state.data.employees = [{ id: "e1", name_ar: "موظف", employee_no: "E1" }];
  // إنشاء جديد: required حاضر وvalidateRow يمنع الناقص الجوهري
  assert.match(fieldInput("leaves", leaveEmp, null), / required/);
  assert.match(fieldInput("employees", empName, null), / required/);
  assert.match(fieldInput("payroll", payPeriod, null), / required/);
  assert.throws(() => validateRow("leaves", { employee_id: "" }, MODULES.leaves.fields), /مطلوب/);
  assert.throws(() => validateRow("employees", { name_ar: "" }, MODULES.employees.fields), /مطلوب/);
  // سجل قائم قيمته الجوهرية فارغة أصلًا: لا required يمنع تحرير حقل آخر
  assert.doesNotMatch(fieldInput("leaves", leaveEmp, { id: "l1", employee_id: "" }), / required/);
  assert.doesNotMatch(fieldInput("employees", empName, { id: "e9", name_ar: "" }), / required/);
  assert.doesNotMatch(fieldInput("payroll", payPeriod, { id: "p1", period: "" }), / required/);
  const oldLeave = { id: "l1", employee_id: "", reason: "قديم" };
  validateRow("leaves", { ...oldLeave, reason: "معدّل" }, MODULES.leaves.fields, oldLeave);
  // سجل قائم مكتمل: required يبقى، وإفراغه يمنعه validateRow
  assert.match(fieldInput("leaves", leaveEmp, { id: "l2", employee_id: "e1" }), / required/);
  assert.throws(() => validateRow("leaves",
    { id: "l2", employee_id: "" }, MODULES.leaves.fields, { id: "l2", employee_id: "e1" }), /مطلوب/);
  // النموذج نفسه novalidate فلا يسبق المتصفح validateRow
  const modalSrc = fs.readFileSync(new URL("../js/ui/modal.js", import.meta.url), "utf8");
  assert.match(modalSrc, /<form id="crudForm" novalidate>/);
  state.data = {};
});
