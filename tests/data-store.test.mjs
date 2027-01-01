import test from "node:test";
import assert from "node:assert/strict";
import { createDataStore } from "../js/core/data-store.js?v=43";
import { state } from "../js/core/state.js?v=43";
import { ApiError } from "../js/core/errors.js?v=43";

function mockServer(handlers) {
  const calls = [];
  const apiFn = async (action, payload) => {
    calls.push({ action, payload });
    const h = handlers[action];
    if (!h) throw new ApiError("إجراء غير معروف", { kind: "unknown_action", action });
    return h(payload);
  };
  return { calls, apiFn };
}

test("طلب مجمّع واحد + كاش: زيارة ثانية صفر طلبات", async () => {
  const { calls, apiFn } = mockServer({
    collections: ({ collections }) => ({
      data: Object.fromEntries(collections.map(k => [k, [{ id: k + "1" }]])),
      counts: { employees: 1, leaves: 5 },
      alert_count: 7
    })
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  await store.ensureCollections(["employees", "leaves"]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].payload.collections.sort(), ["employees", "leaves"]);
  assert.equal(calls[0].payload.with_counts, true);
  assert.equal(store.countFor("leaves"), 1); // محمّلة كاملة: طولها الفعلي
  assert.equal(store.alertCount(), 7);
  await store.ensureCollections(["employees", "leaves"]);
  assert.equal(calls.length, 1); // كاش
  await store.ensureCollections(["payroll"]);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].payload.with_counts, undefined); // العدّادات مرة واحدة
});

