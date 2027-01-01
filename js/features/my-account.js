// حسابي كموظف: بياناتي وسجل حركاتي وعهدي والتواصل مع شؤون العاملين.
import { MODULES } from "../domain/modules-registry.js?v=52";
import { getSettingRaw } from "../domain/settings.js?v=52";
import { state } from "../core/state.js?v=52";
import { canModule } from "../core/permissions.js?v=52";
import { saveRow } from "../core/repository.js?v=52";
import { sameId } from "../core/validation.js?v=52";
import { $, $$, esc, fmtMoney, fmtDate } from "../ui/dom.js?v=52";
import { withBusy, guardHandler } from "../ui/toast.js?v=52";
import { goTo, render } from "../app/router.js?v=52";
import { icon } from "../ui/icons.js?v=52";
import { paginate, pagerHtml, bindPagers, pageSize, currentPage } from "../ui/pagination.js?v=52";
import { dataStore } from "../core/data-store.js?v=52";
import { api } from "../core/api-client.js?v=52";
import { apiMode } from "../core/config.js?v=52";
import { toast } from "../ui/toast.js?v=52";
import { errorMessage } from "../core/errors.js?v=52";

// الموظف المرتبط بالحساب فقط — بلا رجوع لأول موظف عند غياب الربط.
export function myEmployee(){const own=state.user?.employee_id;if(!own)return null;return (state.data.employees||[]).find(e=>sameId(e.id,own))||null}
export function rowsForEmployee(key,id){const src=myPages[key]?.rows||state.data[key]||[];return src.filter(r=>sameId(r.employee_id,id)||sameId(r.sender_employee_id,id))}

