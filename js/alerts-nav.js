/* التنبيهات المحسوبة وقائمة التنقل الجانبية — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function computedAlerts(){
 const out=[];const push=(emp,type,title,due)=>{const d=daysUntil(due);if(d<=90)out.push({id:"calc_"+type+"_"+emp+"_"+due,employee_id:emp,alert_type:type,title,due_date:due,severity:d<0?"حرج":d<=30?"عالي":"متوسط",assignee:"شؤون العاملين",status:"نشط",days:d})};
 (state.data.contracts||[]).forEach(x=>push(x.employee_id,"عقد","انتهاء عقد "+empName(x.employee_id),x.end_date));
 (state.data.iqamas||[]).forEach(x=>push(x.employee_id,"إقامة","انتهاء إقامة "+empName(x.employee_id),x.expiry_date));
 (state.data.work_permits||[]).forEach(x=>push(x.employee_id,"رخصة عمل","انتهاء رخصة عمل "+empName(x.employee_id),x.expiry_date));
 (state.data.passports||[]).forEach(x=>push(x.employee_id,"جواز","انتهاء جواز "+empName(x.employee_id),x.expiry_date));
 (state.data.medical||[]).forEach(x=>push(x.employee_id,"تأمين طبي","انتهاء تأمين "+empName(x.employee_id),x.end_date));
 (state.data.documents||[]).forEach(x=>push(x.employee_id,"مستند","انتهاء مستند "+empName(x.employee_id),x.expiry_date));
 (state.data.gov_tasks||[]).filter(x=>x.status!=="مكتمل").forEach(x=>push(x.employee_id,"مهمة حكومية",x.task_type+" - "+empName(x.employee_id),x.due_date));
 (state.data.custody||[]).filter(x=>x.status==="مع الموظف").forEach(x=>push(x.employee_id,"عهدة","موعد إرجاع عهدة "+x.asset_name+" - "+empName(x.employee_id),x.return_due));
 return out.sort((a,b)=>a.days-b.days);
}
function allAlerts(){return [...(state.data.alerts||[]).filter(a=>a.status!=="مكتمل"),...computedAlerts()]}
function renderNav(){
 const groups={};Object.entries(MODULES).filter(([k])=>canModule(k)).forEach(([k,m])=>{(groups[m.group]=groups[m.group]||[]).push([k,m])});
 const groupOrder=["الرئيسية","إدارة النظام"];const sortedGroups=Object.entries(groups).sort((a,b)=>{const ia=groupOrder.indexOf(a[0]),ib=groupOrder.indexOf(b[0]);return (ia<0?99:ia)-(ib<0?99:ib)});
 $("#sideNav").innerHTML=sortedGroups.map(([g,items])=>`<div class="side-nav-group">${esc(g)}</div>`+items.map(([k,m])=>`<button class="nav-btn ${state.module===k?"active":""}" data-module="${k}"><span>${m.icon} ${esc(m.title)}</span>${k==="alerts"?`<small>${allAlerts().length}</small>`:state.data[k]?`<small>${state.data[k].length}</small>`:""}</button>`).join("")).join("");
 $$("#sideNav [data-module]").forEach(b=>b.onclick=()=>{state.module=b.dataset.module;state.search="";state.statusFilter="";$("#sidebar").classList.remove("open");render()});
 $("#userChip").innerHTML=`<b>${esc(state.user.display_name||state.user.username)}</b><br><span>${esc(state.user.username)} • ${esc(ROLE_LABELS[state.user.role]||state.user.role)}</span>`;
 $("#alertCount").textContent=allAlerts().length;
 $("#modeBadge").textContent=apiMode()?"نظام شؤون العاملين":"وضع تجريبي";
 $("#companyName").textContent=window.HR_CONFIG?.COMPANY_NAME||"مدارس أجيال الحديثة الأهلية في المدينة المنورة";
}
