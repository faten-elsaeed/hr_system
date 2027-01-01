// لوحة المعلومات.
import { state } from "../core/state.js?v=52";
import { canModule } from "../core/permissions.js?v=52";
import { allAlerts } from "../domain/alerts.js?v=52";
import { $, $$, esc, daysUntil, fmtMoney, fmtDate } from "../ui/dom.js?v=52";
import { goTo } from "../app/router.js?v=52";
import { icon } from "../ui/icons.js?v=52";
import { paginate, pagerHtml, bindPagers } from "../ui/pagination.js?v=52";
import { dataStore, ensureCollections } from "../core/data-store.js?v=52";
import { ALERT_BUNDLE } from "../domain/alerts.js?v=52";

export async function renderDashboard(){
 const summary=await dataStore.fetchSummary().catch(()=>null);
 if(summary)return renderDashboardSummary(summary);
 // fallback انتقالي لخادم قديم: الحزمة المحلية كما قبل حتى نشر السكريبت.
 await ensureCollections(["employees","payroll","iqamas","leaves","users",...ALERT_BUNDLE].filter(k=>k==="employees"||canModule(k)));
 return renderDashboardLocal();
}
function renderDashboardSummary(sm){
 const active=sm.employees_active||0,saudi=sm.saudi_active||0;
 const depts=sm.departments||[],maxDept=Math.max(1,...depts.map(d=>d[1]));
 const deptPage=paginate("dash-depts",depts,8),nearest=sm.alerts_nearest||[],alertPage=paginate("dash-alerts",nearest,6),alertsTotal=sm.alerts_total||nearest.length;
 $("#content").innerHTML=`
 <div class="grid kpi">
  ${[["employees","العاملون النشطون",active],["nitaqat","السعوديون",saudi+" ("+(active?Math.round(saudi/active*100):0)+"%)"],["alerts","تنبيهات تحتاج متابعة",sm.alerts_total||0],["iqama","إقامات تنتهي خلال 90 يوم",sm.iqamas_expiring_90||0],["leaves","إجازات قيد الإجراء",sm.leaves_pending||0],["payroll","صافي آخر مسير",fmtMoney(sm.payroll_net||0)]].map(x=>`<div class="card kpi-card"><div class="icon">${icon(x[0],26)}</div><b>${esc(x[2])}</b><span>${x[1]}</span></div>`).join("")}
 </div>
 <div class="grid two" style="margin-top:1rem">
  <div class="card"><h3>العاملون حسب الإدارة</h3>${deptPage.rows.map(([k,v])=>`<div class="bar-row"><span>${esc(k)}</span><div class="bar"><i style="width:${v/maxDept*100}%"></i></div><b>${v}</b></div>`).join("")}${pagerHtml("dash-depts",depts.length,8)}</div>
  <div class="card"><h3>أقرب التنبيهات${alertsTotal>nearest.length?` <span class="muted">(أقرب ${nearest.length} من ${alertsTotal})</span>`:""}</h3>${alertPage.rows.map(a=>`<div class="alert-item ${a.severity==="حرج"?"critical":""}"><span class="dot"></span><div><b>${esc(a.title)}</b><br><span class="muted">${esc(a.alert_type)} • ${fmtDate(a.due_date)} • ${a.days<0?"منتهي منذ "+Math.abs(a.days)+" يوم":"بعد "+a.days+" يوم"}</span></div><span class="badge ${a.severity==="حرج"?"red":"amber"}" style="margin-inline-start:auto">${esc(a.severity)}</span></div>`).join("")||"<p>لا تنبيهات قريبة.</p>"}${pagerHtml("dash-alerts",nearest.length,6)}${alertsTotal>nearest.length?`<p class="muted">التصفح هنا فوق أقرب ${nearest.length} تنبيهًا فقط من إجمالي ${alertsTotal}؛ كل التنبيهات في قسم التنبيهات.</p>`:""}</div>
 </div>
 ${state.user.role==="admin"?`<div class="grid three" style="margin-top:1rem"><button class="card report-btn" data-go="users"><span><b>${icon("permissions",18)} مديرو النظام والصلاحيات</b><br><span class="muted">${sm.users_total??""} مستخدم • ${sm.admin_active??""} مدير نظام نشط • إضافة وتعديل وإيقاف وإعادة كلمة مرور</span></span><span>${icon("back",18)}</span></button><button class="card report-btn" data-go="audit"><span><b>${icon("audit",18)} سجل التدقيق</b><br><span class="muted">آخر الدخول والتعديلات والحذف وإعادة كلمات المرور</span></span><span>${icon("back",18)}</span></button><button class="card report-btn" data-go="settings"><span><b>${icon("settings",18)} الإعدادات والقواعد</b><br><span class="muted">نسب وقواعد النظام بتاريخ سريان</span></span><span>${icon("back",18)}</span></button></div>`:""}
 <div class="grid three" style="margin-top:1rem">
  ${[["contracts","contracts","العقود وقوى","متابعة التوثيق وانتهاء العقود"],["gosi","insurance","التأمينات","أجور الاشتراك وحصص العامل والمنشأة"],["payroll","payroll","الرواتب ومدد","توليد المسير وتصدير حماية الأجور"],["nitaqat","nitaqat","نطاقات","نسبة السعودة والمستهدف"],["reports","calculator","الحاسبات","GOSI ونهاية الخدمة والإضافي"],["documents","documents","المستندات","روابط المستندات الخاصة وتواريخ الانتهاء"],["whatsapp","whatsapp","خدمات واتساب","قوالب وروابط إرسال للعاملين وسجل يدوي"]].filter(x=>canModule(x[0])).map(x=>`<button class="card report-btn" data-go="${x[0]}"><span><b>${icon(x[1],18)} ${x[2]}</b><br><span class="muted">${x[3]}</span></span><span>${icon("back",18)}</span></button>`).join("")}
 </div>`;
 bindPagers(renderDashboard);
 $$("[data-go]").forEach(b=>b.onclick=()=>goTo(b.dataset.go));
}
function renderDashboardLocal(){
 const emps=state.data.employees||[],active=emps.filter(e=>e.employment_status==="نشط"),saudi=active.filter(e=>e.is_saudi==="نعم").length,alerts=allAlerts(),payroll=state.data.payroll||[];
 const lastPeriod=payroll.map(r=>r.period).filter(Boolean).sort().pop();const payrollNet=payroll.filter(r=>r.period===lastPeriod).reduce((s,r)=>s+Number(r.net||0),0);
 const depts={};active.forEach(e=>depts[e.department]=(depts[e.department]||0)+1);
 const maxDept=Math.max(1,...Object.values(depts));const deptPage=paginate("dash-depts",Object.entries(depts),8),alertPage=paginate("dash-alerts",alerts,6);
 $("#content").innerHTML=`
 <div class="grid kpi">
  ${[["employees","العاملون النشطون",active.length],["nitaqat","السعوديون",saudi+" ("+(active.length?Math.round(saudi/active.length*100):0)+"%)"],["alerts","تنبيهات تحتاج متابعة",alerts.length],["iqama","إقامات تنتهي خلال 90 يوم",(state.data.iqamas||[]).filter(x=>daysUntil(x.expiry_date)<=90).length],["leaves","إجازات قيد الإجراء",(state.data.leaves||[]).filter(x=>x.status==="قيد الإجراء").length],["payroll","صافي آخر مسير",fmtMoney(payrollNet)]].map(x=>`<div class="card kpi-card"><div class="icon">${icon(x[0],26)}</div><b>${esc(x[2])}</b><span>${x[1]}</span></div>`).join("")}
 </div>
 <div class="grid two" style="margin-top:1rem">
  <div class="card"><h3>العاملون حسب الإدارة</h3>${deptPage.rows.map(([k,v])=>`<div class="bar-row"><span>${esc(k)}</span><div class="bar"><i style="width:${v/maxDept*100}%"></i></div><b>${v}</b></div>`).join("")}${pagerHtml("dash-depts",Object.keys(depts).length,8)}</div>
  <div class="card"><h3>أقرب التنبيهات</h3>${alertPage.rows.map(a=>`<div class="alert-item ${a.severity==="حرج"?"critical":""}"><span class="dot"></span><div><b>${esc(a.title)}</b><br><span class="muted">${esc(a.alert_type)} • ${fmtDate(a.due_date)} • ${a.days<0?"منتهي منذ "+Math.abs(a.days)+" يوم":"بعد "+a.days+" يوم"}</span></div><span class="badge ${a.severity==="حرج"?"red":"amber"}" style="margin-inline-start:auto">${esc(a.severity)}</span></div>`).join("")||"<p>لا تنبيهات قريبة.</p>"}${pagerHtml("dash-alerts",alerts.length,6)}</div>
 </div>
 ${state.user.role==="admin"?`<div class="grid three" style="margin-top:1rem"><button class="card report-btn" data-go="users"><span><b>${icon("permissions",18)} مديرو النظام والصلاحيات</b><br><span class="muted">${(state.data.users||[]).length} مستخدم • ${(state.data.users||[]).filter(u=>u.role==="admin"&&u.status==="نشط").length} مدير نظام نشط • إضافة وتعديل وإيقاف وإعادة كلمة مرور</span></span><span>${icon("back",18)}</span></button><button class="card report-btn" data-go="audit"><span><b>${icon("audit",18)} سجل التدقيق</b><br><span class="muted">آخر الدخول والتعديلات والحذف وإعادة كلمات المرور</span></span><span>${icon("back",18)}</span></button><button class="card report-btn" data-go="settings"><span><b>${icon("settings",18)} الإعدادات والقواعد</b><br><span class="muted">نسب وقواعد النظام بتاريخ سريان</span></span><span>${icon("back",18)}</span></button></div>`:""}
 <div class="grid three" style="margin-top:1rem">
  ${[["contracts","contracts","العقود وقوى","متابعة التوثيق وانتهاء العقود"],["gosi","insurance","التأمينات","أجور الاشتراك وحصص العامل والمنشأة"],["payroll","payroll","الرواتب ومدد","توليد المسير وتصدير حماية الأجور"],["nitaqat","nitaqat","نطاقات","نسبة السعودة والمستهدف"],["reports","calculator","الحاسبات","GOSI ونهاية الخدمة والإضافي"],["documents","documents","المستندات","روابط المستندات الخاصة وتواريخ الانتهاء"],["whatsapp","whatsapp","خدمات واتساب","قوالب وروابط إرسال للعاملين وسجل يدوي"]].filter(x=>canModule(x[0])).map(x=>`<button class="card report-btn" data-go="${x[0]}"><span><b>${icon(x[1],18)} ${x[2]}</b><br><span class="muted">${x[3]}</span></span><span>${icon("back",18)}</span></button>`).join("")}
 </div>`;
 bindPagers(renderDashboard);
 $$("[data-go]").forEach(b=>b.onclick=()=>goTo(b.dataset.go));
}
