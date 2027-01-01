// الموجّه: سجل الشاشات وتبعيات كل شاشة من المجموعات، تحميل عند الطلب
// مع حالات loading/error/retry داخل المحتوى فقط، وحارس سباق تنقّل برقم تسلسلي.
import { MODULES } from "../domain/modules-registry.js?v=54";
import { ALERT_BUNDLE } from "../domain/alerts.js?v=54";
import { state } from "../core/state.js?v=54";
import { canModule } from "../core/permissions.js?v=54";
import { dataStore, ensureCollections } from "../core/data-store.js?v=54";
import { $, esc, renderErrorCard } from "../ui/dom.js?v=54";
import { renderNav } from "../ui/nav.js?v=54";
import { renderList } from "../ui/list-engine.js?v=54";
import { renderDashboard } from "../features/dashboard.js?v=54";
import { renderReports } from "../features/reports.js?v=54";
import { renderUsers } from "../features/users-admin.js?v=54";
import { renderWhatsApp } from "../features/whatsapp.js?v=54";
import { renderMyAccount, renderMySection } from "../features/my-account.js?v=54";
import { renderMailbox } from "../features/mailbox.js?v=54";
import { renderRequestsInbox, renderMyRequests, renderMyApprovals, renderApprovalSettings, resetChainDraft } from "../features/requests.js?v=54";
import { renderAbout } from "../features/about.js?v=54";
import { renderMySchedule, renderMyTasks, renderMyLeaveBalance, renderMyCirculars, renderSettingsCenter } from "../features/school.js?v=54";
import { icon } from "../ui/icons.js?v=54";
import { pageLoaderHtml, showPageLoader, hidePageLoader } from "../ui/loader.js?v=54";
import { t, moduleTitle, isEn } from "../core/i18n.js?v=54";

// تبعيات كل شاشة صراحة: لا تُجلب مجموعة إلا إذا احتاجتها الشاشة الحالية.
// الشاشات تطلب صفحاتها/ملخصها من الخادم بنفسها؛ لا مجموعة كاملة عند الفتح.
// الاستثناءات: settings الصغيرة، وحزمة التنبيهات المحسوبة، ومدخلات توليد
// رسائل واتساب الجاهزة (إجازات/رواتب/حضور) عند فتح قسمها فقط.
const SCREEN_DEPS = {
  dashboard: [],
  reports: ["settings"],
  users: ["settings"],
  whatsapp: ["settings", "leaves", "payroll", "attendance", ...ALERT_BUNDLE],
  my_account: ["settings"], my_profile: ["settings"], my_attendance: [], my_leaves: [],
  my_loans: [], my_payslips: [], my_custody: [], my_documents: [], my_warnings: [],
  my_evaluations: [], my_requests: [], my_approvals: [],
  my_schedule: [], my_tasks: [], my_leave_balance: ["settings"], my_circulars: [],
  settings_center: [],
  employee_requests: [], approval_settings: [],
  mailbox: [],
  about: []
};

