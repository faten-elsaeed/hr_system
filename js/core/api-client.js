// عميل API واحد لكل طلبات الخادم: مهلة 30 ثانية، فحص HTTP/JSON/شكل الرد،
// رسائل عربية، إعادة محاولة للقراءة فقط، ومعالجة مركزية لانتهاء الجلسة
// وإجبار تغيير كلمة المرور المؤقتة. عقد الطلب كما هو: POST نصي JSON
// بصيغة {...payload, action, token} حتى لا يغيّر payload الحقلين المحجوزين.
import { HR_CONFIG } from "./config.js?v=51";
import { state } from "./state.js?v=51";
import { ApiError, classifyServerMessage } from "./errors.js?v=51";
import { reportApiError } from "./error-reporter.js?v=51";

export const READ_ACTIONS = new Set(["collections", "bootstrap", "bootstrapLite", "adminBackupStatus", "adminErrorLog"]);
// إلغاء فعلي عند التنقل لطلبات قراءة القسم فقط (collections عبر مخزن البيانات).
// محمي صراحة ولا يُلغى أبدًا: الكتابة كلها (ليست قراءة)، الدخول/الجلسة،
// وحالة النسخ الاحتياطي وسجل الأخطاء وbootstrap/bootstrapLite (خلفية/جلسة)،
// وأي طلب بلا signal خارجي أصلًا. الحماية هنا حتى لو مرّر منادٍ signal خطأً.
export const NEVER_CANCEL_ACTIONS = new Set([
  "login", "logout", "changePassword", "bootstrap", "bootstrapLite",
  "adminBackupStatus", "adminErrorLog", "logClientError",
  "save", "delete", "saveUser", "deleteUser", "resetUserPassword",
  "generateEmployeeAccounts", "resetEmployeePin", "mergeDuplicateEmployees",
  "adminBackup", "adminBackupNow", "adminBackupInstallTrigger",
  "adminErrorReview", "adminErrorDigestInstallTrigger", "adminErrorDigestNow",
  "fingerprintToken", "duplicateEmployees"
]);
export const isCancellableRead = action => READ_ACTIONS.has(action) && !NEVER_CANCEL_ACTIONS.has(action);
const NO_SESSION_HANDLER = new Set(["login", "logout"]);
const NO_MUST_CHANGE_HANDLER = new Set(["login", "logout", "changePassword"]);

