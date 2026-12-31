import test from "node:test";
import assert from "node:assert/strict";
import { createDataStore } from "../js/core/data-store.js?v=20";
import { state } from "../js/core/state.js?v=20";
import { ApiError } from "../js/core/errors.js?v=20";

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
  assert.equal(store.countFor("leaves"), 1); // محمّلة: طولها الفعلي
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
