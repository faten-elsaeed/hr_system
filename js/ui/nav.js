// قائمة التنقل الجانبية وعدّاداتها: من المجموعات المحمّلة أو عدّادات الخادم،
// وشارة التنبيهات من الحزمة المحمّلة أو alert_count القادم من الخادم.
import { MODULES, ROLE_LABELS } from "../domain/modules-registry.js?v=20";
import { ALERT_BUNDLE, allAlerts } from "../domain/alerts.js?v=20";
import { state } from "../core/state.js?v=20";
import { canModule } from "../core/permissions.js?v=20";
import { dataStore } from "../core/data-store.js?v=20";
import { apiMode, companyName } from "../core/config.js?v=20";
import { $, $$, esc } from "./dom.js?v=20";
import { goTo } from "../app/router.js?v=20";
import { icon } from "./icons.js?v=20";

function navCount(key) {
  if (key === "alerts") {
    if (dataStore.allReady(ALERT_BUNDLE.filter(k => canModule(k) || k === "employees"))) return allAlerts().length;
    const fromServer = dataStore.alertCount();
    if (typeof fromServer === "number") return fromServer;
    return dataStore.isReady("alerts") ? (state.data.alerts || []).filter(a => a.status !== "مكتمل").length : null;
  }
  return dataStore.countFor(key);
}

export function renderNav(){
 if(!state.user)return;
 const groups={};Object.entries(MODULES).filter(([k])=>canModule(k)).forEach(([k,m])=>{(groups[m.group]=groups[m.group]||[]).push([k,m])});
 const groupOrder=["الرئيسية","إدارة النظام"];const sortedGroups=Object.entries(groups).sort((a,b)=>{const ia=groupOrder.indexOf(a[0]),ib=groupOrder.indexOf(b[0]);return (ia<0?99:ia)-(ib<0?99:ib)});
 $("#sideNav").innerHTML=sortedGroups.map(([g,items])=>`<div class="side-nav-group">${esc(g)}</div>`+items.map(([k,m])=>`<button class="nav-btn ${state.module===k?"active":""}" data-module="${k}"><span>${icon(m.icon,19)}${esc(m.title)}</span>${navCount(k)!=null?`<small>${navCount(k)}</small>`:""}</button>`).join("")).join("");
 $$("#sideNav [data-module]").forEach(b=>b.onclick=()=>{state.search="";state.statusFilter="";$("#sidebar").classList.remove("open");goTo(b.dataset.module)});
 $("#userChip").innerHTML=`<b>${esc(state.user.display_name||state.user.username)}</b><br><span>${esc(state.user.username)} • ${esc(ROLE_LABELS[state.user.role]||state.user.role)}</span>`;
 const ac=navCount("alerts");$("#alertCount").textContent=ac!=null?ac:"…";
 $("#modeBadge").textContent=apiMode()?"نظام شؤون العاملين":"وضع تجريبي";
 $("#companyName").textContent=companyName();
}
