import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../js/core/api-client.js?v=32";

const jsonRes = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => typeof body === "string" ? body : JSON.stringify(body)
});
const noSleep = async () => {};

function client(fetchImpl, extra = {}) {
  return createApiClient({ fetchImpl, getToken: () => "tok", getUrl: () => "https://example.test/exec", sleep: noSleep, ...extra });
}

test("ترتيب الحمولة: payload لا يغيّر action/token", async () => {
  let sent;
  const { api } = client(async (url, opts) => { sent = JSON.parse(opts.body); return jsonRes({ ok: true, data: { done: true } }); });
  await api("save", { collection: "leaves", row: { id: "1" }, action: "login", token: "مزيف" });
  assert.equal(sent.action, "save");
  assert.equal(sent.token, "tok");
  assert.equal(sent.collection, "leaves");
});

test("إعادة محاولة للقراءة فقط عند فشل شبكة", async () => {
  let calls = 0;
  const { api } = client(async () => {
    calls++;
    if (calls < 2) throw new Error("network down");
    return jsonRes({ ok: true, data: { data: {} } });
  });
  await api("collections", { collections: ["employees"] });
  assert.equal(calls, 2); // أصلية + إعادة واحدة فقط (لا تعليق صامت طويل)
});

test("لا إعادة محاولة للكتابة", async () => {
  let calls = 0;
  const { api } = client(async () => { calls++; throw new Error("network down"); });
  await assert.rejects(() => api("save", { collection: "leaves", row: {} }), /تعذر الاتصال/);
  assert.equal(calls, 1);
});

test("لا إعادة محاولة عند خطأ خادم منطقي", async () => {
  let calls = 0;
  const { api } = client(async () => { calls++; return jsonRes({ ok: false, error: "إجراء غير معروف" }); });
  await assert.rejects(() => api("collections", {}), err => err.kind === "unknown_action");
  assert.equal(calls, 1);
});

test("مهلة: AbortError يصبح رسالة عربية ونوع timeout", async () => {
  const { api } = client(async () => { const e = new Error("aborted"); e.name = "AbortError"; throw e; }, { readRetries: 0 });
  await assert.rejects(() => api("bootstrap", {}), err => err.kind === "timeout" && /مهلة/.test(err.message));
});

test("HTTP وJSON وشكل رد فاسد برسائل عربية", async () => {
  let { api } = client(async () => jsonRes("<html>خطأ</html>", 500), { readRetries: 0 });
  await assert.rejects(() => api("bootstrap", {}), err => err.kind === "http" && /500/.test(err.message));

  ({ api } = client(async () => jsonRes("ليس json")));
  await assert.rejects(() => api("save", {}), err => err.kind === "shape");

  ({ api } = client(async () => jsonRes({ hello: 1 })));
  await assert.rejects(() => api("save", {}), err => err.kind === "shape");
});

test("انتهاء جلسة مركزي عدا login/logout", async () => {
  let expired = 0;
  const { api } = client(async () => jsonRes({ ok: false, error: "انتهت الجلسة، سجل الدخول من جديد" }),
    { onSessionExpired: () => expired++ });
  await assert.rejects(() => api("collections", {}), err => err.kind === "session");
  assert.equal(expired, 1);
  await assert.rejects(() => api("login", {}));
  await assert.rejects(() => api("logout", {}));
  assert.equal(expired, 1);
});

test("must-change مركزي عدا changePassword/login/logout", async () => {
  let must = 0;
  const { api } = client(async () => jsonRes({ ok: false, error: "يجب تغيير كلمة المرور المؤقتة أولًا" }),
    { onMustChange: () => must++ });
  await assert.rejects(() => api("save", {}), err => err.kind === "must_change");
  assert.equal(must, 1);
  await assert.rejects(() => api("changePassword", {}));
  assert.equal(must, 1);
});