let myPages={}; // صفحات مفلترة بالموظف من الخادم (لا مجموعات كاملة)
function employeeTimelineHtml(e){
 const ev=[];const add=(date,type,title,details,status)=>{if(date)ev.push({date:String(date).slice(0,10),type,title,details:details||"",status:status||""})};
 rowsForEmployee("employee_movements",e.id).forEach(x=>add(x.movement_date,x.movement_type,x.title,(x.from_value||x.to_value)?`${x.from_value||""} ← ${x.to_value||""} • ${x.details||""}`:x.details,x.status));
 rowsForEmployee("leaves",e.id).forEach(x=>add(x.start_date,"إجازة",x.leave_type+" "+x.days+" يوم",x.reason,x.status));
 rowsForEmployee("discipline",e.id).forEach(x=>add(x.violation_date,"جزاء",x.violation_type+" • "+x.penalty,x.description,x.status));
 rowsForEmployee("contracts",e.id).forEach(x=>add(x.start_date,"تجديد عقد","عقد "+x.contract_type+" حتى "+fmtDate(x.end_date),x.qiwa_status,x.status));
 rowsForEmployee("attendance",e.id).forEach(x=>add(x.date,"حضور","حضور "+x.check_in+" انصراف "+x.check_out,x.absence_type,x.status));
 rowsForEmployee("custody",e.id).forEach(x=>add(x.issued_at,"عهدة","تسليم "+x.asset_name,x.serial_no+" • "+x.acknowledgment,x.status));
 rowsForEmployee("mailbox",e.id).forEach(x=>add(x.created_at,"رسالة",x.subject,x.body,x.status));
 rowsForEmployee("employee_requests",e.id).forEach(x=>add(x.created_at,"طلب",x.title,x.response||x.details,x.status));
 rowsForEmployee("payroll",e.id).forEach(x=>add(x.period+"-01","تغيير راتب","مسير راتب "+x.period,"الصافي "+fmtMoney(x.net),x.status));
 ev.sort((a,b)=>b.date.localeCompare(a.date));const page=paginate("my-timeline",ev);
 return `<div class="card" style="margin-top:1rem"><h3>${icon("movements",20)} سجل حركاتي</h3><p class="muted">إجازات وجزاءات ونقل وترقيات وتغييرات راتب وتجديد عقود وحضور وعهد ورسائل وطلبات واعتمادات، مرتبة من الأحدث.</p>${page.rows.map(x=>`<div class="detail" style="margin:.5rem 0"><span>${fmtDate(x.date)} • ${esc(x.type)} ${x.status?"• "+esc(x.status):""}</span><b>${esc(x.title)}</b><p>${esc(x.details)}</p></div>`).join("")||'<p class="muted">لا حركات بعد.</p>'}${pagerHtml("my-timeline",ev.length)}</div>`;
}
export async function renderMyAccount(){
 let e=myEmployee();
 if(!e&&state.user.employee_id){
   const own=await dataStore.fetchPage("employees",{page:1,page_size:1,filters:{id:state.user.employee_id}});
   e=own.rows[0]||null; if(e)state.data.employees=[e];
 }
 if(!e){$("#content").innerHTML='<div class="empty">لا يوجد موظف مرتبط بهذا الحساب بعد. اطلب من مدير النظام ربط الحساب بملفك.</div>';return}
 const relKeys=["contracts","iqamas","medical","attendance","leaves","payroll","documents","custody","employee_requests","mailbox","employee_movements","discipline","alerts","loans","evaluations","teacher_schedule","tasks","circulars"].filter(k=>canModule(k)||["teacher_schedule","tasks","circulars"].includes(k));
 const fetched=await Promise.all(relKeys.map(k=>dataStore.fetchPage(k,{page:1,page_size:100,filters:(k==="mailbox"||k==="circulars")?{}:{employee_id:e.id}}).catch(()=>({rows:[],total:0}))));
 myPages={};relKeys.forEach((k,i)=>{myPages[k]=fetched[i]});
 // عهدي الحالية صفحة خادمية مفلترة بالحالة أيضًا
 const custodyRes=await dataStore.fetchPage("custody",{page:currentPage("my-custody",Number.MAX_SAFE_INTEGER),page_size:pageSize(),filters:{employee_id:e.id,status:"مع الموظف"}}).catch(()=>null);
 if(custodyRes&&!custodyRes.stale)myPages.custodyCurrent=custodyRes;
 const pending=(myPages.employee_requests?.rows||[]).filter(x=>["جديد","قيد الإجراء"].includes(x.status)).length;
 const myAlerts=(myPages.alerts?.rows||[]).filter(x=>x.status==="نشط").length;
 const rel=[["my_approvals","employee_requests","الاعتمادات"],["my_attendance","attendance","حضوري وانصرافي"],["my_leaves","leaves","إجازاتي"],["my_requests","employee_requests","طلباتي"],["my_custody","custody","عهدتي"],["my_payslips","payroll","كشوف راتبي"],["my_loans","loans","سلفي"],["my_documents","documents","مستنداتي"],["my_warnings","discipline","إنذاراتي"],["my_evaluations","evaluations","تقييماتي"],["my_schedule","teacher_schedule","جدولي"],["my_tasks","tasks","مهامي"],["my_leave_balance","leaves","رصيد إجازاتي"],["my_circulars","circulars","التعاميم"],["mailbox","mailbox","رسائلي"]];
 $("#content").innerHTML=`<div class="card"><div class="profile-head"><div class="avatar">${esc((e.name_ar||"ع").slice(0,1))}</div><div><h3 style="margin:0">${esc(e.name_ar)}</h3><span class="muted">${esc(e.job)} • ${esc(e.department)} • ${esc(e.branch)} • ${esc(e.employee_no)}</span><br><span class="badge">${esc(e.employment_status)}</span> <span class="badge gold">${esc(e.email||"")}</span></div></div>
 <div class="detail-grid" style="margin-top:1rem">${[["الجوال",e.mobile],["البريد",e.email],["تاريخ التعيين",fmtDate(e.hire_date)],["المدير المباشر",e.manager],["الراتب الأساسي",fmtMoney(e.basic_salary)],["بدل السكن",fmtMoney(e.housing)],["بدل النقل",fmtMoney(e.transport)]].map(x=>`<div class="detail"><span>${x[0]}</span><b>${esc(x[1]||"—")}</b></div>`).join("")}</div></div>
 <div class="grid cards" style="margin-top:1rem"><div class="card"><span class="muted">طلباتي المعلقة</span><h3 style="margin:.2rem 0">${pending}</h3></div><div class="card"><span class="muted">تنبيهاتي النشطة</span><h3 style="margin:.2rem 0">${myAlerts}</h3></div></div>
 <div class="grid cards" style="margin-top:1rem">${rel.map(([k,c,t])=>`<button class="card report-btn" data-my="${k}"><span><b>${icon(MODULES[k].icon,18)} ${t}</b><br><span class="muted">${myPages[c]?.total??rowsForEmployee(c,e.id).length} سجل</span></span><span>${icon("back",18)}</span></button>`).join("")}</div>
 ${punchHtml(e)}${employeeTimelineHtml(e)}${hrContactsHtml()}<div class="card" style="margin-top:1rem"><h3>${icon("custody",20)} عهدي الحالية</h3>${(myPages.custodyCurrent?.rows||rowsForEmployee("custody",e.id).filter(x=>x.status==="مع الموظف")).map(x=>`<p><b>${esc(x.asset_name)}</b> • ${esc(x.serial_no)} • ${esc(x.condition)} • الإرجاع ${fmtDate(x.return_due)} • ${esc(x.acknowledgment)} ${state.user.role==="employee"&&x.acknowledgment!=="أقر بالاستلام"?`<button class="btn small primary" data-ack="${esc(x.id)}">أقر بالاستلام</button>`:""}</p>`).join("")||'<p class="muted">لا عهد حالية.</p>'}${pagerHtml("my-custody",myPages.custodyCurrent?.total??rowsForEmployee("custody",e.id).filter(x=>x.status==="مع الموظف").length)}</div>`;
 bindPagers(renderMyAccount);
 $$("[data-punch]").forEach(b=>b.onclick=guardHandler(()=>withBusy(b,()=>punch(b.dataset.punch))));
 $$("[data-my]").forEach(b=>b.onclick=()=>goTo(b.dataset.my));
 $$("[data-ack]").forEach(b=>b.onclick=guardHandler(()=>withBusy(b,async()=>{const x=(myPages.custodyCurrent?.rows||state.data.custody||[]).find(r=>sameId(r.id,b.dataset.ack));if(x){await saveRow("custody",{...x,acknowledgment:"أقر بالاستلام",acknowledged_at:new Date().toISOString()});render()}})));
}

