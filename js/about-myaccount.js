/* حول النظام وحسابي والبريد الداخلي — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function renderAbout(){
 $("#content").innerHTML=`<div class="grid two about-grid">
  <section class="card about-card"><div class="about-icon">🏢</div><h3>فاتن للحلول البرمجية</h3><p class="about-name">المهندسة فاتن السعيد البيلي</p><p class="about-name-en" dir="ltr">Faten Software Solutions</p><p class="muted">الإدارة والتصميم والبرمجة.</p></section>
  <section class="card about-card"><div class="about-icon">💻</div><h3>تصميم وبرمجة</h3><p class="about-name">المهندسة فاتن السعيد البيلي</p><p class="about-name-en" dir="ltr">Eng. Faten Elsaid Elbeyaly</p><p class="muted">مهندسة برمجيات Flutter، ومديرة فاتن للحلول البرمجية.</p><p class="about-name-en" dir="ltr">Faten Software Solutions</p></section>
 </div>
 <section class="card about-system"><h3>نظام شؤون العاملين</h3><p>نظام ويب لمدارس أجيال الحديثة الأهلية في المدينة المنورة — «صناعة التميز» — لإدارة ملفات العاملين والعقود والإقامات والتأمينات والحضور والإجازات والرواتب والتقارير بصلاحيات وسجل تدقيق.</p></section>`;
}

function myEmployee(){const own=state.user?.employee_id;return (state.data.employees||[]).find(e=>e.id===own)||(state.data.employees||[])[0]}
function rowsForEmployee(key,id){return (state.data[key]||[]).filter(r=>r.employee_id===id||r.sender_employee_id===id)}

function employeeTimelineHtml(e){
 const ev=[];const add=(date,type,title,details,status)=>{if(date)ev.push({date:String(date).slice(0,10),type,title,details:details||"",status:status||""})};
 rowsForEmployee("employee_movements",e.id).forEach(x=>add(x.movement_date,x.movement_type,x.title,(x.from_value||x.to_value)?`${x.from_value||""} ← ${x.to_value||""} • ${x.details||""}`:x.details,x.status));
 rowsForEmployee("leaves",e.id).forEach(x=>add(x.start_date,"إجازة",x.leave_type+" "+x.days+" يوم",x.reason,x.status));
 rowsForEmployee("discipline",e.id).forEach(x=>add(x.violation_date,"جزاء",x.violation_type+" • "+x.penalty,x.description,x.status));
 rowsForEmployee("contracts",e.id).forEach(x=>add(x.start_date,"تجديد عقد","عقد "+x.contract_type+" حتى "+fmtDate(x.end_date),x.qiwa_status,x.status));
 rowsForEmployee("attendance",e.id).slice(0,20).forEach(x=>add(x.date,"حضور","حضور "+x.check_in+" انصراف "+x.check_out,x.absence_type,x.status));
 rowsForEmployee("custody",e.id).forEach(x=>add(x.issued_at,"عهدة","تسليم "+x.asset_name,x.serial_no+" • "+x.acknowledgment,x.status));
 rowsForEmployee("mailbox",e.id).forEach(x=>add(x.created_at,"رسالة",x.subject,x.body,x.status));
 rowsForEmployee("employee_requests",e.id).forEach(x=>add(x.created_at,"طلب",x.title,x.response||x.details,x.status));
 rowsForEmployee("payroll",e.id).forEach(x=>add(x.period+"-01","تغيير راتب","مسير راتب "+x.period,"الصافي "+fmtMoney(x.net),x.status));
 ev.sort((a,b)=>b.date.localeCompare(a.date));
 return `<div class="card" style="margin-top:1rem"><h3>🧭 سجل حركاتي</h3><p class="muted">إجازات وجزاءات ونقل وترقيات وتغييرات راتب وتجديد عقود وحضور وعهد ورسائل وطلبات واعتمادات، مرتبة من الأحدث.</p>${ev.slice(0,60).map(x=>`<div class="detail" style="margin:.5rem 0"><span>${fmtDate(x.date)} • ${esc(x.type)} ${x.status?"• "+esc(x.status):""}</span><b>${esc(x.title)}</b><p>${esc(x.details)}</p></div>`).join("")||'<p class="muted">لا حركات بعد.</p>'}</div>`;
}
function renderMyAccount(){
 const e=myEmployee();if(!e){$("#content").innerHTML='<div class="empty">لا يوجد موظف مرتبط بهذا الحساب بعد. اطلب من مدير النظام ربط الحساب بملفك.</div>';return}
 const rel=[["contracts","العقود"],["iqamas","الإقامة"],["medical","التأمين الطبي"],["attendance","الحضور"],["leaves","الإجازات"],["payroll","الرواتب"],["documents","المستندات"],["custody","العهد"],["employee_requests","طلباتي"],["mailbox","رسائلي"]];
 $("#content").innerHTML=`<div class="card"><div class="profile-head"><div class="avatar">${esc((e.name_ar||"ع").slice(0,1))}</div><div><h3 style="margin:0">${esc(e.name_ar)}</h3><span class="muted">${esc(e.job)} • ${esc(e.department)} • ${esc(e.branch)} • ${esc(e.employee_no)}</span><br><span class="badge">${esc(e.employment_status)}</span> <span class="badge gold">${esc(e.email||"")}</span></div></div>
 <div class="detail-grid" style="margin-top:1rem">${[["الجوال",e.mobile],["البريد",e.email],["تاريخ التعيين",fmtDate(e.hire_date)],["المدير المباشر",e.manager],["الراتب الأساسي",fmtMoney(e.basic_salary)],["بدل السكن",fmtMoney(e.housing)],["بدل النقل",fmtMoney(e.transport)]].map(x=>`<div class="detail"><span>${x[0]}</span><b>${esc(x[1]||"—")}</b></div>`).join("")}</div></div>
 <div class="grid cards" style="margin-top:1rem">${rel.map(([k,t])=>`<button class="card report-btn" data-my="${k}"><span><b>${MODULES[k].icon} ${t}</b><br><span class="muted">${rowsForEmployee(k,e.id).length} سجل</span></span><span>←</span></button>`).join("")}</div>
 ${employeeTimelineHtml(e)}<div class="card" style="margin-top:1rem"><h3>🎒 عهدي الحالية</h3>${rowsForEmployee("custody",e.id).filter(x=>x.status==="مع الموظف").map(x=>`<p><b>${esc(x.asset_name)}</b> • ${esc(x.serial_no)} • ${esc(x.condition)} • الإرجاع ${fmtDate(x.return_due)} • ${esc(x.acknowledgment)} ${state.user.role==="employee"&&x.acknowledgment!=="أقر بالاستلام"?`<button class="btn small primary" data-ack="${esc(x.id)}">أقر بالاستلام</button>`:""}</p>`).join("")||'<p class="muted">لا عهد حالية.</p>'}</div>`;
 $$("[data-my]").forEach(b=>b.onclick=()=>{state.module=b.dataset.my;render()});
 $$("[data-ack]").forEach(b=>b.onclick=async()=>{const x=(state.data.custody||[]).find(r=>r.id===b.dataset.ack);if(x){x.acknowledgment="أقر بالاستلام";x.acknowledged_at=new Date().toISOString();await saveRow("custody",x);render()}});
}
function mailboxVisible(m){const u=state.user,e=myEmployee();if(u.role!=="employee")return true;if(!e)return false;return m.sender_employee_id===e.id||m.employee_id===e.id||m.recipient_type==="all"||(m.recipient_type==="department"&&m.department===e.department)}
function renderMailbox(){
 const rows=(state.data.mailbox||[]).filter(mailboxVisible),e=myEmployee(),isEmp=state.user.role==="employee";
 const inbox=rows.filter(m=>isEmp?m.sender_employee_id!==e?.id:m.recipient_type==="hr"),outbox=rows.filter(m=>isEmp?m.sender_employee_id===e?.id:m.recipient_type!=="hr");
 const list=(arr,title)=>`<div class="card"><h3>${title} (${arr.length})</h3>${arr.map(m=>`<div class="detail" style="margin:.5rem 0"><span>${esc(m.created_at||"")} • من ${esc(m.sender_name||"الإدارة")} • ${esc(m.status||"")}</span><b>${esc(m.subject)}</b><p>${esc(m.body)}</p>${m.attachment_url?`<a href="${esc(m.attachment_url)}" target="_blank" rel="noopener">📎 ${esc(m.attachment_name||"المرفق")}</a>`:""} ${!state.demoBrowse?`<button class="btn small" data-read="${esc(m.id)}">تعليم كمقروءة</button> <button class="btn small gold" data-reply="${esc(m.id)}">رد</button>`:""}</div>`).join("")||'<p class="muted">لا رسائل.</p>'}</div>`;
 $("#content").innerHTML=`${state.demoBrowse?'<div class="card"><b>معاينة تجريبية:</b> البريد الداخلي يفتح كاملًا بعد التفعيل، والبيانات المعروضة وهمية.</div>':`<div class="card"><h3>✉️ رسالة جديدة</h3><form id="mailForm"><div class="form-grid">
 ${isEmp?'<input type="hidden" name="recipient_type" value="hr">':`<label>إلى<select name="recipient_type"><option value="employee">موظف محدد</option><option value="department">قسم كامل</option><option value="all">جميع الموظفين</option></select></label><label>الموظف<select name="employee_id"><option value="">اختر</option>${(state.data.employees||[]).map(x=>`<option value="${esc(x.id)}">${esc(x.name_ar)} - ${esc(x.department)}</option>`).join("")}</select></label><label>القسم<input name="department" placeholder="اسم القسم"></label>`}
 <label>الموضوع<input name="subject" required></label><label>اسم المرفق<input name="attachment_name"></label><label>رابط المرفق<input name="attachment_url" placeholder="https://"></label><label style="grid-column:1/-1">الرسالة<textarea name="body" required rows="4"></textarea></label></div><div class="form-actions"><button class="btn primary">إرسال داخلي</button></div></form></div>`}
 <div class="grid" style="margin-top:1rem">${list(inbox,"📥 الوارد")}${list(outbox,"📤 الصادر")}</div>`;
 const f=$("#mailForm");if(f)f.onsubmit=async ev=>{ev.preventDefault();const fd=new FormData(f),obj={id:uid("mail"),sender_employee_id:isEmp?e.id:"",sender_name:isEmp?e.name_ar:(state.user.display_name||"الإدارة"),recipient_type:fd.get("recipient_type"),employee_id:fd.get("employee_id")||"",department:fd.get("department")||e?.department||"",subject:fd.get("subject"),body:fd.get("body"),attachment_name:fd.get("attachment_name")||"",attachment_url:fd.get("attachment_url")||"",parent_id:"",read_by:"",status:"جديدة",created_at:new Date().toLocaleString("ar-SA-u-nu-latn")};await saveRow("mailbox",obj);render()};
 $$("[data-read]").forEach(b=>b.onclick=async()=>{const m=rows.find(x=>x.id===b.dataset.read);if(m){m.status="مقروءة";m.read_by=[m.read_by,state.user.employee_id||state.user.username].filter(Boolean).join(",");await saveRow("mailbox",m);render()}});
 $$("[data-reply]").forEach(b=>b.onclick=()=>{const m=rows.find(x=>x.id===b.dataset.reply);const subj=document.querySelector('[name="subject"]');if(subj){subj.value="رد: "+(m?.subject||"");subj.focus();window.scrollTo({top:0,behavior:"smooth"})}});
}