export function depsFor(key) {
  let deps;
  if (key === "alerts") deps = [...ALERT_BUNDLE];
  else if (SCREEN_DEPS[key]) deps = [...SCREEN_DEPS[key]];
  else {
    deps = []; // قسم قائمة عام: renderList يطلب صفحة واحدة من الخادم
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
  my_profile: () => renderMySection("my_profile"),
  my_attendance: () => renderMySection("my_attendance"),
  my_leaves: () => renderMySection("my_leaves"),
  my_loans: () => renderMySection("my_loans"),
  my_payslips: () => renderMySection("my_payslips"),
  my_custody: () => renderMySection("my_custody"),
  my_documents: () => renderMySection("my_documents"),
  my_warnings: () => renderMySection("my_warnings"),
  my_evaluations: () => renderMySection("my_evaluations"),
  my_requests: renderMyRequests,
  my_approvals: renderMyApprovals,
  my_schedule: renderMySchedule,
  my_tasks: renderMyTasks,
  my_leave_balance: renderMyLeaveBalance,
  my_circulars: renderMyCirculars,
  settings_center: renderSettingsCenter,
  employee_requests: renderRequestsInbox,
  approval_settings: () => { resetChainDraft(); return renderApprovalSettings(); },
  mailbox: renderMailbox
};

const PAGE_SUBS = {
  dashboard: "نظرة سريعة على العاملين والتنبيهات والرواتب",
  reports: "تقارير وحاسبات التأمينات ونهاية الخدمة والإضافي",
  about: "نبذة عن نظام شؤون العاملين",
  users: "إضافة المستخدمين والأدوار والصلاحيات التفصيلية ونطاق الفرع والقسم",
  whatsapp: "قوالب جاهزة وروابط واتساب للعاملين مع سجل إرسال يدوي",
  my_account: "ملخص يومك وطلباتك وإجازاتك وعهدتك وتنبيهاتك",
  mailbox: "بريد داخلي بين الإدارة والموظفين مع الرد وحالة القراءة",
  custody: "سجل العهد المسلمة لكل موظف والإقرار والإرجاع",
  employee_requests: "صندوق واحد لكل أنواع الطلبات وخطوات اعتمادها",
  my_approvals: "الطلبات التي خطوتها الحالية بانتظار اعتمادك",
  my_requests: "طلباتك وخطوات اعتماد كل طلب",
  approval_settings: "سلاسل اعتماد كل نوع طلب والتفويضات المؤقتة",
  my_schedule: "حصصك الدراسية مرتبة بالأيام",
  my_tasks: "المهام المسندة إليك وحالتها",
  my_leave_balance: "استحقاقك السنوي والمستخدم والمتبقي",
  my_circulars: "تعاميم الإدارة الموجهة إليك وتأكيد قراءتها",
  settings_center: "كل إعدادات النظام مصنفة في مكان واحد",
  school_calendar: "الفصول الدراسية والإجازات والاختبارات",
  teacher_schedule: "حصص المعلمين بالأيام والمواد والفصول",
  bonus_deductions: "حركات تدخل مسير شهر الاستحقاق مرة واحدة",
  tasks: "مهام مسندة للموظفين بمواعيد استحقاق",
  admin_decisions: "قرارات إدارية سارية بنصها وتاريخ سريانها",
  circulars: "تعاميم للكل أو فرع أو قسم مع تأكيد القراءة"
};

let navSeq = 0;
let lastCompletedSeq = 0; // آخر عرض اكتمل وهو الأحدث وقت اكتماله

// توجيه بالهاش: القسم الحالي ينعكس في الرابط (#/employees) فيبقى عند
// التحديث، ويعمل رابطًا مباشرًا، وزرّا الرجوع/الأمام يتنقلان بين الأقسام.
// نقبل أيضًا الصيغة القديمة #employees حتى لا تنكسر روابط سابقة.
export function parseRouteHash(hash) {
  const raw = String(hash || "").replace(/^#\/?/, "").split(/[/?]/)[0];
  let key = raw;
  try { key = decodeURIComponent(raw); } catch (e) { /* هاش تالف: يُعامل كغير صالح */ }
  return MODULES[key] ? key : null;
}
export const routeHashFor = key => "#/" + key;

function syncRouteHash(key, replace) {
  if (typeof window === "undefined" || !window.history || !window.location) return;
  const target = routeHashFor(key);
  if (window.location.hash === target) return;
  try {
    if (replace) window.history.replaceState(null, "", target);
    else window.history.pushState(null, "", target);
  } catch (e) { /* بيئة بلا تاريخ: التنقّل يعمل دون رابط */ }
}

// استعادة القسم من الرابط عند الإقلاع/الدخول. قسم غير صالح أو غير مصرح
// يرجع للوحة بأمان ويُصحَّح الرابط دون إضافة خطوة تاريخ.
export function restoreRouteFromHash() {
  if (typeof window === "undefined" || !window.location) return state.module;
  const key = parseRouteHash(window.location.hash);
  if (key && (!state.user || canModule(key))) state.module = key;
  else if (window.location.hash) { state.module = "dashboard"; syncRouteHash("dashboard", true); }
  return state.module;
}

let hashRoutingReady = false;
export function initHashRouting() {
  if (hashRoutingReady || typeof window === "undefined" || !window.addEventListener) return;
  hashRoutingReady = true;
  window.addEventListener("hashchange", () => {
    if (!state.user) return; // قبل الدخول: يُستعاد الرابط عند دخول التطبيق
    const key = parseRouteHash(window.location.hash);
    if (!key) { goTo("dashboard", { replace: true }); return; }
    if (key !== state.module) goTo(key, { fromHash: true });
  });
}

export function goTo(key, opts = {}) {
  const target = MODULES[key] ? key : "dashboard";
  // مغادرة القسم تُلغي فعليًا قراءاته الجارية (لا الكتابة ولا الخلفية المحمية).
  dataStore.beginNavigation();
  state.module = target;
  if (!opts.fromHash) syncRouteHash(target, opts.replace);
  return render();
}

export async function render() {
  const seq = ++navSeq;
  try {
    await renderInner(seq);
  } catch (err) {
    if (err && err.kind === "aborted") return; // إلغاء تنقّل: صامت تمامًا
    // خطأ رسم أي شاشة يظهر كبطاقة مع إعادة محاولة، ولا يرفض الوعد للمنادي.
    // خطأ عرض تجاوزه تنقّل أحدث لا يطغى على الشاشة الحالية.
    console.error("render", err);
    if (state.user && seq === navSeq) renderErrorCard(err, () => render());
  }
}

async function renderInner(seq) {
  if (!state.user) return;
  if (!canModule(state.module)) { state.module = "dashboard"; syncRouteHash("dashboard", true); }
  const key = state.module;
  renderNav();
  const m = MODULES[key];
  $("#pageTitle").innerHTML = icon(m.icon, 26) + " " + esc(moduleTitle(key, m.title));
  document.title = moduleTitle(key, m.title) + " | " + t("appName") + " | " + t("company");
  $("#printTitle").textContent = moduleTitle(key, m.title);
  $("#printDate").textContent = new Date().toLocaleDateString(isEn() ? "en-GB" : "ar-SA-u-ca-gregory-nu-latn", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  $("#pageSub").textContent = isEn() ? t("pageSubDefault") : (PAGE_SUBS[key] || t("pageSubDefault"));

  const deps = depsFor(key);
  // مؤشر تحميل فوري عند كل تنقّل: الشاشات تطلب صفحاتها بنفسها بعد
  // التبعيات، وبدون هذا يبقى محتوى القسم السابق ظاهرًا صامتًا طوال
  // انتظار الخادم (علّق «مديرو النظام» هكذا فوق محتوى التنبيهات).
  // اللودر الداخلي أولًا: يكفي وحده، والتنسيق المركزي في loader.js
  // يمنع overlay الصفحة من الظهور معه (لودر واحد بس — قاعدة اللودر الواحد).
  $("#content").innerHTML = pageLoaderHtml(t("loading") + " — " + moduleTitle(key, m.title));
  showPageLoader();
  if (!dataStore.allReady(deps)) {
    try {
      await ensureCollections(deps);
    } catch (err) {
      if (seq !== navSeq || !state.user) { hidePageLoader(); return; } // انتهت الجلسة أثناء التحميل
      $("#content").innerHTML = `<div class="card"><div class="empty"><p>${esc(err.message || "تعذر تحميل البيانات")}</p><button class="btn primary" id="retryLoad">إعادة المحاولة</button></div></div>`;
      const retry = $("#retryLoad");
      if (retry) retry.onclick = () => render();
      renderNav();
      hidePageLoader();
      return;
    }
    if (seq !== navSeq || !state.user) { hidePageLoader(); return; } // تنقّل أحدث تجاوز هذا العرض أو انتهت الجلسة
  }

  const screen = SCREENS[key];
  try {
    if (screen) await screen();
    else await renderList(key);
  } finally { hidePageLoader(); }
  // شاشة بطيئة رسمت بعد اكتمال تنقّل أحدث: أعد رسم القسم الحالي لاستعادة
  // محتواه. أما إن كان الأحدث ما زال جاريًا فسيرسم بعدها بنفسه؛ إعادة
  // الرسم هنا كانت تلغي طلبه الجاري وتولّد حلقة إلغاء/إعادة رسم لا نهائية.
  if (seq === navSeq) lastCompletedSeq = seq;
  else if (state.user && lastCompletedSeq > seq) { await render(); return; }
  renderNav();
}
