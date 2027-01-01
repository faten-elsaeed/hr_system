// البريد الداخلي كمحادثات: وارد وصادر، إرسال لموظف أو قسم أو الكل
// حسب الصلاحية (الخادم يفرض منع البث من الموظف العادي).
import { state } from "../core/state.js?v=53";
import { canSpecial, canWriteMailbox } from "../core/permissions.js?v=53";
import { saveRow } from "../core/repository.js?v=53";
import { api } from "../core/api-client.js?v=53";
import { apiMode } from "../core/config.js?v=53";
import { httpsUrl, sameId } from "../core/validation.js?v=53";
import { $, $$, esc, uid } from "../ui/dom.js?v=53";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=53";
import { render } from "../app/router.js?v=53";
import { myEmployee } from "./my-account.js?v=53";
import { icon } from "../ui/icons.js?v=53";
import { pagerHtml, bindPagers, pageSize, currentPage } from "../ui/pagination.js?v=53";
import { dataStore } from "../core/data-store.js?v=53";

export function mailboxVisible(m){const u=state.user,e=myEmployee();if(u.role!=="employee")return true;if(!e)return false;return sameId(m.sender_employee_id,e.id)||sameId(m.employee_id,e.id)||m.recipient_type==="all"||(m.recipient_type==="department"&&m.department===e.department)}
// البث للكل: إدارة/شؤون عاملين أو صلاحية بريد صريحة، لا موظف عادي.
export function canBroadcast(){return canSpecial("mail_broadcast")}
function isUnread(m,e){
 const me=String(state.user.employee_id||state.user.username);
 if(e&&sameId(m.sender_employee_id,e.id))return false;
 const readers=String(m.read_by||"").split(",").map(x=>x.trim());
 if(readers.includes(me))return false;
 if(m.recipient_type==="employee"||m.recipient_type==="hr")return m.status!=="مقروءة";
 return true;
}
const RECIPIENT_LABEL={employee:"موظف محدد",department:"قسم كامل",all:"جميع الموظفين",hr:"شؤون العاملين"};
export async function renderMailbox(){
 const isEmp=state.user.role==="employee";
 let e=myEmployee();
 if(isEmp&&!e&&state.user.employee_id){
   const own=await dataStore.fetchPage("employees",{page:1,page_size:1,filters:{id:state.user.employee_id}});
   e=own.rows[0]||null; if(e)state.data.employees=[e];
 }
 const inboxFilters=isEmp?{sender_employee_id:{ne:e?.id||""}}:{recipient_type:"hr"};
 const outboxFilters=isEmp?{sender_employee_id:e?.id||""}:{recipient_type:{ne:"hr"}};
 const directory=async()=>{
   if(apiMode()&&!dataStore.isLegacyMode()){try{return (await api("employeeDirectory",{})).employees||[]}catch{return[]}}
   return dataStore.fetchLookup("employees",["name_ar","department"]);
 };
 const [inboxRes,outboxRes,emps]=await Promise.all([
   dataStore.fetchPage("mailbox",{slot:"mailbox-inbox",page:currentPage("mailbox-inbox",Number.MAX_SAFE_INTEGER),page_size:pageSize(),filters:inboxFilters,sort:{field:"created_at",dir:"desc"}}),
   dataStore.fetchPage("mailbox",{slot:"mailbox-outbox",page:currentPage("mailbox-outbox",Number.MAX_SAFE_INTEGER),page_size:pageSize(),filters:outboxFilters,sort:{field:"created_at",dir:"desc"}}),
   directory()
 ]);
 if(inboxRes.stale||outboxRes.stale)return;
 const rows=[...inboxRes.rows,...outboxRes.rows];
 const departments=[...new Set(emps.map(x=>x.department).filter(Boolean))].sort();
 const empName=id=>emps.find(x=>sameId(x.id,id))?.name_ar||"";
 const recipientText=m=>m.recipient_type==="employee"?("إلى "+(empName(m.employee_id)||"موظف")):m.recipient_type==="department"?("إلى قسم "+(m.department||"")):(RECIPIENT_LABEL[m.recipient_type]||"");
 const list=(res,title,pagerKey)=>`<div class="card"><h3>${title} (${res.total})</h3>${res.rows.map(m=>{const un=isUnread(m,e);return `<div class="detail mail-msg${un?" mail-unread":""}" style="margin:.5rem 0"><span>${esc(m.created_at||"")} • من ${esc(m.sender_name||"الإدارة")} • ${esc(recipientText(m))} • ${esc(m.status||"")}${un?' <span class="badge">غير مقروءة</span>':""}</span><b>${esc(m.subject)}</b><p>${esc(m.body)}</p>${m.attachment_url?(httpsUrl(m.attachment_url)?`<a href="${esc(httpsUrl(m.attachment_url))}" target="_blank" rel="noopener noreferrer">${icon("paperclip",15)} ${esc(m.attachment_name||"المرفق")}</a>`:`<span>${icon("paperclip",15)} ${esc(m.attachment_name||"المرفق")} (${esc(m.attachment_url)})</span>`):""} ${canWriteMailbox()?`${un?`<button class="btn small" data-read="${esc(m.id)}">تعليم كمقروءة</button>`:""} <button class="btn small gold" data-reply="${esc(m.id)}">رد</button>`:""}</div>`}).join("")||'<p class="muted">لا رسائل.</p>'}${pagerHtml(pagerKey,res.total)}</div>`;
 $("#content").innerHTML=`${!canWriteMailbox()?'<div class="card"><b>عرض فقط:</b> صلاحيتك في البريد الداخلي للاطلاع دون إرسال أو رد.</div>':`<div class="card"><h3>${icon("mail",20)} رسالة جديدة</h3><form id="mailForm"><input type="hidden" name="parent_id" value=""><div class="form-grid">
 <label>إلى<select name="recipient_type" id="mailRecipientType"><option value="employee">موظف محدد</option><option value="department">قسم كامل</option>${canBroadcast()?'<option value="all">جميع الموظفين</option>':""}<option value="hr">شؤون العاملين</option></select></label><label>الموظف<select name="employee_id" id="mailEmployee"><option value="">اختر</option>${emps.filter(x=>!e||!sameId(x.id,e.id)).map(x=>`<option value="${esc(x.id)}">${esc(x.name_ar)} - ${esc(x.department||"")}</option>`).join("")}</select></label><label>القسم<select name="department" id="mailDepartment"><option value="">اختر</option>${departments.map(d=>`<option>${esc(d)}</option>`).join("")}</select></label>
 <label>الموضوع<input name="subject" required></label><label>اسم المرفق<input name="attachment_name"></label><label>رابط المرفق<input name="attachment_url" placeholder="https://"></label><label style="grid-column:1/-1">الرسالة<textarea name="body" required rows="4"></textarea></label></div><div class="form-actions"><button class="btn primary">${icon("send",16)} إرسال</button></div></form></div>`}
 <div class="grid" style="margin-top:1rem">${list(inboxRes,icon("inbox",19)+" صندوق الوارد","mailbox-inbox")}${list(outboxRes,icon("send",19)+" الصادر","mailbox-outbox")}</div>`;
 const syncRecipientFields=()=>{const rt=$("#mailRecipientType")?.value;const emp=$("#mailEmployee"),dep=$("#mailDepartment");if(emp)emp.disabled=rt!=="employee";if(dep)dep.disabled=rt!=="department"};
 const rtSel=$("#mailRecipientType");if(rtSel){rtSel.onchange=syncRecipientFields;syncRecipientFields()}
 const f=$("#mailForm");if(f)f.onsubmit=async ev=>{ev.preventDefault();if(isEmp&&!e){toast("حسابك غير مرتبط بملف موظف، اطلب من مدير النظام الربط أولًا");return}await withBusy(f.querySelector('button'),guardHandler(async()=>{const fd=new FormData(f),rt=fd.get("recipient_type");if(rt==="employee"&&!fd.get("employee_id")){toast("اختر الموظف المستلم");return}if(rt==="department"&&!fd.get("department")){toast("اختر القسم المستلم");return}const obj={id:uid("mail"),sender_employee_id:e?.id||"",sender_name:e?.name_ar||state.user.display_name||"الإدارة",recipient_type:rt,employee_id:rt==="employee"?fd.get("employee_id"):"",department:rt==="department"?fd.get("department"):(rt==="hr"?(e?.department||""):""),subject:fd.get("subject"),body:fd.get("body"),attachment_name:fd.get("attachment_name")||"",attachment_url:fd.get("attachment_url")||"",parent_id:fd.get("parent_id")||"",read_by:"",status:"جديدة",created_at:new Date().toLocaleString("ar-SA-u-nu-latn")};await saveRow("mailbox",obj);toast("تم إرسال الرسالة");render()}))};
 bindPagers(renderMailbox);
 $$("[data-read]").forEach(b=>b.onclick=guardHandler(()=>withBusy(b,async()=>{const m=rows.find(x=>sameId(x.id,b.dataset.read));if(m){const me=String(state.user.employee_id||state.user.username);const readers=[...new Set(String(m.read_by||"").split(",").map(x=>x.trim()).filter(Boolean).concat(me))];const personal=m.recipient_type==="hr"?!isEmp:(m.recipient_type==="employee"&&sameId(m.employee_id,e?.id));await saveRow("mailbox",{...m,status:personal?"مقروءة":m.status,read_by:readers.join(",")});const mc=dataStore.mailCount();if(typeof mc==="number"&&mc>0)dataStore.setMailCount(mc-1);render()}})));
 $$("[data-reply]").forEach(b=>b.onclick=()=>{const m=rows.find(x=>sameId(x.id,b.dataset.reply));if(!m)return;const form=$("#mailForm");if(!form)return;const rt=form.querySelector('[name="recipient_type"]'),emp=form.querySelector('[name="employee_id"]'),dep=form.querySelector('[name="department"]'),subj=form.querySelector('[name="subject"]'),parent=form.querySelector('[name="parent_id"]');
   if(m.sender_employee_id&&!(e&&sameId(m.sender_employee_id,e.id))){rt.value="employee";syncRecipientFields();emp.value=m.sender_employee_id}
   else if(m.recipient_type==="department"){rt.value="department";syncRecipientFields();dep.value=m.department||""}
   else{rt.value="hr";syncRecipientFields()}
   parent.value=m.id;subj.value="رد: "+(m.subject||"");form.querySelector('[name="body"]').focus();window.scrollTo({top:0,behavior:"smooth"})});
}