export function createApiClient({
  fetchImpl = (...args) => fetch(...args),
  getToken = () => state.token,
  getUrl = () => HR_CONFIG.API_URL,
  timeoutMs = 30000,
  readRetries = 1, // إعادة واحدة: مهلة+إعادة لا تتجاوز ~61 ثانية صامتة
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  onSessionExpired = null,
  onMustChange = null,
  onApiError = reportApiError
} = {}) {
  const handlers = { onSessionExpired, onMustChange };

  async function attempt(action, payload, token, externalSignal = null) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timedOut = false;
    const timer = controller ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : null;
    // إشارة التنقل/الخانة الخارجية تُلغي الطلب فعليًا من المتصفح،
    // وتُميَّز عن المهلة حتى لا تُعامل كخطأ ولا تُعاد محاولتها.
    const onExternalAbort = () => { if (controller) controller.abort(); };
    if (controller && externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else if (typeof externalSignal.addEventListener === "function") {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }
    let res;
    let text = "";
    try {
      res = await fetchImpl(getUrl(), {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8", "x-region": "ap-south-1" },
        body: JSON.stringify({ ...payload, action, token }),
        ...(controller ? { signal: controller.signal } : {})
      });
      // المهلة تشمل قراءة جسم الرد أيضًا، لا بدء الاستجابة فقط.
      try { text = await res.text(); } catch (e) {
        if (e && (e.name === "AbortError" || e.name === "TimeoutError")) throw e;
        text = "";
      }
    } catch (err) {
      if (externalSignal && externalSignal.aborted && !timedOut) {
        throw new ApiError("أُلغي الطلب لتجاوز تنقّل أحدث", { kind: "aborted", action, cause: err });
      }
      if (err && (err.name === "AbortError" || err.name === "TimeoutError")) {
        throw new ApiError("انتهت مهلة الاتصال بالخادم، تحقق من الاتصال وحاول مرة أخرى", { kind: "timeout", action, cause: err });
      }
      throw new ApiError("تعذر الاتصال بالخادم، تحقق من الإنترنت وحاول مرة أخرى", { kind: "network", action, cause: err });
    } finally {
      if (timer) clearTimeout(timer);
      if (externalSignal && typeof externalSignal.removeEventListener === "function") {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
    let out = null;
    try { out = text ? JSON.parse(text) : null; } catch (e) { out = null; }

    if (!res.ok) {
      const serverMsg = out && typeof out.error === "string" && out.error ? out.error : "";
      throw new ApiError(serverMsg || "تعذر الاتصال بالخادم (رمز " + res.status + ")، حاول مرة أخرى",
        { kind: serverMsg ? classifyServerMessage(serverMsg) : "http", action, status: res.status });
    }
    if (!out || typeof out !== "object" || typeof out.ok !== "boolean") {
      throw new ApiError("رد غير مفهوم من الخادم، حدّث الصفحة وحاول مرة أخرى", { kind: "shape", action, status: res.status });
    }
    if (!out.ok) {
      const msg = typeof out.error === "string" && out.error ? out.error : "تعذر الاتصال بالخادم";
      throw new ApiError(msg, { kind: classifyServerMessage(msg), action, status: res.status });
    }
    return out.data;
  }

  async function api(action, payload = {}, opts = {}) {
    if (!getUrl()) throw new ApiError("demo", { kind: "demo", action });
    const token = opts.token !== undefined ? opts.token : getToken();
    const maxAttempts = READ_ACTIONS.has(action) && opts.retry !== false ? readRetries + 1 : 1;
    // signal لا يُحترم إلا لقراءة قابلة للإلغاء؛ المحمي يتجاهله كليًا.
    const signal = isCancellableRead(action) && opts.signal ? opts.signal : null;
    let lastErr = null;
    for (let i = 0; i < maxAttempts; i++) {
      if (signal && signal.aborted) { lastErr = new ApiError("أُلغي الطلب لتجاوز تنقّل أحدث", { kind: "aborted", action }); break; }
      try {
        return await attempt(action, payload, token, signal);
      } catch (err) {
        lastErr = err;
        const retryable = err.kind === "network" || err.kind === "timeout" || (err.kind === "http" && err.status >= 500);
        if (!retryable || i === maxAttempts - 1) break;
        await sleep(800 * (i + 1));
      }
    }
    // معالجة مركزية مرة واحدة بعد استنفاد المحاولات، وبشرط أن التوكن
    // ما زال توكن الجلسة الحالية: رد قديم بعد خروج ودخول آخر لا يقتل الجلسة الجديدة.
    const stillCurrent = getToken() === token;
    if (stillCurrent && lastErr.kind === "must_change" && !NO_MUST_CHANGE_HANDLER.has(action) && handlers.onMustChange) {
      try { handlers.onMustChange(lastErr); } catch (e) { /* لا تحجب الخطأ الأصلي */ }
    }
    // تسجيل صامت لفشل API المهم (لا شبكة عابرة ولا جلسة منتهية ولا ملغي).
    if (action !== "logClientError" && lastErr.kind !== "aborted") { try { onApiError(lastErr, action); } catch (e) { /* لا يحجب الخطأ */ } }
    if (stillCurrent && lastErr.kind === "session" && !NO_SESSION_HANDLER.has(action) && handlers.onSessionExpired) {
      try { handlers.onSessionExpired(lastErr); } catch (e) { /* لا تحجب الخطأ الأصلي */ }
    }
    throw lastErr;
  }

  return { api, handlers };
}

export const apiClient = createApiClient();
export const api = (action, payload, opts) => apiClient.api(action, payload, opts);
export function configureApi({ onSessionExpired, onMustChange } = {}) {
  if (onSessionExpired) apiClient.handlers.onSessionExpired = onSessionExpired;
  if (onMustChange) apiClient.handlers.onMustChange = onMustChange;
}
