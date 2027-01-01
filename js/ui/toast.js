// تنبيهات عابرة ومنع الإرسال المزدوج ومعالجة أخطاء موحدة للمعالجات.
import { $ } from "./dom.js?v=47";
import { errorMessage } from "../core/errors.js?v=47";

let toastTimer = null;
export function toast(msg) {
  const t = $("#toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 3600);
}

const busyKeys = new Set();

// يشغّل عملية مرة واحدة: نقرة ثانية أثناء التنفيذ تُتجاهل، والزر يُعطَّل مؤقتًا.
// target: عنصر زر أو مفتاح نصي لعمليات بلا زر ثابت.
export async function withBusy(target, fn) {
  const key = typeof target === "string" ? target : null;
  const el = target && typeof target === "object" ? target : null;
  if (key && busyKeys.has(key)) return undefined;
  if (el && el.dataset && el.dataset.busy === "1") return undefined;
  if (key) busyKeys.add(key);
  if (el) {
    if (el.dataset) el.dataset.busy = "1";
    el.disabled = true;
    el.setAttribute && el.setAttribute("aria-busy", "true");
  }
  try {
    return await fn();
  } finally {
    if (key) busyKeys.delete(key);
    if (el) {
      if (el.dataset) delete el.dataset.busy;
      el.disabled = false;
      el.removeAttribute && el.removeAttribute("aria-busy");
    }
  }
}

// يلفّ معالجًا غير متزامن حتى لا يفشل بصمت: الخطأ يظهر Toast عربيًا.
export function guardHandler(fn, fallback) {
  return async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err && err.kind === "aborted") return undefined; // إلغاء تنقّل: لا toast
      toast(errorMessage(err, fallback));
      return undefined;
    }
  };
}
