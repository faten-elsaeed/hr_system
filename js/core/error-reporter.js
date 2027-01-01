// مراقبة أخطاء الواجهة: تسجيل صامت مجمّع بلا أسرار وبلا إزعاج.
// يلتقط أخطاء النافذة والوعود المرفوضة وفشل طلبات API المهم، ويرسل
// ملخصًا آمنًا فقط (رسالة منقّاة + سياق + إصدار) إلى أكشن logClientError.
// حدود ضد الإغراق: نفس البصمة مرة كل دقيقة، 5 في الدقيقة، 20 في الجلسة.
import { HR_CONFIG, APP_VERSION } from "./config.js?v=47";
import { state } from "./state.js?v=47";

export const ERROR_REPORT_LIMITS = { perMinute: 5, perSession: 20, dedupeMs: 60000 };

// أخطاء متوقعة/عابرة لا تستحق التسجيل أصلًا.
const IGNORED_RE = /ResizeObserver loop|Script error\.?$|Load failed|NetworkError|Failed to fetch|انتهت الجلسة|يجب تغيير كلمة المرور|بيانات الدخول غير صحيحة/;

export function sanitizeErrorMessage(message) {
  let msg = String(message || "خطأ غير معروف").replace(/\s+/g, " ").trim();
  // حذف أي شيء يشبه سرًا أو رابطًا بمعاملات أو بريدًا أو رقمًا طويلًا.
  msg = msg
    .replace(/https?:\/\/\S+/g, "[رابط]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[بريد]")
    .replace(/\b\d{9,}\b/g, "[رقم]")
    .replace(/(token|password|secret|pepper)\s*[:=]\s*\S+/gi, "$1=[محذوف]");
  return msg.slice(0, 300);
}

// بصمة تجميع ثابتة: نفس الرسالة والسياق = نفس المجموعة على الخادم.
export function errorFingerprint(source, context, message) {
  const base = [source, context, sanitizeErrorMessage(message)].join("|").toLowerCase();
  let h1 = 5381, h2 = 52711;
  for (let i = 0; i < base.length; i++) {
    const c = base.charCodeAt(i);
    h1 = ((h1 << 5) + h1 + c) >>> 0;
    h2 = ((h2 << 5) + h2 + c) >>> 0;
  }
  return "fp_" + h1.toString(36) + h2.toString(36);
}

export function classifyClientError(message, kind) {
  const msg = String(message || "");
  if (IGNORED_RE.test(msg)) return null; // تجاهل كامل
  if (kind === "network" || kind === "session" || kind === "must_change" || kind === "demo" || kind === "aborted") return null;
  if (kind === "timeout") return "منخفضة";
  if (kind === "server" || kind === "http" || kind === "shape" || kind === "unknown_action") return "عالية";
  return "متوسطة";
}

export function createErrorReporter({
  send = null,
  now = () => Date.now(),
  limits = ERROR_REPORT_LIMITS
} = {}) {
  const seen = new Map(); // fingerprint -> آخر إرسال
  let sentTimes = [];
  let sentTotal = 0;

  function report({ message, context = "", severity = null, kind = "" } = {}) {
    const level = severity || classifyClientError(message, kind);
    if (!level) return false;
    const clean = sanitizeErrorMessage(message);
    const ctx = String(context || "").slice(0, 80);
    const fp = errorFingerprint("واجهة", ctx, clean);
    const t = now();
    if (seen.has(fp) && t - seen.get(fp) < limits.dedupeMs) return false;
    sentTimes = sentTimes.filter(x => t - x < 60000);
    if (sentTimes.length >= limits.perMinute || sentTotal >= limits.perSession) return false;
    seen.set(fp, t);
    sentTimes.push(t);
    sentTotal++;
    const payload = {
      fingerprint: fp,
      source: "واجهة",
      severity: level,
      message: clean,
      context: ctx,
      app_version: APP_VERSION,
      section: (typeof location !== "undefined" ? String(location.hash || "").slice(0, 60) : "")
    };
    try {
      const out = send ? send(payload) : defaultSend(payload);
      if (out && typeof out.catch === "function") out.catch(() => {});
    } catch (e) { /* التسجيل لا يكسر التجربة أبدًا */ }
    return true;
  }
  return { report };
}

function defaultSend(payload) {
  if (typeof window === "undefined" || !HR_CONFIG.API_URL) return null;
  return fetch(HR_CONFIG.API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8", "x-region": "ap-south-1" },
    body: JSON.stringify({ ...payload, action: "logClientError", token: state.token || "" }),
    keepalive: true
  });
}

export const errorReporter = createErrorReporter();
export const reportClientError = input => errorReporter.report(input);

// فشل طلب API بعد استنفاد المحاولات: المهم فقط، والشبكة العابرة تُتجاهل.
export function reportApiError(err, action) {
  if (!err) return false;
  return errorReporter.report({
    message: err.message || String(err),
    context: "api:" + String(action || err.action || ""),
    kind: err.kind || ""
  });
}

let installed = false;
export function installErrorReporting(win = typeof window !== "undefined" ? window : null) {
  if (!win || installed || typeof win.addEventListener !== "function") return false;
  installed = true;
  win.addEventListener("error", event => {
    const err = event && event.error;
    reportClientError({
      message: (err && err.message) || (event && event.message) || "خطأ في الواجهة",
      context: "window.onerror"
    });
  });
  win.addEventListener("unhandledrejection", event => {
    const reason = event && event.reason;
    // أخطاء API مرت بالفعل عبر reportApiError؛ لا نكررها من هنا.
    if (reason && reason.name === "ApiError") return;
    reportClientError({
      message: (reason && reason.message) || String(reason || "وعد مرفوض"),
      context: "unhandledrejection"
    });
  });
  return true;
}
