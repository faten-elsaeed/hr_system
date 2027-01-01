// نقطة الدخول الوحيدة: إقلاع التطبيق والدخول والخروج واستعادة الجلسة.
// البيانات لا تُجلب كلها عند الدخول؛ كل شاشة تطلب مجموعاتها عند فتحها.
import { apiMode, demoMode } from "./core/config.js?v=54";
import { state, setToken, saveUserLocal, loadUserLocal, clearSessionLocal } from "./core/state.js?v=54";
import { api, configureApi } from "./core/api-client.js?v=54";
import { installErrorReporting } from "./core/error-reporter.js?v=54";
import { dataStore, ensureCollections } from "./core/data-store.js?v=54";
import { setDemoAdapter } from "./core/repository.js?v=54";
import { canModule } from "./core/permissions.js?v=54";
import { mustChangeFlag, normalizeLoginId } from "./core/validation.js?v=54";
import { errorMessage } from "./core/errors.js?v=54";
import { $ } from "./ui/dom.js?v=54";
import { MODULES } from "./domain/modules-registry.js?v=54";
import { toast, withBusy, guardHandler } from "./ui/toast.js?v=54";
import { closeModal } from "./ui/modal.js?v=54";
import { renderNav } from "./ui/nav.js?v=54";
import { render, goTo, depsFor, initHashRouting, restoreRouteFromHash } from "./app/router.js?v=54";
import { hydrateIcons, icon } from "./ui/icons.js?v=54";
import { applyLang, setLang, lang, t } from "./core/i18n.js?v=54";
import { storageGet, storageSet } from "./core/state.js?v=54";
import { getSettingRaw } from "./domain/settings.js?v=54";
import { printDisplayed } from "./ui/list-engine.js?v=54";
import { esc } from "./ui/dom.js?v=54";

// حارس تنفيذ مزدوج: استرداد حارس الإقلاع قد يعيد استيراد هذه الوحدة
// بمعامل كسر كاش؛ المعالجات بالتعيين تُستبدل بأمان، لكن استعادة الجلسة
// ومستمع لوحة المفاتيح يجب ألا يتكررا.
const hrMainAlreadyStarted = typeof window !== "undefined" && window.__hrMainStarted;
if (typeof window !== "undefined") window.__hrMainStarted = true;

// مراقبة الأخطاء من أول لحظة: تسجيل صامت مجمّع بلا إزعاج.
installErrorReporting();
// اللغة والوضع الليلي من اختيار محفوظ على الجهاز.
if (document.documentElement && document.documentElement.dataset) document.documentElement.dataset.theme = storageGet("hr_theme") === "dark" ? "dark" : "light";
applyLang();
// الأيقونات تجميلية: فشلها لا يمنع ربط الدخول أبدًا.
try { hydrateIcons(); } catch (e) { console.warn("hydrateIcons", e); }
let demoModule = null;
async function ensureDemo() {
  if (!demoModule) {
    demoModule = await import("./domain/demo-data.js?v=54"); // كسول: تجريبي فقط
    setDemoAdapter(demoModule);
  }
  return demoModule;
}

function closeOverlays() {
  closeModal();
  $("#drawer").classList.add("hidden");
  $("#sidebar").classList.remove("open");
}

function hideBoot() {
  const boot = $("#bootView");
  if (boot) boot.classList.add("hidden");
}

function showLogin() {
  hideBoot();
  closeOverlays();
  $("#appView").classList.add("hidden");
  $("#changePassView").classList.add("hidden");
  $("#loginView").classList.remove("hidden");
  const pass = $("#loginPass");
  if (pass) pass.value = "";
}

export function showChangePassword(user) {
  if (user) state.user = user;
  hideBoot();
  closeOverlays();
  $("#loginView").classList.add("hidden");
  $("#appView").classList.add("hidden");
  $("#changePassView").classList.remove("hidden");
  const f = $("#cpCurrent");
  if (f) f.focus();
}