test("طلبان متزامنان = طلب واحد", async () => {
  const { calls, apiFn } = mockServer({
    collections: async ({ collections }) => {
      await new Promise(r => setTimeout(r, 10));
      return { data: Object.fromEntries(collections.map(k => [k, []])) };
    }
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  await Promise.all([
    store.ensureCollections(["employees", "contracts"]),
    store.ensureCollections(["employees"]),
    store.ensureCollections(["contracts", "iqamas"])
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].payload.collections.sort(), ["contracts", "employees", "iqamas"]);
});

test("إبطال ثم إعادة جلب عند الطلب فقط", async () => {
  let n = 0;
  const { calls, apiFn } = mockServer({
    collections: ({ collections }) => ({ data: Object.fromEntries(collections.map(k => [k, [{ id: "v" + (++n) }]])) })
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  await store.ensureCollections(["users"]);
  store.invalidate(["users"]);
  assert.equal(calls.length, 1); // الإبطال وحده لا يجلب
  await store.ensureCollections(["users"]);
  assert.equal(calls.length, 2);
});

test("توافق رجعي: collections مجهولة ترجع bootstrap مرة واحدة", async () => {
  const { calls, apiFn } = mockServer({
    bootstrap: () => ({ employees: [{ id: "e1" }], leaves: [] })
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  await store.ensureCollections(["employees"]);
  assert.deepEqual(calls.map(c => c.action), ["collections", "bootstrap"]);
  assert.ok(store.isLegacyMode());
  assert.equal(store.rows("employees").length, 1);
  await store.ensureCollections(["payroll", "contracts"]); // الكل محمّل من bootstrap
  assert.equal(calls.length, 2);
});

test("فشل collections يعلّم error ويسمح بإعادة المحاولة", async () => {
  let fail = true;
  const { apiFn } = mockServer({
    collections: ({ collections }) => {
      if (fail) throw new ApiError("تعذر الاتصال بالخادم", { kind: "network" });
      return { data: Object.fromEntries(collections.map(k => [k, []])) };
    }
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  await assert.rejects(() => store.ensureCollections(["employees"]));
  assert.equal(store.statusOf("employees"), "error");
  fail = false;
  await store.ensureCollections(["employees"]);
  assert.equal(store.statusOf("employees"), "ready");
});

test("upsert/remove محلي يحدّث الكاش والعدّادات دون جلب", async () => {
  const { calls, apiFn } = mockServer({
    collections: ({ collections }) => ({ data: Object.fromEntries(collections.map(k => [k, [{ id: "1" }]])), counts: { payroll: 10 } })
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  await store.ensureCollections(["leaves"]);
  store.upsertLocal("leaves", { id: "2" });
  assert.equal(store.rows("leaves").length, 2);
  store.upsertLocal("leaves", { id: 2, status: "معتمد" }); // نوع مختلف، نفس السجل
  assert.equal(store.rows("leaves").length, 2);
  store.removeLocal("leaves", "1");
  assert.equal(store.rows("leaves").length, 1);
  store.upsertLocal("payroll", { id: "p1" }, { isNew: true }); // غير محمّلة: عدّاد فقط
  assert.equal(store.countFor("payroll"), 11);
  assert.equal(calls.length, 1);
});

test("seedAll من رد login قديم يعلّم الكل محمّلًا", async () => {
  const { calls, apiFn } = mockServer({});
  const store = createDataStore({ apiFn, isApiMode: () => true });
  store.seedAll({ employees: [{ id: "e1" }], settings: [] });
  await store.ensureCollections(["employees", "settings"]);
  assert.equal(calls.length, 0);
});

test("تجريبي: ensure بلا شبكة", async () => {
  const store = createDataStore({ apiFn: async () => { throw new Error("لا شبكة في التجريبي"); }, isApiMode: () => false });
  state.data.employees = [{ id: "e1" }];
  await store.ensureCollections(["employees", "leaves"]);
  assert.ok(store.isReady("employees"));
  state.data = {};
});

test("fetchPage: صفحة واحدة من الخادم وكاش صفحات ورد قديم يُهمل", async () => {
  const all = Array.from({ length: 30 }, (_, i) => ({ id: "e" + (i + 1), name_ar: "موظف " + (i + 1), status: i % 2 ? "موقوف" : "نشط" }));
  const { calls, apiFn } = mockServer({
    collections: ({ collections, queries }) => {
      const q = queries.employees;
      let rows = all;
      if (q.filters?.status) rows = rows.filter(r => r.status === q.filters.status);
      if (q.search) rows = rows.filter(r => r.name_ar.includes(q.search));
      const total = rows.length, size = q.page_size, pages = Math.ceil(total / size);
      return { data: { employees: rows.slice((q.page - 1) * size, q.page * size) }, counts: { employees: 30 },
        pagination: { employees: { page: q.page, page_size: size, total, pages, facets: { status: ["نشط", "موقوف"] }, server_paged: true } } };
    }
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const p1 = await store.fetchPage("employees", { page: 1, page_size: 25 });
  assert.equal(p1.rows.length, 25); assert.equal(p1.total, 30); assert.equal(p1.serverPaged, true);
  assert.equal(calls[0].payload.queries.employees.page_size, 25);
  const p2 = await store.fetchPage("employees", { page: 2, page_size: 25 });
  assert.equal(p2.rows.length, 5);
  await store.fetchPage("employees", { page: 1, page_size: 25 });
  assert.equal(calls.length, 2); // صفحة مزورة من الكاش
  const filtered = await store.fetchPage("employees", { page: 1, page_size: 25, filters: { status: "نشط" } });
  assert.equal(filtered.total, 15);
  assert.equal(store.countFor("employees"), 30); // عدّاد إجمالي لا طول صفحة
});

test("fetchPage: خادم قديم بلا meta = fallback انتقالي موثّق", async () => {
  const { apiFn } = mockServer({
    collections: () => ({ data: { employees: [{ id: "e1", name_ar: "أ" }, { id: "e2", name_ar: "ب" }] }, counts: { employees: 2 } })
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const res = await store.fetchPage("employees", { page: 2, page_size: 1 });
  assert.equal(res.fallback, true); assert.equal(res.rows[0].id, "e2"); assert.equal(res.total, 2);
  assert.equal(store.isServerPaged(), false);
});

test("انحدار: استعلامات متوازية مختلفة لنفس المجموعة لا تُلغي بعضها (قسم الصلاحيات)", async () => {
  const all = [
    { id: "u1", username: "admin", role: "admin", status: "نشط" },
    { id: "u2", username: "hr1", role: "hr", status: "نشط" },
    { id: "u3", username: "emp1", role: "employee", status: "موقوف" }
  ];
  const { apiFn } = mockServer({
    collections: async ({ queries }) => {
      await new Promise(r => setTimeout(r, 5));
      const q = queries.users;
      let rows = all;
      for (const [k, v] of Object.entries(q.filters || {})) rows = rows.filter(r => r[k] === v);
      const total = rows.length, size = q.page_size;
      return { data: { users: rows.slice((q.page - 1) * size, q.page * size) }, counts: { users: 3 },
        pagination: { users: { page: q.page, page_size: size, total, pages: Math.max(1, Math.ceil(total / size)), facets: { status: [] }, server_paged: true } } };
    }
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  // نفس نمط renderUsers: قائمة + عدّادا KPI بالتوازي على نفس المجموعة
  const [list, active, admins] = await Promise.all([
    store.fetchPage("users", { slot: "users-list", page: 1, page_size: 25, search: "" }),
    store.fetchPage("users", { page: 1, page_size: 1, filters: { status: "نشط" } }),
    store.fetchPage("users", { page: 1, page_size: 1, filters: { role: "admin", status: "نشط" } })
  ]);
  assert.equal(list.stale, undefined); assert.equal(list.total, 3); assert.equal(list.rows.length, 3);
  assert.equal(active.stale, undefined); assert.equal(active.total, 2);
  assert.equal(admins.stale, undefined); assert.equal(admins.total, 1);
});

test("نفس خانة العرض: الطلب الأحدث يتجاوز الأقدم فقط", async () => {
  let releaseFirst;
  const { apiFn } = mockServer({
    collections: ({ queries }) => {
      const q = queries.users;
      const respond = () => ({ data: { users: [{ id: "p" + q.page }] },
        pagination: { users: { page: q.page, page_size: 25, total: 50, pages: 2, facets: { status: [] }, server_paged: true } } });
      if (q.page === 1) return new Promise(res => { releaseFirst = () => res(respond()); });
      return respond();
    }
  });
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const first = store.fetchPage("users", { slot: "users-list", page: 1, page_size: 25 });
  const second = await store.fetchPage("users", { slot: "users-list", page: 2, page_size: 25 });
  assert.equal(second.stale, undefined); assert.equal(second.page, 2);
  releaseFirst();
  const staleFirst = await first;
  assert.equal(staleFirst.stale, true);
});
