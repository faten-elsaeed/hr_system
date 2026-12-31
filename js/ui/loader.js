// مكوّن التحميل الوحيد في النظام: دائرة دوّارة (circular progress)
// تُستخدم في تحميل الصفحات والأقسام والبطاقات الثانوية والأزرار المشغولة.
//
// قاعدة اللودر الواحد (2026-12-31): لودر واحد بس في أي لحظة. اللودر الداخلي
// (داخل المحتوى/بطاقة) له الأولوية ويكفي وحده؛ overlay الصفحة لا يظهر
// معه أبدًا، ويظهر فقط في تحميل بلا مؤشر داخلي — كتغيير صفحة
// pagination أو بحث/فلتر يعيد الجلب فوق قائمة معروضة.
import { esc } from "./dom.js?v=39";
import { t } from "../core/i18n.js?v=39";

export function loaderHtml(label, size = "") {
  const text = label == null ? t("loading") : label;
  return `<div class="hr-loader ${size}" role="status" aria-live="polite" aria-label="${esc(text)}">`
    + `<span class="hr-spinner" aria-hidden="true"></span>`
    + (text ? `<span class="hr-loader-label">${esc(text)}</span>` : "")
    + `</div>`;
}

export function pageLoaderHtml(label) {
  return `<div class="card hr-page-loader">${loaderHtml(label, "large")}</div>`;
}

// ——— تنسيق مركزي: overlay الصفحة مقابل اللودر الداخلي ———
// طلبات overlay تُعدّ مرجعيًا (طلبات متداخلة لا تُخفي بعضها)، ومراقب
// DOM يعيد التقييم كلما ظهر لودر داخلي أو اختفى أثناء طلب قائم:
// داخلي ظاهر ⇒ overlay مخفي؛ لا داخلي ⇒ overlay ظاهر (بعد مهلة قصيرة
// عند اختفاء الداخلي حتى لا يومض بين رسم المحتوى وانتهاء التحميل).
let overlay = null;
let overlayDepth = 0;
let observer = null;
let graceTimer = null;
const INLINE_GRACE_MS = 150;

function inlineLoaderVisible() {
  if (typeof document === "undefined" || !document.querySelectorAll) return false;
  for (const el of document.querySelectorAll(".hr-loader")) {
    if (overlay && overlay.contains(el)) continue;
    const visible = typeof el.checkVisibility === "function"
      ? el.checkVisibility()
      : el.offsetParent !== null || (el.getClientRects && el.getClientRects().length > 0);
    if (visible) return true;
  }
  return false;
}

function ensureOverlay() {
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "pageLoader";
    overlay.className = "page-loader hidden";
    overlay.innerHTML = loaderHtml("", "large");
    document.body.appendChild(overlay);
  }
  return overlay;
}

function paintOverlay() {
  if (typeof document === "undefined" || !document.body) return;
  if (!overlay && (overlayDepth === 0 || typeof document.body.appendChild !== "function")) {
    document.body.removeAttribute && document.body.removeAttribute("aria-busy");
    return;
  }
  const el = ensureOverlay();
  const show = overlayDepth > 0 && !inlineLoaderVisible();
  el.classList.toggle("hidden", !show);
  if (show) document.body.setAttribute && document.body.setAttribute("aria-busy", "true");
  else document.body.removeAttribute && document.body.removeAttribute("aria-busy");
}

function schedulePaint() {
  // داخلي ظهر: إخفاء فوري. داخلي اختفى والطلب قائم: مهلة قصيرة قبل
  // إظهار overlay حتى لا يومض إن كان المحتوى على وشك الظهور.
  if (inlineLoaderVisible() || overlayDepth === 0) {
    clearTimeout(graceTimer);
    graceTimer = null;
    paintOverlay();
    return;
  }
  if (graceTimer) return;
  graceTimer = setTimeout(() => { graceTimer = null; paintOverlay(); }, INLINE_GRACE_MS);
}

function watchInline() {
  if (observer || typeof globalThis.MutationObserver === "undefined" || typeof document === "undefined" || !document.body) return;
  observer = new globalThis.MutationObserver(schedulePaint);
  observer.observe(document.body, { childList: true, subtree: true });
}

export function showPageLoader() {
  if (typeof document === "undefined" || !document.body || typeof document.body.appendChild !== "function") return;
  overlayDepth++;
  watchInline();
  // طلب جديد بلا لودر داخلي (pagination/بحث/فلتر): overlay فورًا.
  // مع لودر داخلي: يبقى مخفيًا والمراقب يتابع أي تغيّر.
  clearTimeout(graceTimer);
  graceTimer = null;
  paintOverlay();
}

export function hidePageLoader() {
  overlayDepth = Math.max(0, overlayDepth - 1);
  if (overlayDepth > 0) return;
  clearTimeout(graceTimer);
  graceTimer = null;
  if (observer) { observer.disconnect(); observer = null; }
  paintOverlay();
}

// غلاف تحميل بلا مؤشر داخلي: overlay أثناء العمل ويختفي بعده حتمًا.
export async function withPageLoader(fn) {
  showPageLoader();
  try {
    return await fn();
  } finally {
    hidePageLoader();
  }
}