function enterApp(user) {
  hideBoot();
  state.user = user;
  restoreRouteFromHash(); // تحديث/رابط مباشر: ابقَ في القسم المطلوب
  $("#loginView").classList.add("hidden");
  $("#changePassView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  $("#demoBox").classList.toggle("hidden", apiMode());
  const rendered = render();
  // شارة التنبيهات بالخلفية بعد أول رسم دون حجب الدخول (يُدمج مع طلب الشاشة إن لزم).
  if (apiMode() && canModule("alerts")) {
    const epochAtStart = dataStore.epoch();
    dataStore.fetchSummary()
      .then(summary => summary ? null : ensureCollections(depsFor("alerts"), { background: true })) // شارة الشريط العلوي: خلفية محمية
      .then(() => { if (epochAtStart === dataStore.epoch() && state.user === user) renderNav(); })
      .catch(() => {});
  }
  return rendered;
}

// انتهاء جلسة مركزي: مسح محلي ورجوع لشاشة الدخول فورًا.
let sessionExpiredShown = false;
function onSessionExpired() {
  const wasInApp = Boolean(state.user);
  clearSessionLocal();
  state.user = null;
  state.module = "dashboard";
  state.search = "";
  state.statusFilter = "";
  dataStore.reset();
  showLogin();
  if (wasInApp && !sessionExpiredShown) {
    sessionExpiredShown = true;
    toast("انتهت الجلسة، سجل الدخول من جديد");
    setTimeout(() => { sessionExpiredShown = false; }, 4000);
  }
}

function onMustChange() {
  // حتى بلا مستخدم في الذاكرة (توكن محفوظ فقط): شاشة التغيير مباشرة،
  // لا وميض دخول ولا لودر إقلاع عالق.
  showChangePassword(state.user || loadUserLocal() || undefined);
}

configureApi({ onSessionExpired, onMustChange });
initHashRouting(); // رجوع/أمام المتصفح بين الأقسام

$("#loginForm").onsubmit = async e => {
  e.preventDefault();
  $("#loginError").textContent = "";
  const username = $("#loginUser").value.trim();
  const password = $("#loginPass").value;
  const btn = $("#loginForm button[type=submit], #loginForm button");
  const oldText = btn ? btn.textContent : "";
  try {
    await withBusy(btn, async () => {
      if (btn) btn.textContent = "جارٍ تسجيل الدخول…";
      try {
        // كل دخول يبدأ من كاش نظيف وجيل جديد: لا بيانات جلسة سابقة ولا ردودها.
        dataStore.reset();
        state.user = null;
        if (apiMode()) {
          const out = await api("login", { username, password });
          if (!out || !out.user || typeof out.token !== "string" || !out.token) {
            throw new Error("رد غير مفهوم من الخادم، حاول مرة أخرى");
          }
          const tokenSaved = setToken(out.token);
          const userSaved = saveUserLocal(out.user);
          if (!tokenSaved || !userSaved) {
            toast("تعذر حفظ الجلسة على هذا الجهاز، ستعمل الآن لكن تحديث الصفحة سيطلب تسجيل الدخول من جديد");
          }
          if (mustChangeFlag(out.must_change_password) || mustChangeFlag(out.user.must_change_password)) {
            showChangePassword(out.user);
            return;
          }
          // توافق رجعي: خادم قديم يرفق كل البيانات مع الدخول — نستخدمها كما هي.
          if (out.data && Object.keys(out.data).length) dataStore.seedAll(out.data);
          await enterApp(out.user);
        } else if (demoMode()) {
          const demo = await ensureDemo();
          const data = demo.loadDemo();
          const user = (data.users || []).find(u => {
            if (u.status !== "نشط") return false;
            const emp = (data.employees || []).find(x => x.id === u.employee_id) || {};
            return [u.username, emp.national_id, emp.mobile].some(v =>
              v && (String(v).toLowerCase() === username.toLowerCase() || normalizeLoginId(v) === normalizeLoginId(username)));
          });
          if (!user || password !== (user.demo_password || "demo123")) throw new Error("بيانات الدخول التجريبية غير صحيحة");
          user.last_login_at = new Date().toLocaleString("ar-SA-u-nu-latn");
          dataStore.seedAll(data);
          demo.saveDemo(data);
          await enterApp(user);
        } else {
          throw new Error("النظام غير مربوط بالخادم، راجع مدير النظام");
        }
      } finally {
        if (btn) btn.textContent = oldText;
      }
    });
  } catch (err) {
    $("#loginError").textContent = errorMessage(err);
  } finally {
    $("#loginPass").value = ""; // كلمة المرور لا تبقى في الحقل بعد المحاولة
  }
};

async function doLogout() {
  const token = state.token;
  // مسح محلي فوري دون انتظار الشبكة، وإلغاء الجلسة على الخادم بالخلفية.
  clearSessionLocal();
  state.user = null;
  state.module = "dashboard";
  state.search = "";
  state.statusFilter = "";
  dataStore.reset();
  showLogin();
  if (apiMode() && token) api("logout", {}, { token }).catch(() => {});
}
$("#logoutBtn").onclick = guardHandler(doLogout);
$("#cpLogoutBtn").onclick = guardHandler(doLogout);

$("#changePassForm").onsubmit = async e => {
  e.preventDefault();
  $("#cpError").textContent = "";
  const current = $("#cpCurrent").value, newPass = $("#cpNew").value, confirm = $("#cpConfirm").value;
  const btn = $("#changePassForm button[type=submit]"), oldText = btn ? btn.textContent : "";
  if (newPass.length < 6) { $("#cpError").textContent = "كلمة المرور الجديدة 6 حروف على الأقل"; return; }
  if (newPass !== confirm) { $("#cpError").textContent = "تأكيد كلمة المرور غير مطابق للجديدة"; return; }
  if (newPass === current) { $("#cpError").textContent = "كلمة المرور الجديدة يجب أن تختلف عن المؤقتة"; return; }
  try {
    await withBusy(btn, async () => {
      if (btn) btn.textContent = "جارٍ التغيير…";
      try {
        await api("changePassword", { currentPassword: current, newPassword: newPass });
        if (state.user) {
          state.user = { ...state.user, must_change_password: false };
          if (!saveUserLocal(state.user)) toast("تعذر حفظ الجلسة على هذا الجهاز، تحديث الصفحة قد يطلب تسجيل الدخول من جديد");
        }
        $("#cpCurrent").value = ""; $("#cpNew").value = ""; $("#cpConfirm").value = "";
        await enterApp(state.user); // الشاشة تجلب بياناتها عند الطلب
      } finally {
        if (btn) btn.textContent = oldText;
      }
    });
  } catch (err) {
    $("#cpError").textContent = errorMessage(err);
  }
};

// معالجا الدخول وتغيير كلمة المرور مربوطان: حرّر أي إرسال حجزه حارس الإقلاع.
if (typeof window !== "undefined" && window.__hrMarkReady) window.__hrMarkReady();

$("#menuBtn").onclick = () => {
  const open = $("#sidebar").classList.toggle("open");
  $("#menuBtn").setAttribute("aria-expanded", String(open));
};
if (!hrMainAlreadyStarted) document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeOverlays();
    $("#menuBtn").setAttribute("aria-expanded", "false");
  }
});
$("#modalClose").onclick = closeModal;
$("#modal").onclick = e => { if (e.target.id === "modal") closeModal(); };
$("#drawerClose").onclick = () => $("#drawer").classList.add("hidden");
$("#drawer").onclick = e => { if (e.target.id === "drawer") $("#drawer").classList.add("hidden"); };
$("#printBtn").onclick = () => {
  if (printDisplayed()) return;
  $("#printTitle").textContent = MODULES[state.module].title;
  $("#printDate").textContent = new Date().toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
  window.print();
};
$("#mailBtn").onclick = () => goTo("mailbox");
$("#alertsBtn").onclick = () => {
  const count = $("#alertCount").textContent;
  openInfoModal(t("notifications"),
    `<p><b>${esc(count)}</b> ${esc(t("alertsSummary"))}</p>
     <div class="toolbar"><button class="btn primary" id="goAlertsBtn">${esc(t("openAlerts"))}</button></div>`);
  const go = $("#goAlertsBtn");
  if (go) go.onclick = () => { closeModal(); goTo("alerts"); };
};
function openInfoModal(title, html) {
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = html;
  $("#modal").classList.remove("hidden");
}
function paintThemeBtn() {
  const dark = document.documentElement?.dataset?.theme === "dark";
  $("#themeBtn").innerHTML = icon(dark ? "sun" : "moon", 19);
  $("#themeBtn").setAttribute("aria-pressed", String(dark));
}
paintThemeBtn();
$("#themeBtn").onclick = () => {
  const next = document.documentElement?.dataset?.theme === "dark" ? "light" : "dark";
  if (document.documentElement?.dataset) document.documentElement.dataset.theme = next;
  storageSet("hr_theme", next);
  paintThemeBtn();
};
$("#langBtn").onclick = () => {
  setLang(lang() === "en" ? "ar" : "en");
  if (state.user) render();
};
$("#contactBtn").onclick = () => {
  const contacts = getSettingRaw("hr_contacts").trim();
  const lines = contacts ? contacts.split(/\n+/).map(x => x.trim()).filter(Boolean) : [];
  const html = lines.length
    ? lines.map(line => {
        const digits = line.replace(/[^0-9]/g, "");
        const wa = digits.length >= 9 ? `<a class="btn primary" target="_blank" rel="noopener noreferrer" href="https://wa.me/${digits.startsWith("966") ? digits : "966" + digits.replace(/^0/, "")}">WhatsApp</a>` : "";
        return `<div class="alert-item"><div style="flex:1"><b>${esc(line)}</b></div>${wa}</div>`;
      }).join("")
    : `<p class="muted">${esc(t("contactEmpty"))}</p>`;
  openInfoModal(t("contactTitle"), html);
};
if (demoMode()) {
  $("#demoBox").innerHTML = "<b>وضع تجريبي ببيانات وهمية</b><span>admin / hr / payroll / manager / viewer — كلمة المرور: demo123</span>";
} else if (!apiMode()) {
  $("#demoBox").innerHTML = "<b>النظام غير مربوط بالخادم</b><span>راجع مدير النظام قبل تسجيل الدخول.</span>";
}

