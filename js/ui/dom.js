// أدوات DOM وتنسيق عامة.
export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];
export const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const uid = p => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export const addDays = (d, n) => { const x = new Date(d || today()); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
export const daysUntil = d => d ? Math.ceil((new Date(d) - new Date(today())) / 86400000) : 9999;
export const fmtMoney = v => Number(v || 0).toLocaleString("ar-SA-u-nu-latn", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ر.س";
export const fmtDate = d => d ? new Date(d + "T00:00:00").toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { year: "numeric", month: "short", day: "numeric" }) : "—";

export async function copyText(t) {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = t;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) { /* تجاهل */ }
    ta.remove();
    return ok;
  }
}

// بطاقة خطأ رسم موحدة مع زر إعادة محاولة — الشاشة لا تموت بصمت أبدًا.
export function renderErrorCard(err, retryFn) {
  const content = $("#content");
  if (!content) return;
  content.innerHTML = `<div class="card"><div class="empty"><p>حدث خطأ أثناء عرض هذه الشاشة: ${esc(err?.message || err || "خطأ غير متوقع")}</p><button class="btn primary" id="retryRender">إعادة المحاولة</button></div></div>`;
  const btn = $("#retryRender");
  if (btn && retryFn) btn.onclick = () => { Promise.resolve().then(retryFn).catch(() => {}); };
}
