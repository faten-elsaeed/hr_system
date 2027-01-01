// قائمة التنقل الجانبية: بحث فوري ومجموعات قابلة للطي (accordion)
// على طريقة كروت بيضاء فوق خلفية كريمي، والمجموعة المفتوحة بنية.
// العدّادات من المجموعات المحمّلة أو عدّادات الخادم، وشارة التنبيهات
// من الحزمة المحمّلة أو alert_count القادم من الخادم.
import { MODULES, ROLE_LABELS } from "../domain/modules-registry.js?v=48";
import { ALERT_BUNDLE, allAlerts } from "../domain/alerts.js?v=48";
import { state } from "../core/state.js?v=48";
import { canModule } from "../core/permissions.js?v=48";
import { dataStore } from "../core/data-store.js?v=48";
import { apiMode, companyName } from "../core/config.js?v=48";
import { $, $$, esc } from "./dom.js?v=48";
import { goTo } from "../app/router.js?v=48";
import { icon } from "./icons.js?v=48";
import { filterNavGroups, groupIcon, nextOpenGroup, resolveOpenGroup, sortNavGroups } from "./nav-model.js?v=48";
import { t, moduleTitle, groupName, roleLabel } from "../core/i18n.js?v=48";

function navCount(key) {
  if (key === "alerts") {
    if (dataStore.allReady(ALERT_BUNDLE.filter(k => canModule(k) || k === "employees"))) return allAlerts().length;
    const fromServer = dataStore.alertCount();
    if (typeof fromServer === "number") return fromServer;
    return dataStore.isReady("alerts") ? (state.data.alerts || []).filter(a => a.status !== "مكتمل").length : null;
  }
  return dataStore.countFor(key);
}

// Accordion أحادي الفتح: مجموعة واحدة فقط مفتوحة في أي وقت.
// undefined = لم يختر المستخدم بعد (مجموعة القسم الحالي)، null = الكل مقفل.
let openGroup;
const countBadge = key => {
  const n = navCount(key);
  return n != null ? `<small class="nav-count">${n}</small>` : "";
};
const itemRow = ([k, m]) =>
  `<button class="nav-item ${state.module === k ? "active" : ""}" data-module="${k}">${icon(m.icon, 16)}<span>${esc(moduleTitle(k, m.title))}</span>${countBadge(k)}</button>`;

export function renderNav() {
  if (!state.user) return;
  const search = $("#navSearch");
  if (search && search.addEventListener && !search.dataset.bound) {
    search.dataset.bound = "1";
    search.addEventListener("input", renderNav);
  }
  const query = search ? search.value : "";
  const groups = {};
  Object.entries(MODULES).filter(([k]) => canModule(k))
    .forEach(([k, m]) => { (groups[m.group] = groups[m.group] || []).push([k, m]); });
  const visible = filterNavGroups(sortNavGroups(Object.entries(groups)), query);
  const currentGroup = MODULES[state.module]?.group;
  const searching = Boolean(query.trim());
  // أثناء البحث تظهر كل المطابقات مفتوحة؛ عند مسحه نعود لمجموعة واحدة.
  const isOpen = group =>
    searching || group === resolveOpenGroup(openGroup, currentGroup);

  $("#sideNav").innerHTML = visible.length ? visible.map(([group, items]) => {
    if (items.length === 1) {
      const [k, m] = items[0];
      return `<button class="nav-card ${state.module === k ? "active" : ""}" data-module="${k}">${icon(m.icon, 18)}<span>${esc(moduleTitle(k, m.title))}</span>${countBadge(k)}</button>`;
    }
    const open = isOpen(group);
    // العناصر موجودة دائمًا في DOM والفتح/القفل بكلاس فقط، حتى يعمل
    // أنيميشن الارتفاع في CSS دون إعادة رسم تقتله.
    return `<div class="nav-group ${open ? "open" : ""}" data-group-wrap="${esc(group)}">
      <button class="nav-card nav-group-head ${open ? "open-head" : ""}" data-group="${esc(group)}" aria-expanded="${open}">${icon(groupIcon(group), 18)}<span>${esc(groupName(group))}</span>${icon("chevron-left", 16, "nav-chevron")}</button>
      <div class="nav-items-wrap" ${open ? "" : "inert"}><div class="nav-items">${items.map(itemRow).join("")}</div></div>
    </div>`;
  }).join("") : `<p class="nav-empty">${esc(t("noMenuMatch"))}</p>`;

  $$("#sideNav [data-module]").forEach(b => b.onclick = () => {
    state.search = ""; state.statusFilter = "";
    $("#sidebar").classList.remove("open");
    goTo(b.dataset.module);
  });
  $$("#sideNav [data-group]").forEach(b => b.onclick = () => {
    if (searching) return; // أثناء البحث المطابقات مفتوحة كلها
    openGroup = nextOpenGroup(openGroup, currentGroup, b.dataset.group);
    // تبديل الكلاسات فقط دون إعادة رسم: المفتوحة سابقًا تقفل بأنيميشن
    // والجديدة تفتح بأنيميشن في نفس الوقت.
    $$("#sideNav .nav-group").forEach(wrap => {
      const open = wrap.dataset.groupWrap === openGroup;
      wrap.classList.toggle("open", open);
      const head = wrap.querySelector(".nav-group-head");
      head.classList.toggle("open-head", open);
      head.setAttribute("aria-expanded", String(open));
      wrap.querySelector(".nav-items-wrap").toggleAttribute("inert", !open);
    });
  });
  $("#userChip").innerHTML = `<b>${esc(state.user.display_name || state.user.username)}</b><br><span>${esc(state.user.username)} • ${esc(roleLabel(state.user.role, ROLE_LABELS[state.user.role]))}</span>`;
  const ac = navCount("alerts"); const badge = $("#alertCount"); badge.textContent = ac != null ? (ac > 99 ? "99+" : ac) : "…"; badge.classList.toggle("hidden", !ac);
  const mc = dataStore.mailCount(); const mb = $("#mailCount"); if (mb) { mb.textContent = mc != null ? (mc > 99 ? "99+" : mc) : "…"; mb.classList.toggle("hidden", !mc); }
  $("#modeBadge").textContent = apiMode() ? t("systemName") : t("demoMode");
  $("#companyName").textContent = companyName();
}
