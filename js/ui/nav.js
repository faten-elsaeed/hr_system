// قائمة التنقل الجانبية: بحث فوري ومجموعات قابلة للطي (accordion)
// على طريقة كروت بيضاء فوق خلفية كريمي، والمجموعة المفتوحة بنية.
// العدّادات من المجموعات المحمّلة أو عدّادات الخادم، وشارة التنبيهات
// من الحزمة المحمّلة أو alert_count القادم من الخادم.
import { MODULES, ROLE_LABELS } from "../domain/modules-registry.js?v=21";
import { ALERT_BUNDLE, allAlerts } from "../domain/alerts.js?v=21";
import { state } from "../core/state.js?v=21";
import { canModule } from "../core/permissions.js?v=21";
import { dataStore } from "../core/data-store.js?v=21";
import { apiMode, companyName } from "../core/config.js?v=21";
import { $, $$, esc } from "./dom.js?v=21";
import { goTo } from "../app/router.js?v=21";
import { icon } from "./icons.js?v=21";
import { filterNavGroups, groupIcon, sortNavGroups } from "./nav-model.js?v=21";

function navCount(key) {
  if (key === "alerts") {
    if (dataStore.allReady(ALERT_BUNDLE.filter(k => canModule(k) || k === "employees"))) return allAlerts().length;
    const fromServer = dataStore.alertCount();
    if (typeof fromServer === "number") return fromServer;
    return dataStore.isReady("alerts") ? (state.data.alerts || []).filter(a => a.status !== "مكتمل").length : null;
  }
  return dataStore.countFor(key);
}

// حالة الطي داخل الجلسة فقط؛ null يعني الافتراضي: مجموعة القسم الحالي مفتوحة
let openGroups = null;
const countBadge = key => {
  const n = navCount(key);
  return n != null ? `<small class="nav-count">${n}</small>` : "";
};
const itemRow = ([k, m]) =>
  `<button class="nav-item ${state.module === k ? "active" : ""}" data-module="${k}">${icon(m.icon, 16)}<span>${esc(m.title)}</span>${countBadge(k)}</button>`;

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
  const isOpen = group =>
    Boolean(query.trim()) || (openGroups ? openGroups.has(group) : group === currentGroup);

  $("#sideNav").innerHTML = visible.length ? visible.map(([group, items]) => {
    if (items.length === 1) {
      const [k, m] = items[0];
      return `<button class="nav-card ${state.module === k ? "active" : ""}" data-module="${k}">${icon(m.icon, 18)}<span>${esc(m.title)}</span>${countBadge(k)}</button>`;
    }
    const open = isOpen(group);
    return `<div class="nav-group ${open ? "open" : ""}">
      <button class="nav-card nav-group-head ${open ? "active" : ""}" data-group="${esc(group)}" aria-expanded="${open}">${icon(groupIcon(group), 18)}<span>${esc(group)}</span>${icon(open ? "chevron-up" : "chevron-left", 16, "nav-chevron")}</button>
      ${open ? `<div class="nav-items">${items.map(itemRow).join("")}</div>` : ""}
    </div>`;
  }).join("") : `<p class="nav-empty">لا توجد أقسام مطابقة للبحث</p>`;

  $$("#sideNav [data-module]").forEach(b => b.onclick = () => {
    state.search = ""; state.statusFilter = "";
    $("#sidebar").classList.remove("open");
    goTo(b.dataset.module);
  });
  $$("#sideNav [data-group]").forEach(b => b.onclick = () => {
    if (!openGroups) openGroups = new Set(currentGroup ? [currentGroup] : []);
    openGroups.has(b.dataset.group) ? openGroups.delete(b.dataset.group) : openGroups.add(b.dataset.group);
    renderNav();
  });
  $("#userChip").innerHTML = `<b>${esc(state.user.display_name || state.user.username)}</b><br><span>${esc(state.user.username)} • ${esc(ROLE_LABELS[state.user.role] || state.user.role)}</span>`;
  const ac = navCount("alerts"); $("#alertCount").textContent = ac != null ? ac : "…";
  $("#modeBadge").textContent = apiMode() ? "نظام شؤون العاملين" : "وضع تجريبي";
  $("#companyName").textContent = companyName();
}