// بطاقة التواصل مع شؤون العاملين (الأرقام من إعدادات مدير النظام).
function hrContactsHtml(){
 const raw=String(getSettingRaw("hr_contacts")).trim();
 if(!raw)return `<div class="card" style="margin-top:1rem"><h3>${icon("phone",20)} التواصل مع شؤون العاملين</h3><p class="muted">حسابك للاطلاع فقط دون تعديل. إذا وجدت مشكلة في بياناتك تواصل مع شؤون العاملين.</p></div>`;
 const rows=raw.split(/\n+/).map(line=>{const m=line.match(/(05\d{8}|\+?9665\d{8})/);const num=m?m[1].replace(/^\+?966/,"0"):"";const label=line.replace(/[:：]?\s*(05\d{8}|\+?9665\d{8})/,"").trim()||"شؤون العاملين";return num?`<p><b>${esc(label)}</b> <span dir="ltr">${esc(num)}</span> <a class="btn small" href="tel:${esc(num)}">اتصال</a> <a class="btn small" target="_blank" rel="noopener" href="https://wa.me/966${esc(num.slice(1))}">واتساب</a></p>`:`<p>${esc(line)}</p>`}).join("");
 return `<div class="card" style="margin-top:1rem"><h3>${icon("phone",20)} التواصل مع شؤون العاملين</h3><p class="muted">حسابك للاطلاع فقط دون تعديل. إذا وجدت مشكلة في بياناتك تواصل معنا:</p>${rows}</div>`;
}

