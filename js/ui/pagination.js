// مكوّن pagination موحّد لكل قوائم النظام: صفحة محفوظة لكل قائمة في
// الجلسة، حجم صفحة قابل للضبط ومحفوظ على الجهاز، وأزرار سابق/التالي
// وأرقام صفحات وعدد النتائج. البحث والفلترة يعيدان للصفحة الأولى.
import { state, storageGet, storageSet } from "../core/state.js?v=51";
import { esc } from "./dom.js?v=51";
import { icon } from "./icons.js?v=51";
import { withPageLoader } from "./loader.js?v=51";

export const PAGE_SIZES = [10, 25, 50, 100];
export const DEFAULT_PAGE_SIZE = 25;

let cachedSize = null;
export function pageSize() {
  if (cachedSize) return cachedSize;
  const saved = Number(storageGet("hr_page_size"));
  cachedSize = PAGE_SIZES.includes(saved) ? saved : DEFAULT_PAGE_SIZE;
  return cachedSize;
}

export function setPageSize(size) {
  const value = PAGE_SIZES.includes(Number(size)) ? Number(size) : DEFAULT_PAGE_SIZE;
  cachedSize = value;
  storageSet("hr_page_size", String(value));
  state.pages = {};
  return value;
}

export function pageCount(total, size = pageSize()) {
  return Math.max(1, Math.ceil(Math.max(0, total) / size));
}

export function currentPage(key, total, size = pageSize()) {
  const saved = Number(state.pages?.[key]) || 1;
  return Math.min(Math.max(1, saved), pageCount(total, size));
}

export function setPage(key, page) {
  if (!state.pages) state.pages = {};
  state.pages[key] = Math.max(1, Number(page) || 1);
}

export function resetPage(key) {
  if (state.pages) delete state.pages[key];
}

// يقطع الصفوف لصفحة القائمة الحالية ويعيد بيانات العرض كاملة.
export function paginate(key, rows, size = pageSize()) {
  const total = rows.length;
  const pages = pageCount(total, size);
  const page = currentPage(key, total, size);
  setPage(key, page);
  const start = (page - 1) * size;
  return {
    rows: rows.slice(start, start + size),
    page,
    pages,
    total,
    size,
    from: total ? start + 1 : 0,
    to: Math.min(total, start + size)
  };
}

// أرقام الصفحات المعروضة: الأولى والأخيرة وحول الحالية مع فواصل.
export function pageNumbers(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const wanted = [1, page - 1, page, page + 1, pages].filter(n => n >= 1 && n <= pages);
  const unique = [...new Set(wanted)].sort((a, b) => a - b);
  const out = [];
  unique.forEach((n, i) => {
    if (i && n - unique[i - 1] > 1) out.push("…");
    out.push(n);
  });
  return out;
}

export function pagerHtml(key, total, size = pageSize()) {
  if (!total) return "";
  const page = currentPage(key, total, size);
  const pages = pageCount(total, size);
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const numbers = pageNumbers(page, pages).map(n => n === "…"
    ? `<span class="pager-gap" aria-hidden="true">…</span>`
    : `<button type="button" class="btn small pager-num${n === page ? " active" : ""}" data-pager-key="${esc(key)}" data-pager-page="${n}" ${n === page ? 'aria-current="page"' : ""} aria-label="صفحة ${n}">${n}</button>`).join("");
  return `<nav class="pager" aria-label="تصفح الصفحات">
    <span class="muted pager-range">عرض ${from}–${to} من ${total}</span>
    <button type="button" class="btn small" data-pager-key="${esc(key)}" data-pager-page="${page - 1}" ${page <= 1 ? "disabled" : ""}><span class="pager-flip">${icon("chevron-left", 14)}</span> السابق</button>
    ${numbers}
    <button type="button" class="btn small" data-pager-key="${esc(key)}" data-pager-page="${page + 1}" ${page >= pages ? "disabled" : ""}>التالي ${icon("chevron-left", 14)}</button>
    <label class="pager-size">لكل صفحة
      <select data-pager-size="${esc(key)}" aria-label="عدد السجلات في الصفحة">
        ${PAGE_SIZES.map(s => `<option value="${s}" ${s === size ? "selected" : ""}>${s}</option>`).join("")}
      </select>
    </label>
  </nav>`;
}

// يربط أزرار كل القوائم الظاهرة؛ rerender يعيد رسم الشاشة الحالية.
// تغيير الصفحة/الحجم يعيد الجلب فوق قائمة معروضة بلا لودر داخلي،
// فيظهر overlay الصفحة أثناء الجلب ويختفي بعده (قاعدة اللودر الواحد).
export function bindPagers(rerender, root = document) {
  root.querySelectorAll("[data-pager-page]").forEach(b => {
    b.onclick = () => {
      if (b.disabled) return;
      setPage(b.dataset.pagerKey, Number(b.dataset.pagerPage));
      withPageLoader(() => rerender());
    };
  });
  root.querySelectorAll("[data-pager-size]").forEach(sel => {
    sel.onchange = () => {
      setPageSize(sel.value);
      withPageLoader(() => rerender());
    };
  });
}
