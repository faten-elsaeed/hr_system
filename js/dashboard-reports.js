/* لوحة المعلومات والتقارير والحاسبات — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function renderDashboard(){
 const emps=state.data.employees||[],active=emps.filter(e=>e.employment_status==="نشط"),saudi=active.filter(e=>e.is_saudi==="نعم").length,alerts=allAlerts(),payroll=state.data.payroll||[];
 const lastPeriod=payroll.map(r=>r.period).filter(Boolean).sort().pop();const payrollNet=payroll.filter(r=>r.period===lastPeriod).reduce((s,r)=>s+Number(r.net||0),0);
 const depts={};active.forEach(e=>depts[e.department]=(depts[e.department]||0)+1);
 const maxDept=Math.max(1,...Object.values(depts));
 $("#content").innerHTML=`
 <div class="grid kpi">
  ${[["👥","إجمالي العاملين",active.length],["🇸🇦","السعوديون",saudi+" ("+(active.length?Math.round(saudi/active.length*100):0)+"%)"],["🔔","تنبيهات تحتاج متابعة",alerts.length],["🪪","إقامات تنتهي خلال 90 يوم",(state.data.iqamas||[]).filter(x=>daysUntil(x.expiry_date)<=90).length],["🌴","إجازات قيد الإجراء",(state.data.leaves||[]).filter(x=>x.status==="قيد الإجراء").length],["💰","صافي آخر مسير",fmtMoney(payrollNet)]].map(x=>`<div class="card kpi-card"><div class="icon">${x[0]}</div><b>${esc(x[2])}</b><span>${x[1]}</span></div>`).join("")}
 </div>
 <div class="grid two" style="margin-top:1rem">
  <div class="card"><h3>العاملون حسب الإدارة</h3>${Object.entries(depts).map(([k,v])=>`<div class="bar-row"><span>${esc(k)}</span><div class="bar"><i style="width:${v/maxDept*100}%"></i></div><b>${v}</b></div>`).join("")}</div>
  <div class="card"><h3>أقرب التنبيهات</h3>${alerts.slice(0,6).map(a=>`<div class="alert-item ${a.severity==="حرج"?"critical":""}"><span class="dot"></span><div><b>${esc(a.title)}</b><br><span class="muted">${esc(a.alert_type)} • ${fmtDate(a.due_date)} • ${a.days<0?"منتهي منذ "+Math.abs(a.days)+" يوم":"بعد "+a.days+" يوم"}</span></div><span class="badge ${a.severity==="حرج"?"red":"amber"}" style="margin-inline-start:auto">${esc(a.severity)}</span></div>`).join("")||"<p>لا تنبيهات قريبة.</p>"}</div>
 </div>
 ${state.user.role==="admin"?`<div class="grid three" style="margin-top:1rem"><button class="card report-btn" data-go="users"><span><b>🔐 مديرو النظام والصلاحيات</b><br><span class="muted">${(state.data.users||[]).length} مستخدم • ${(state.data.users||[]).filter(u=>u.role==="admin"&&u.status==="نشط").length} مدير نظام نشط • إضافة وتعديل وإيقاف وإعادة كلمة مرور</span></span><span>←</span></button><button class="card report-btn" data-go="audit"><span><b>🧾 سجل التدقيق</b><br><span class="muted">آخر الدخول والتعديلات والحذف وإعادة كلمات المرور</span></span><span>←</span></button><button class="card report-btn" data-go="settings"><span><b>⚙ الإعدادات والقواعد</b><br><span class="muted">نسب وقواعد النظام بتاريخ سريان</span></span><span>←</span></button></div>`:""}
 <div class="grid three" style="margin-top:1rem">
  ${[["contracts","📝 العقود وقوى","متابعة التوثيق وانتهاء العقود"],["gosi","🛡 التأمينات","أجور الاشتراك وحصص العامل والمنشأة"],["payroll","💰 الرواتب ومدد","توليد المسير وتصدير حماية الأجور"],["nitaqat","🇸🇦 نطاقات","نسبة السعودة والمستهدف"],["reports","🧮 الحاسبات","GOSI ونهاية الخدمة والإضافي"],["documents","📁 المستندات","روابط Drive الخاصة وتواريخ الانتهاء"],["whatsapp","💬 خدمات واتساب","قوالب وروابط إرسال للعاملين وسجل يدوي"]].filter(x=>canModule(x[0])).map(x=>`<button class="card report-btn" data-go="${x[0]}"><span><b>${x[1]}</b><br><span class="muted">${x[2]}</span></span><span>←</span></button>`).join("")}
 </div>`;
 $$("[data-go]").forEach(b=>b.onclick=()=>{state.module=b.dataset.go;render()});
}
function setting(key,fallback){const s=(state.data.settings||[]).find(x=>x.key===key);return s?Number(s.value):fallback}
function renderReports(){
 const emps=state.data.employees||[];
 $("#content").innerHTML=`<div class="report-credit"><span>فاتن للحلول البرمجية · تصميم وبرمجة التقارير: <b>المهندسة فاتن السعيد البيلي</b></span><small dir="ltr">Eng. Faten Elsaid Elbeyaly</small></div><div class="grid two">
 <div class="card"><h3>تقارير جاهزة</h3><div class="report-list">
 ${[["employees","كشف العاملين"],["contracts","العقود وحالة قوى"],["iqamas","الإقامات القريبة من الانتهاء"],["work_permits","رخص العمل والمقابل المالي"],["gosi","التأمينات الاجتماعية"],["medical","التأمين الطبي والمعالون"],["attendance","الحضور والغياب"],["leaves","الإجازات"],["payroll","مسير الرواتب وحماية الأجور"],["alerts","كل التنبيهات"],["audit","سجل التدقيق"]].filter(x=>canModule(x[0])||x[0]==="audit"&&state.user.role==="admin").map(x=>`<button class="btn report-btn" data-report="${x[0]}"><span>${x[1]}</span><span>CSV / طباعة ←</span></button>`).join("")}
 </div><p class="muted">التصدير متاح لمن له صلاحية تعديل القسم فقط، وراجع البيانات الحساسة قبل مشاركتها.</p></div>
 <div class="grid">
  <div class="card"><h3>حاسبة التأمينات GOSI</h3><div class="form-grid"><label>أجر الاشتراك<input id="gosiWage" type="number" value="10000"></label><label>الجنسية<select id="gosiType"><option value="saudi">سعودي</option><option value="non">غير سعودي</option></select></label></div><div id="gosiResult" class="calc-result"></div><p class="muted">النسب من الإعدادات وبتاريخ سريان، وراجع GOSI قبل الاعتماد النهائي.</p></div>
  <div class="card"><h3>حاسبة مكافأة نهاية الخدمة</h3><div class="form-grid"><label>العامل<select id="eosbEmp">${emps.map(e=>`<option value="${esc(e.id)}">${esc(e.name_ar)}</option>`).join("")}</select></label><label>سبب الانتهاء<select id="eosbReason"><option value="termination">انتهاء/فسخ من المنشأة</option><option value="resignation">استقالة</option></select></label><label>آخر يوم عمل<input id="eosbDate" type="date" value="${today()}"></label></div><button class="btn primary" id="eosbCalc" style="margin-top:1rem">احسب واحفظ مسودة</button><div id="eosbResult" class="calc-result">اختر العامل ثم احسب.</div></div>
  <div class="card"><h3>حاسبة الإضافي</h3><div class="form-grid"><label>الراتب الشهري<input id="otSalary" type="number" value="8000"></label><label>ساعات الإضافي<input id="otHours" type="number" value="10"></label><label>المعامل<input id="otMult" type="number" step="0.1" value="${setting("overtime_multiplier",1.5)}"></label></div><div id="otResult" class="calc-result"></div></div>
 </div></div>`;
 $$("[data-report]").forEach(b=>b.onclick=()=>{state.module=b.dataset.report;render();setTimeout(()=>toast("استخدم تصدير CSV أو زر الطباعة أعلى الصفحة"),100)});
 const calcGosi=()=>{const w=Math.min(Number($("#gosiWage").value||0),45000),saudi=$("#gosiType").value==="saudi",emp=saudi?w*setting("gosi_saudi_employee_rate",9.75)/100:0,er=w*(saudi?setting("gosi_saudi_employer_rate",11.75):setting("gosi_non_saudi_employer_rate",2))/100;$("#gosiResult").innerHTML=`حصة العامل <b>${fmtMoney(emp)}</b><br>حصة المنشأة <b>${fmtMoney(er)}</b><br>الإجمالي ${fmtMoney(emp+er)}`};
 $("#gosiWage").oninput=calcGosi;$("#gosiType").onchange=calcGosi;calcGosi();
 const calcOt=()=>{const amt=Number($("#otSalary").value||0)/240*Number($("#otMult").value||1.5)*Number($("#otHours").value||0);$("#otResult").innerHTML=`قيمة الإضافي <b>${fmtMoney(amt)}</b>`};
 ["otSalary","otHours","otMult"].forEach(id=>$("#"+id).oninput=calcOt);calcOt();
 $("#eosbCalc").onclick=async()=>{const e=emps.find(x=>x.id===$("#eosbEmp").value);if(!e)return;const years=Math.max(0,(new Date($("#eosbDate").value)-new Date(e.hire_date))/(365.25*86400000)),wage=Number(e.basic_salary||0)+Number(e.housing||0)+Number(e.transport||0)+Number(e.other_allowances||0);let award=(Math.min(years,5)*wage/2+Math.max(years-5,0)*wage);if($("#eosbReason").value==="resignation")award*=years<2?0:years<5?1/3:years<10?2/3:1;$("#eosbResult").innerHTML=`سنوات الخدمة <b>${years.toFixed(2)}</b><br>آخر أجر ${fmtMoney(wage)}<br>المكافأة التقديرية <b>${fmtMoney(award)}</b>`;if(canEdit("eosb")&&canModule("eosb"))await saveRow("eosb",{id:uid("eosb"),employee_id:e.id,termination_type:$("#eosbReason").value==="resignation"?"استقالة":"انتهاء عقد",last_working_day:$("#eosbDate").value,service_years:years.toFixed(2),last_wage:wage,eosb_amount:Math.round(award),leave_balance_amount:0,other_dues:0,deductions:0,net_amount:Math.round(award),paid_at:"",status:"مسودة"},false)};
}