// بصمة الجوال: الموقع يُطلب من المتصفح ويُرسل مع البصمة للتحقق من نطاق الفرع.
// رفض الإذن لا يمنع المحاولة: تُرسل بلا إحداثيات ويحسم الخادم (قبول بلا تحقق
// موقع ما لم يكن الفرع مضبوط الإحداثيات فيُرفض خارج النطاق فقط).
function punchHtml(e){
 if(!apiMode())return "";
 const todayAtt=(myPages.attendance?.rows||[]).find(x=>String(x.date).slice(0,10)===new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Riyadh"}));
 return `<div class="card" style="margin-top:1rem"><h3>${icon("fingerprint",20)} بصمة الحضور والانصراف</h3>
 <p class="muted">فرعك: ${esc(e.branch||"غير مربوط بفرع بعد")}. عند البصمة سنطلب إذن موقعك للتحقق أنك داخل نطاق فرعك.</p>
 <p>${todayAtt?`حضور اليوم: <b>${esc(todayAtt.check_in||"—")}</b> • الانصراف: <b>${esc(todayAtt.check_out||"—")}</b>${todayAtt.location_status?` • <span class="badge">${esc(todayAtt.location_status)}</span>`:""}`:"لا بصمة مسجلة اليوم بعد."}</p>
 <div class="toolbar" style="gap:.5rem"><button class="btn primary" data-punch="in">${icon("attendance",16)} تسجيل حضور</button><button class="btn" data-punch="out">تسجيل انصراف</button></div></div>`;
}
function currentPosition(){
 return new Promise(resolve=>{
  if(!navigator.geolocation){resolve(null);return}
  navigator.geolocation.getCurrentPosition(
   pos=>resolve({latitude:pos.coords.latitude,longitude:pos.coords.longitude}),
   ()=>resolve(null),{enableHighAccuracy:true,timeout:10000,maximumAge:60000});
 });
}
async function punch(kind){
 const pos=await currentPosition();
 if(!pos)toast("لم نتمكن من قراءة موقعك؛ سنحاول تسجيل البصمة دون تحقق موقع");
 try{
  const res=await api("mobilePunch",{kind,...(pos||{})});
  toast(kind==="in"?`تم تسجيل حضورك الساعة ${res.time}`:`تم تسجيل انصرافك الساعة ${res.time}`);
  if(res.location_status==="بدون تحقق موقع")toast("سُجلت البصمة دون تحقق موقع");
  dataStore.invalidate(["attendance"]);
  render();
 }catch(err){toast(errorMessage(err))}
}

// أقسام منصة الموظف: كل قسم يعرض سجلات الموظف المرتبط بالحساب فقط.
// الجلب مفلتر بـ employee_id من الخادم، ونطاق الخادم للموظف يقيّده
// ببياناته أصلًا؛ الإدارة ترى منصتها الخاصة إن كان لها موظف مرتبط.
export const MY_SECTIONS = {
 my_attendance: { collection: "attendance", empty: "لا سجلات حضور بعد." },
 my_leaves: { collection: "leaves", empty: "لا إجازات مسجلة بعد." },
 my_loans: { collection: "loans", empty: "لا سلف مسجلة عليك." },
 my_payslips: { collection: "payroll", empty: "لا كشوف راتب بعد." },
 my_custody: { collection: "custody", empty: "لا عهد مسلمة لك." },
 my_documents: { collection: "documents", empty: "لا مستندات مسجلة بعد." },
 my_warnings: { collection: "discipline", empty: "لا إنذارات أو جزاءات عليك." },
 my_evaluations: { collection: "evaluations", empty: "لا تقييمات بعد." },
 my_requests: { collection: "employee_requests", empty: "لا طلبات مقدمة بعد." }
};
async function ownEmployeeOrMessage(){
 let e = myEmployee();
 if(!e && state.user.employee_id){
   const own = await dataStore.fetchPage("employees",{page:1,page_size:1,filters:{id:state.user.employee_id}});
   e = own.rows[0] || null; if(e) state.data.employees = [e];
 }
 if(!e) $("#content").innerHTML = '<div class="empty">لا يوجد موظف مرتبط بهذا الحساب بعد. اطلب من مدير النظام ربط الحساب بملفك لتظهر منصتك.</div>';
 return e;
}
function cellValue(f, v){
 if(v === null || v === undefined || v === "") return "—";
 if(f.type === "money") return fmtMoney(v);
 if(f.type === "date") return fmtDate(v);
 return esc(v);
}
export async function renderMySection(key){
 const e = await ownEmployeeOrMessage(); if(!e) return;
 if(key === "my_profile") return renderMyAccount();
 const cfg = MY_SECTIONS[key]; if(!cfg) return;
 const slot = "my-" + key;
 const res = await dataStore.fetchPage(cfg.collection,{
   page: currentPage(slot, Number.MAX_SAFE_INTEGER), page_size: pageSize(),
   filters: { employee_id: e.id }, slot
 }).catch(() => ({ rows: [], total: 0 }));
 if(key === "my_attendance") myPages.attendance = res;
 const fields = (MODULES[cfg.collection].fields || []).filter(f => f.key !== "employee_id");
 const rows = (res.rows || []).filter(r => sameId(r.employee_id, e.id));
 let html = key === "my_attendance" ? punchHtml(e) : "";
 html += '<div class="card" style="margin-top:1rem"><h3>' + icon(MODULES[key].icon,20) + " " + esc(MODULES[key].title) + "</h3>";
 if(rows.length){
   html += '<div class="table-wrap"><table><thead><tr>' + fields.map(f=>"<th>"+esc(f.label)+"</th>").join("") + "</tr></thead><tbody>";
   html += rows.map(r=>"<tr>"+fields.map(f=>"<td>"+(f.key==="status" ? '<span class="badge">'+esc(r[f.key]||"—")+"</span>" : cellValue(f,r[f.key]))+"</td>").join("")+"</tr>").join("");
   html += "</tbody></table></div>";
 } else {
   html += '<p class="muted">' + cfg.empty + "</p>";
 }
 html += pagerHtml(slot, res.total ?? rows.length) + "</div>";
 $("#content").innerHTML = html;
 bindPagers(() => renderMySection(key));
 $$("[data-punch]").forEach(b=>b.onclick=guardHandler(()=>withBusy(b,()=>punch(b.dataset.punch))));
}
