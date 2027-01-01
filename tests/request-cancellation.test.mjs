// إلغاء فعلي لطلبات قراءة القسم القديمة عند التنقل أو طلب أحدث لنفس الخانة،
// مع حماية الكتابة والجلسة والخلفية المقصودة، وصمت الملغي (لا خطأ/إعادة).
import test from "node:test";
import assert from "node:assert/strict";
import { createDataStore } from "../js/core/data-store.js?v=44";
import { createApiClient, NEVER_CANCEL_ACTIONS, isCancellableRead } from "../js/core/api-client.js?v=44";
import { classifyClientError } from "../js/core/error-reporter.js?v=44";
import { ApiError } from "../js/core/errors.js?v=44";

const tick = () => new Promise(r => setTimeout(r, 0));

// خادم وهمي يحترم signal كما يفعل fetch: الإلغاء يرفض فورًا بـ aborted.
function hangingServer() {
  const calls = [];
  const apiFn = (action, payload, opts = {}) => new Promise((resolve, reject) => {
    const call = { action, payload, opts, resolve, signal: opts.signal || null };
    calls.push(call);
    if (opts.signal) {
      const onAbort = () => reject(new ApiError("أُلغي", { kind: "aborted", action }));
      if (opts.signal.aborted) onAbort();
      else opts.signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  const page = (key, rows) => ({
    data: { [key]: rows },
    pagination: { [key]: { server_paged: true, total: rows.length, pages: 1, page: 1, page_size: 25, facets: { status: [] } } }
  });
  return { calls, apiFn, page };
}

test("طلب أحدث لنفس slot يلغي السابق فعليًا والسابق stale بصمت", async () => {
  const { calls, apiFn, page } = hangingServer();
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const first = store.fetchPage("employees", { slot: "employees", search: "أ", page: 1, page_size: 25 });
  await tick();
  const second = store.fetchPage("employees", { slot: "employees", search: "ب", page: 1, page_size: 25 });
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].signal.aborted, true); // إلغاء فعلي لا تجاهل نتيجة فقط
  assert.equal(calls[1].signal.aborted, false);
  calls[1].resolve(page("employees", [{ id: "new" }]));
  assert.equal((await first).stale, true);
  assert.deepEqual((await second).rows, [{ id: "new" }]);
});

test("مغادرة القسم تلغي fetchPage والدفعة، والمجموعات تعود idle", async () => {
  const { calls, apiFn } = hangingServer();
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const pageReq = store.fetchPage("leaves", { page: 1, page_size: 25 });
  const ensured = store.ensureCollections(["contracts"]);
  await tick(); await tick();
  assert.equal(calls.length, 2);
  store.beginNavigation();
  assert.ok(calls.every(c => c.signal && c.signal.aborted));
  assert.equal((await pageReq).stale, true);
  await ensured; // يُوقَظ بصمت لا يرفض
  assert.equal(store.statusOf("contracts"), "idle");
});

test("المحمي لا يُلغى بالتنقل: تصدير صريح وقراءة قبل كتابة وملخص مشترك", async () => {
  const { calls, apiFn, page } = hangingServer();
  const store = createDataStore({ apiFn, isApiMode: () => true });
  const exported = store.fetchAllFiltered("employees", { search: "" });
  const ensured = store.ensureCollections(["payroll"], { background: true });
  const summary = store.fetchSummary();
  await tick(); await tick();
  store.beginNavigation();
  assert.ok(calls.every(c => !c.signal)); // بلا signal أصلًا
  for (const c of calls) {
    if (c.payload.summary) c.resolve({ summary: { employees_active: 1 } });
    else if (c.payload.queries) c.resolve(page("employees", [{ id: "e1" }]));
    else c.resolve({ data: { payroll: [{ id: "p1" }] } });
  }
  assert.deepEqual(await exported, [{ id: "e1" }]);
  await ensured;
  assert.equal(store.statusOf("payroll"), "ready");
  assert.equal((await summary).employees_active, 1);
});

test("عميل API: الملغي لا يُعاد ولا يُسجَّل خطأ، والمحمي يتجاهل signal", async () => {
  let calls = 0, reported = 0;
  const fetchImpl = (url, opts) => new Promise((resolve, reject) => {
    calls++;
    if (opts.signal) opts.signal.addEventListener("abort", () => {
      const e = new Error("aborted"); e.name = "AbortError"; reject(e);
    }, { once: true });
    setTimeout(() => resolve({ ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data: { done: true } }) }), 20);
  });
  const { api } = createApiClient({
    fetchImpl, getToken: () => "tok", getUrl: () => "https://example.test/exec",
    sleep: async () => {}, onApiError: () => reported++
  });
  const c = new AbortController();
  const read = api("collections", { collections: ["employees"] }, { signal: c.signal });
  c.abort();
  await assert.rejects(read, err => err.kind === "aborted");
  assert.equal(calls, 1); // لا إعادة محاولة للملغي
  assert.equal(reported, 0); // لا error_log

  for (const action of ["save", "delete", "login", "logout", "changePassword", "adminBackupStatus", "adminErrorLog", "bootstrapLite"]) {
    assert.equal(isCancellableRead(action), false, action);
    assert.ok(NEVER_CANCEL_ACTIONS.has(action), action);
    const cc = new AbortController();
    const req = api(action, {}, { signal: cc.signal });
    cc.abort(); // حتى لو مرّ signal خطأً: المحمي يكمل
    assert.deepEqual(await req, { done: true }, action);
  }
  assert.equal(classifyClientError("أُلغي الطلب", "aborted"), null);
});
