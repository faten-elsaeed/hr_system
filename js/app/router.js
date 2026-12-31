// الموجّه: سجل الشاشات وتبعيات كل شاشة من المجموعات، تحميل عند الطلب
// مع حالات loading/error/retry داخل المحتوى فقط، وحارس سباق تنقّل برقم تسلسلي.
import { MODULES } from "../domain/modules-registry.js?v=19";
import { ALERT_BUNDLE } from "../domain/alerts.js?v=19";
import { state } from "../core/state.js?v=19";
import { canModule } from "../core/permissions.js?v=19";
import { dataStore, ensureCollections } from "../core/data-store.js?v=19";
import { $, esc, renderErrorCard } from "../ui/dom.js?v=19";
import { renderNav } from "../ui/nav.js?v=19";
import { renderList } from "../ui/list-engine.js?v=19";
import { renderDashboard } from "../features/dashboard.js?v=19";
import { renderReports } from "../features/reports.js?v=19";
import { renderUsers } from "../features/users-admin.js?v=19";
import { renderWhatsApp } from "../features/whatsapp.js?v=19";
import { renderMyAccount } from "../features/my-account.js?v=19";
import { renderMailbox } from "../features/mailbox.js?v=19";
import { renderAbout } from "../features/about.js?v=19";
import { icon } from "../ui/icons.js?v=19";

// تبعيات كل شاشة صراحة: لا تُجلب مجموعة إلا إذا احتاجتها الشاشة الحالية.
const SCREEN_DEPS = {
  dashboard: ["employees", "payroll", "iqamas", "leaves", "users", ...ALERT_BUNDLE],
  reports: ["employees", "settings"],
  users: ["users", "audit", "settings", "employees"],
  whatsapp: ["settings", "employees", "leaves", "payroll", "attendance", "whatsapp", ...ALERT_BUNDLE],
  my_account: ["employees", "settings", "contracts", "iqamas", "medical", "attendance", "leaves", "payroll", "documents", "custody", "employee_requests", "mailbox", "employee_movements", "discipline"],
  mailbox: ["mailbox", "employees"],
  about: []
};

export function depsFor(key) {
  let deps;
  if (key === "alerts") deps = [...ALERT_BUNDLE];
  else if (SCREEN_DEPS[key]) deps = [...SCREEN_DEPS[key]];
  else {
    const fields = MODULES[key]?.fields || [];
    deps = [key, ...(fields.some(f => f.type === "employee") ? ["employees"] : [])];
  }
  // لا نطلب مجموعة لا يراها المستخدم أصلًا (الخادم يفلتر أيضًا).
  // settings/employees استثناء: الخادم قد يمنحهما خارج صلاحيات الأقسام الظاهرة.
  return [...new Set(deps)].filter(k => k === "settings" || k === "employees" || canModule(k));
}

const SCREENS = {
  dashboard: renderDashboard,
  reports: renderReports,
  about: renderAbout,
  users: renderUsers,
  whatsapp: renderWhatsApp,
  my_account: renderMyAccount,
  mailbox: renderMailbox
};

const PAGE_SUBS = {
  dashboard: "نظرة سريعة على العاملين والتنبيهات والرواتب",
  reports: "تقارير وحاسبات التأمينات ونهاية الخدمة والإضافي",
  about: "فاتن للحلول البرمجية · إدارة وتصميم وبرمجة: المهندسة فاتن السعيد البيلي",
  users: "إضافة المستخدمين والأدوار والصلاحيات التفصيلية ونطاق الفرع والقسم",
  whatsapp: "قوالب جاهزة وروابط واتساب للعاملين مع سجل إرسال يدوي",
  my_account: "كل بياناتك وعقودك ورواتبك وعهدك وطلباتك في مكان واحد",
  mailbox: "بريد داخلي بين الإدارة والموظفين مع الرد وحالة القراءة",
  custody: "سجل العهد المسلمة لكل موظف والإقرار والإرجاع"
};

let navSeq = 0;

export function goTo(key) {
  state.module = key;
  return render();
}

export async function render() {
  try {
    await renderInner();
  } catch (err) {
    // خطأ رسم أي شاشة يظهر كبطاقة مع إعادة محاولة، ولا يرفض الوعد للمنادي.
    console.error("render", err);
    if (state.user) renderErrorCard(err, () => render());
  }
}

async function renderInner() {
  if (!state.user) return;
  if (!canModule(state.module)) state.module = "dashboard";
  const seq = ++navSeq;
  const key = state.module;
  renderNav();
  const m = MODULES[key];
  $("#pageTitle").innerHTML = icon(m.icon, 26) + " " + esc(m.title);
  document.title = m.title + " | شؤون العاملين | مدارس أجيال الحديثة الأهلية";
  $("#printTitle").textContent = m.title;
  $("#printDate").textContent = new Date().toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  $("#pageSub").textContent = PAGE_SUBS[key] || "بحث وإضافة وتعديل وتصدير وطباعة";

  const deps = depsFor(key);
  if (!dataStore.allReady(deps)) {
    $("#content").innerHTML = `<div class="card"><div class="empty">جارٍ تحميل بيانات ${esc(m.title)}…</div></div>`;
    try {
      await ensureCollections(deps);
    } catch (err) {
      if (seq !== navSeq || !state.user) return; // انتهت الجلسة أثناء التحميل
      $("#content").innerHTML = `<div class="card"><div class="empty"><p>${esc(err.message || "تعذر تحميل البيانات")}</p><button class="btn primary" id="retryLoad">إعادة المحاولة</button></div></div>`;
      const retry = $("#retryLoad");
      if (retry) retry.onclick = () => render();
      renderNav();
      return;
    }
    if (seq !== navSeq || !state.user) return; // تنقّل أحدث تجاوز هذا العرض أو انتهت الجلسة
  }

  const screen = SCREENS[key];
  if (screen) screen();
  else renderList(key);
  renderNav();
}
