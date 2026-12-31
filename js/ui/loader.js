// مكوّن التحميل الوحيد في النظام: دائرة دوّارة (circular progress)
// تُستخدم في تحميل الصفحات والأقسام والبطاقات الثانوية والأزرار المشغولة.
import { esc } from "./dom.js?v=34";
import { t } from "../core/i18n.js?v=34";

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

// مؤشر تحميل على مستوى الصفحة أثناء التنقّل بين الأقسام.
let overlay = null;
export function showPageLoader() {
  if (typeof document === "undefined" || !document.body || typeof document.body.appendChild !== "function") return;
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "pageLoader";
    overlay.className = "page-loader hidden";
    overlay.innerHTML = loaderHtml("", "large");
    document.body.appendChild(overlay);
  }
  overlay.classList.remove("hidden");
  document.body.setAttribute && document.body.setAttribute("aria-busy", "true");
}
export function hidePageLoader() {
  if (overlay) overlay.classList.add("hidden");
  if (typeof document !== "undefined") document.body.removeAttribute && document.body.removeAttribute("aria-busy");
}