if (!hrMainAlreadyStarted && (!apiMode() || !state.token)) showLogin();

// استعادة الجلسة: إظهار التطبيق فورًا بالمستخدم المحفوظ، والتحقق والعدّادات
// والإعدادات من bootstrapLite بالخلفية؛ خادم قديم يرجع بنا لمسار bootstrap.
(async () => {
  if (hrMainAlreadyStarted || !apiMode() || !state.token) return;
  const tokenAtStart = state.token;
  const epochAtStart = dataStore.epoch();
  // حارس سباق: خروج/دخول آخر أثناء الطلب يجعل الرد قديمًا فيُهمل كليًا
  // قبل لمس state.user أو التخزين المحلي أو الكاش.
  const stillCurrent = () => state.token === tokenAtStart && dataStore.epoch() === epochAtStart;
  const saved = loadUserLocal();
  if (saved && mustChangeFlag(saved.must_change_password)) { showChangePassword(saved); return; }
  if (saved) enterApp(saved);
  try {
    const lite = await api("bootstrapLite", {});
    if (!stillCurrent()) return;
    if (!lite || !lite.user) throw new Error("session");
    if (!saveUserLocal(lite.user)) toast("تعذر حفظ الجلسة على هذا الجهاز، تحديث الصفحة قد يطلب تسجيل الدخول من جديد");
    if (Array.isArray(lite.settings)) dataStore.setRows("settings", lite.settings);
    dataStore.setCounts(lite.counts, typeof lite.alert_count === "number" ? lite.alert_count : undefined);
    if (typeof lite.mail_unread_count === "number") dataStore.setMailCount(lite.mail_unread_count);
    if (lite.effective_permissions) state.effectivePermissions = lite.effective_permissions;
    if (!saved) await enterApp(lite.user);
    else { state.user = lite.user; renderNav(); }
  } catch (err) {
    if (!stillCurrent()) return; // جلسة أحدث تولّت الأمر
    if (err && err.kind === "unknown_action") {
      // خادم قديم: أول طلب مجموعات سيرجع إلى bootstrap مرة واحدة.
      if (saved) {
        try { await ensureCollections(depsFor(state.module), { background: true }); if (stillCurrent()) render(); } // استعادة جلسة: محمية
        catch (e) { if (!e || e.kind !== "session") toast("تعذر تحميل البيانات مؤقتًا، جلستك محفوظة — حدّث الصفحة للمحاولة"); }
      } else {
        onSessionExpired();
      }
      return;
    }
    if (err && err.kind === "session") return; // المعالج المركزي تولّى الأمر
    if (err && err.kind === "must_change") return;
    console.warn("bootstrapLite", err);
    if (saved) toast("تعذر تحميل البيانات مؤقتًا، جلستك محفوظة — حدّث الصفحة للمحاولة");
    else showLogin();
  }
})();
