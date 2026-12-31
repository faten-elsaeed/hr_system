// عميل API واحد لكل طلبات الخادم: مهلة 30 ثانية، فحص HTTP/JSON/شكل الرد،
// رسائل عربية، إعادة محاولة للقراءة فقط، ومعالجة مركزية لانتهاء الجلسة
// وإجبار تغيير كلمة المرور المؤقتة. عقد الطلب كما هو: POST نصي JSON
// بصيغة {...payload, action, token} حتى لا يغيّر payload الحقلين المحجوزين.
import { HR_CONFIG } from "./config.js?v=37";
import { state } from "./state.js?v=37";
import { ApiError, classifyServerMessage } from "./errors.js?v=37";
import { reportApiError } from "./error-reporter.js?v=37";

export const READ_ACTIONS = new Set(["collections", "bootstrap", "bootstrapLite", "adminBackupStatus", "adminErrorLog"]);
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

  async function attempt(action, payload, token) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let res;
    let text = "";
    try {
      res = await fetchImpl(getUrl(), {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ ...payload, action, token }),
        ...(controller ? { signal: controller.signal } : {})
      });
      // المهلة تشمل قراءة جسم الرد أيضًا، لا بدء الاستجابة فقط.
      try { text = await res.text(); } catch (e) {
        if (e && (e.name === "AbortError" || e.name === "TimeoutError")) throw e;
        text = "";
      }
    } catch (err) {
      if (err && (err.name === "AbortError" || err.name === "TimeoutError")) {
        throw new ApiError("انتهت مهلة الاتصال بالخادم، تحقق من الاتصال وحاول مرة أخرى", { kind: "timeout", action, cause: err });
      }
      throw new ApiError("تعذر الاتصال بالخادم، تحقق من الإنترنت وحاول مرة أخرى", { kind: "network", action, cause: err });
    } finally {
      if (timer) clearTimeout(timer);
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
    let lastErr = null;
    for (let i = 0; i < maxAttempts; i++) {
      try {
        return await attempt(action, payload, token);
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
    // تسجيل صامت لفشل API المهم (لا شبكة عابرة ولا جلسة منتهية).
    if (action !== "logClientError") { try { onApiError(lastErr, action); } catch (e) { /* لا يحجب الخطأ */ } }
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
