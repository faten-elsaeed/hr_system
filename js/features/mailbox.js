// البريد الداخلي بين الإدارة والموظفين.
import { state } from "../core/state.js?v=46";
import { canWriteMailbox } from "../core/permissions.js?v=46";
import { saveRow } from "../core/repository.js?v=46";
import { httpsUrl, sameId } from "../core/validation.js?v=46";
import { $, $$, esc, uid } from "../ui/dom.js?v=46";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=46";
import { render } from "../app/router.js?v=46";
import { myEmployee } from "./my-account.js?v=46";
import { icon } from "../ui/icons.js?v=46";
import { pagerHtml, bindPagers, pageSize, currentPage } from "../ui/pagination.js?v=46";
import { dataStore } from "../core/data-store.js?v=46";

export function mailboxVisible(m){const u=state.user,e=myEmployee();if(u.role!=="employee")return true;if(!e)return false;return sameId(m.sender_employee_id,e.id)||sameId(m.employee_id,e.id)||m.recipient_type==="all"||(m.recipient_type==="department"&&m.department===e.department)}
export async function renderMailbox(){
 const isEmp=state.user.role==="employee";
 let e=myEmployee();
 if(isEmp&&!e&&state.user.employee_id){
   const own=await dataStore.fetchPage("employees",{page:1,page_size:1,filters:{id:state.user.employee_id}});
   e=own.rows[0]||null; if(e)state.data.employees=[e];
 }
 const inboxFilters=isEmp?{sender_employee_id:{ne:e?.id||""}}:{recipient_type:"hr"};
 const outboxFilters=isEmp?{sender_employee_id:e?.id||""}:{recipient_type:{ne:"hr"}};
 const [inboxRes,outboxRes,emps]=await Promise.all([
   dataStore.fetchPage("mailbox",{slot:"mailbox-inbox",page:currentPage("mailbox-inbox",Number.MAX_SAFE_INTEGER),page_size:pageSize(),filters:inboxFilters,sort:{field:"created_at",dir:"desc"}}),
   dataStore.fetchPage("mailbox",{slot:"mailbox-outbox",page:currentPage("mailbox-outbox",Number.MAX_SAFE_INTEGER),page_size:pageSize(),filters:outboxFilters,sort:{field:"created_at",dir:"desc"}}),
   isEmp?Promise.resolve([]):dataStore.fetchLookup("employees",["name_ar","department"])
 ]);
 if(inboxRes.stale||outboxRes.stale)return;
 const rows=[...inboxRes.rows,...outboxRes.rows];
 const list=(res,title,pagerKey)=>`<div class="card"><h3>${title} (${res.total})</h3>${res.rows.map(m=>`<div class="detail" style="margin:.5rem 0"><span>${esc(m.created_at||"")} • من ${esc(m.sender_name||"الإدارة")} • ${esc(m.status||"")}</span><b>${esc(m.subject)}</b><p>${esc(m.body)}</p>${m.attachment_url?(httpsUrl(m.attachment_url)?`<a href="${esc(httpsUrl(m.attachment_url))}" target="_blank" rel="noopener noreferrer">${icon("paperclip",15)} ${esc(m.attachment_name||"المرفق")}</a>`:`<span>${icon("paperclip",15)} ${esc(m.attachment_name||"المرفق")} (${esc(m.attachment_url)})</span>`):""} ${canWriteMailbox()?`<button class="btn small" data-read="${esc(m.id)}">تعليم كمقروءة</button> <button class="btn small gold" data-reply="${esc(m.id)}">رد</button>`:""}</div>`).join("")||'<p class="muted">لا رسائل.</p>'}${pagerHtml(pagerKey,res.total)}</div>`;
 $("#content").innerHTML=`${!canWriteMailbox()?'<div class="card"><b>عرض فقط:</b> صلاحيتك في البريد الداخلي للاطلاع دون إرسال أو رد.</div>':`<div class="card"><h3>${icon("mail",20)} رسالة جديدة</h3><form id="mailForm"><div class="form-grid">
 ${isEmp?'<input type="hidden" name="recipient_type" value="hr">':`<label>إلى<select name="recipient_type"><option value="employee">موظف محدد</option><option value="department">قسم كامل</option><option value="all">جميع الموظفين</option></select></label><label>الموظف<select name="employee_id"><option value="">اختر</option>${emps.map(x=>`<option value="${esc(x.id)}">${esc(x.name_ar)} - ${esc(x.department)}</option>`).join("")}</select></label><label>القسم<input name="department" placeholder="اسم القسم"></label>`}
 <label>الموضوع<input name="subject" required></label><label>اسم المرفق<input name="attachment_name"></label><label>رابط المرفق<input name="attachment_url" placeholder="https://"></label><label style="grid-column:1/-1">الرسالة<textarea name="body" required rows="4"></textarea></label></div><div class="form-actions"><button class="btn primary">${icon("send",16)} إرسال داخلي</button></div></form></div>`}
 <div class="grid" style="margin-top:1rem">${list(inboxRes,icon("inbox",19)+" الوارد","mailbox-inbox")}${list(outboxRes,icon("send",19)+" الصادر","mailbox-outbox")}</div>`;
 const f=$("#mailForm");if(f)f.onsubmit=async ev=>{ev.preventDefault();if(isEmp&&!e){toast("حسابك غير مرتبط بملف موظف، اطلب من مدير النظام الربط أولًا");return}await withBusy(f.querySelector('button'),guardHandler(async()=>{const fd=new FormData(f),obj={id:uid("mail"),sender_employee_id:isEmp?e.id:"",sender_name:isEmp?e.name_ar:(state.user.display_name||"الإدارة"),recipient_type:fd.get("recipient_type"),employee_id:fd.get("employee_id")||"",department:fd.get("department")||e?.department||"",subject:fd.get("subject"),body:fd.get("body"),attachment_name:fd.get("attachment_name")||"",attachment_url:fd.get("attachment_url")||"",parent_id:"",read_by:"",status:"جديدة",created_at:new Date().toLocaleString("ar-SA-u-nu-latn")};await saveRow("mailbox",obj);render()}))};
 // تعليم كمقروءة: status جماعي وread_by شخصي؛ الموظف لا يغيّر حالة
 // رسائل الكل/القسم أو صادره لشؤون العاملين للجميع، بل يضيف نفسه
 // لقائمة القرّاء فقط (الخادم يفرض القاعدة نفسها). الإدارة تعلّم الحالة.
 bindPagers(renderMailbox);
 $$("[data-read]").forEach(b=>b.onclick=guardHandler(()=>withBusy(b,async()=>{const m=rows.find(x=>sameId(x.id,b.dataset.read));if(m){const me=String(state.user.employee_id||state.user.username);const readers=[...new Set(String(m.read_by||"").split(",").map(x=>x.trim()).filter(Boolean).concat(me))];const personal=!isEmp||(m.recipient_type==="employee"&&sameId(m.employee_id,e?.id));await saveRow("mailbox",{...m,status:personal?"مقروءة":m.status,read_by:readers.join(",")});render()}})));
 $$("[data-reply]").forEach(b=>b.onclick=()=>{const m=rows.find(x=>sameId(x.id,b.dataset.reply));const subj=document.querySelector('[name="subject"]');if(subj){subj.value="رد: "+(m?.subject||"");subj.focus();window.scrollTo({top:0,behavior:"smooth"})}});
}
