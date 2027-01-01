// خدمات واتساب: القوالب والروابط وسجل الإرسال اليدوي.
import { state, empName } from "../core/state.js?v=42";
import { canEdit, assertCanEdit } from "../core/permissions.js?v=42";
import { getSettingRaw } from "../domain/settings.js?v=42";
import { computedAlerts } from "../domain/alerts.js?v=42";
import { companyName } from "../core/config.js?v=42";
import { saveRow } from "../core/repository.js?v=42";
import { normalizeSaudiMobile, sameId } from "../core/validation.js?v=42";
import { $, $$, esc, uid, fmtDate, copyText } from "../ui/dom.js?v=42";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=42";
import { goTo, render } from "../app/router.js?v=42";
import { icon } from "../ui/icons.js?v=42";
import { paginate, pagerHtml, bindPagers, pageSize, currentPage } from "../ui/pagination.js?v=42";
import { dataStore } from "../core/data-store.js?v=42";

export function waSenderNumber(){return getSettingRaw("whatsapp_sender_number").trim()}
export function waDigits(v){const m=normalizeSaudiMobile(v);return m?m.digits966:""}
export function waLink(mobile,message){const d=waDigits(mobile);return d?"https://wa.me/"+d+"?text="+encodeURIComponent(message):""}
let waItems=[];
export function waItem(template,emp,message){const e=typeof emp==="object"?emp:(state.data.employees||[]).find(x=>sameId(x.id,emp));return{template,employee_id:e?.id||"",recipient_name:e?.name_ar||"",mobile:e?.mobile||"",message}}
export function buildWaItems(){
 const items=[],company=companyName();
 computedAlerts().forEach(a=>{const e=(state.data.employees||[]).find(x=>sameId(x.id,a.employee_id));if(e)items.push(waItem("تنبيه انتهاء: "+a.alert_type,e,`السلام عليكم ${e.name_ar}،\nنود تذكيركم من ${company} بأن ${a.title} بتاريخ ${fmtDate(a.due_date)}.\nيرجى مراجعة شؤون العاملين لاستكمال التجديد أو المستندات المطلوبة.\nشكرًا لكم.`))});
 (state.data.leaves||[]).filter(l=>l.status==="قيد الإجراء"||l.manager_status==="قيد الإجراء"||l.hr_status==="قيد الإجراء").forEach(l=>{const e=(state.data.employees||[]).find(x=>sameId(x.id,l.employee_id));if(e)items.push(waItem("اعتماد إجازة",e,`السلام عليكم ${e.name_ar}،\nطلب إجازتكم (${l.leave_type}) من ${fmtDate(l.start_date)} إلى ${fmtDate(l.end_date)} ما زال قيد الاعتماد لدى المدير وشؤون العاملين في ${company}.\nسنعلمكم فور صدور القرار.`))});
 const periods=[...new Set((state.data.payroll||[]).map(r=>r.period).filter(Boolean))].sort().reverse(),latest=periods[0];
 if(latest)(state.data.payroll||[]).filter(r=>r.period===latest).forEach(r=>{const e=(state.data.employees||[]).find(x=>sameId(x.id,r.employee_id));if(e)items.push(waItem("إشعار راتب",e,`السلام عليكم ${e.name_ar}،\nتم تجهيز مسير راتب شهر ${latest} في ${company} وحالته: ${r.wps_status||r.status||"جاهز"}.\nلأي استفسار يرجى مراجعة الرواتب. لا تشارك بياناتك البنكية عبر واتساب.`))});
 (state.data.attendance||[]).filter(a=>a.absence_type&&a.absence_type!=="لا يوجد"||Number(a.late_minutes||0)>0).forEach(a=>{const e=(state.data.employees||[]).find(x=>sameId(x.id,a.employee_id));if(e)items.push(waItem("طلب عذر حضور",e,`السلام عليكم ${e.name_ar}،\nسجل الحضور بتاريخ ${fmtDate(a.date)} يحتاج توضيحًا (${a.absence_type!=="لا يوجد"?a.absence_type:"تأخير "+a.late_minutes+" دقيقة"}).\nيرجى إرسال العذر أو المستند المؤيد لشؤون العاملين في ${company}.`))});
 return items;
}

// قوالب حرفية مستخرجة من renderWhatsApp دون تغيير HTML الناتج.
function waGateHtml(){return `<div class="card wa-gate"><div class="wa-gate-icon">${icon("whatsapp",48)}</div><h3>لا يوجد رقم واتساب إرسال للشركة</h3>
  <p>خدمات واتساب متوقفة الآن، ولابد من إضافة رقم واتساب إرسال الشركة أولًا حتى يمكن تجهيز الرسائل وروابط الإرسال للعاملين.</p>
  ${state.user.role==="admin"?`<button class="btn primary big" id="waGoSettings">إضافة رقم واتساب الإرسال من إعدادات الشركة</button>`:`<p class="muted">اطلب من مدير النظام إضافة الرقم من قسم «مديرو النظام والصلاحيات» ← إعدادات الشركة.</p>`}
  <p class="muted">لن يتم إرسال أي رسالة قبل إضافة الرقم.</p></div>`}
function waHeadHtml(sender){return `
 <div class="card wa-head"><div><h3>${icon("whatsapp",20)} خدمات واتساب</h3><p>رقم إرسال الشركة: <b dir="ltr">${esc(sender)}</b></p>
 <p class="muted">الروابط تفتح واتساب بالرسالة جاهزة، والإرسال الفعلي يتم يدويًا من حساب واتساب. الإرسال التلقائي من رقم الشركة يحتاج تفعيل WhatsApp Business API واعتماد قوالب Meta، وهو غير مفعّل الآن.</p></div>
 <div class="actions"><button class="btn" id="waCopySelected">نسخ روابط المحدد</button><button class="btn gold" id="waSelectAll">تحديد صفحة العرض</button></div></div>
`}
function waRequestCardsHtml(sender,emps){return ` <div class="grid two" style="margin-top:1rem">
  <div class="card"><h3>${icon("file",20)} طلب مستند من عامل</h3><div class="form-grid"><label>العامل<select id="waDocEmp">${emps.map(e=>`<option value="${esc(e.id)}">${esc(e.name_ar)} - ${esc(e.employee_no||"")}</option>`).join("")}</select></label>
  <label>المستند المطلوب<select id="waDocType"><option>صورة الهوية / الإقامة</option><option>صورة الجواز</option><option>العقد الموقع</option><option>شهادة أو مؤهل</option><option>تقرير طبي</option><option>مستند آخر</option></select></label></div>
  <textarea id="waDocMsg" rows="5" style="width:100%;margin-top:.7rem"></textarea><div class="actions" style="margin-top:.6rem"><a class="btn primary" id="waDocOpen" target="_blank" rel="noopener">فتح واتساب</a><button class="btn" id="waDocCopy">نسخ</button>${canEdit("whatsapp")?`<button class="btn" id="waDocLog">تسجيل كمرسل يدويًا</button>`:""}</div></div>
  <div class="card"><h3>${icon("self-service",20)} طلب خدمة ذاتية من العامل</h3><p class="muted">يعبئ العامل الطلب فيتولد رابط واتساب إلى رقم الشركة <b dir="ltr">${esc(sender)}</b> لإرساله بنفسه.</p>
  <div class="form-grid"><label>اسم العامل<input id="waSelfName"></label><label>الرقم الوظيفي<input id="waSelfNo"></label>
  <label>نوع الطلب<select id="waSelfType"><option>طلب إجازة</option><option>تعريف راتب</option><option>تحديث بيانات</option><option>استفسار عن إقامة أو عقد</option><option>طلب مستند</option><option>أخرى</option></select></label>
  <label>التفاصيل<input id="waSelfDetails"></label></div>
  <textarea id="waSelfMsg" rows="5" style="width:100%;margin-top:.7rem"></textarea><div class="actions" style="margin-top:.6rem"><a class="btn primary" id="waSelfOpen" target="_blank" rel="noopener">فتح واتساب إلى الشركة</a><button class="btn" id="waSelfCopy">نسخ الطلب</button></div></div>
 </div>
`}
function waItemsHtml(){const page=paginate("whatsapp-items",waItems.map((it,i)=>({it,i})));return ` <div class="card" style="margin-top:1rem"><div class="toolbar"><b>${waItems.length} رسالة جاهزة</b><span class="muted">انتهاء إقامة/عقد/مستند، اعتماد إجازة، إشعار راتب، عذر حضور. عدّل نص أي رسالة قبل فتح واتساب، وحدد عدة رسائل لنسخ روابطها الفردية.</span></div>
 ${waItems.length?page.rows.map(({it,i})=>{const link=waLink(it.mobile,it.message);return `<div class="wa-item"><label class="wa-check"><input type="checkbox" data-wa-select="${i}"> تحديد</label>
 <div class="wa-main"><b>${esc(it.template)}</b> <span class="muted">${esc(it.recipient_name)} • ${esc(it.mobile||"لا يوجد جوال")}</span>
 <textarea rows="4" data-wa-msg="${i}">${esc(it.message)}</textarea>
 <div class="actions">${link?`<a class="btn small primary" data-wa-open="${i}" href="${link}" target="_blank" rel="noopener">فتح واتساب</a>`:`<span class="badge red">رقم جوال غير صالح أو مفقود</span>`}
 <button class="btn small" data-wa-copy="${i}">نسخ الرسالة</button>${canEdit("whatsapp")?`<button class="btn small" data-wa-log="${i}">تسجيل كمرسل يدويًا</button>`:""}</div></div></div>`}).join(""):`<div class="empty">لا رسائل جاهزة الآن. ستظهر هنا تنبيهات الانتهاء والإجازات المعلقة وإشعارات الراتب وأعذار الحضور.</div>`}
 ${pagerHtml("whatsapp-items",waItems.length)}<div id="waBulkOut"></div></div>
`}
function waLogHtml(res){const logs=res.rows;return ` <div class="card" style="margin-top:1rem"><h3>${icon("audit",20)} سجل إرسال واتساب اليدوي</h3>${logs.length?`<div class="table-wrap"><table><thead><tr><th>الوقت</th><th>القالب</th><th>المستلم</th><th>الجوال</th><th>الحالة</th><th>بواسطة</th></tr></thead><tbody>${logs.map(l=>`<tr><td>${esc(l.created_at||"")}</td><td>${esc(l.template||"")}</td><td>${esc(l.recipient_name||empName(l.employee_id))}</td><td dir="ltr">${esc(l.mobile||"")}</td><td>${esc(l.status||"")}</td><td>${esc(l.sent_by||"")}</td></tr>`).join("")}</tbody></table></div>${pagerHtml("whatsapp-log",res.total)}`:`<div class="empty">لا إرسال مسجل بعد.</div>`}</div>`}

export async function renderWhatsApp(){
 const sender=waSenderNumber(),senderDigits=waDigits(sender);
 if(!senderDigits){
  $("#content").innerHTML=waGateHtml();
  const b=$("#waGoSettings");if(b)b.onclick=()=>{goTo("users");setTimeout(()=>$("#waSenderNumber")?.focus(),50)};
  return;
 }
 const [emps,logRes]=await Promise.all([
   dataStore.fetchLookup("employees",["name_ar","employee_no","mobile","department"]),
   dataStore.fetchPage("whatsapp",{slot:"whatsapp-log",page:currentPage("whatsapp-log",Number.MAX_SAFE_INTEGER),page_size:pageSize(),sort:{field:"created_at",dir:"desc"}})
 ]);
 if(logRes.stale)return;
 state.data.employees=emps;
 waItems=buildWaItems();
 const logs=logRes;
 $("#content").innerHTML=waHeadHtml(sender)+waRequestCardsHtml(sender,emps)+waItemsHtml()+waLogHtml(logs);
 bindPagers(renderWhatsApp);
 const msgOf=i=>document.querySelector(`[data-wa-msg="${i}"]`).value;
 $$("[data-wa-msg]").forEach(t=>t.oninput=()=>{const i=t.dataset.waMsg,a=document.querySelector(`[data-wa-open="${i}"]`);if(a)a.href=waLink(waItems[i].mobile,t.value)});
 $$("[data-wa-copy]").forEach(b=>b.onclick=guardHandler(async()=>{toast(await copyText(msgOf(b.dataset.waCopy))?"تم نسخ الرسالة":"تعذر النسخ، انسخ يدويًا")}));
 $$("[data-wa-log]").forEach(b=>b.onclick=guardHandler(()=>withBusy(b,async()=>{const i=b.dataset.waLog,it=waItems[i];await logWhatsApp({...it,message:msgOf(i)});toast("تم تسجيل الإرسال اليدوي");render()})));
 $("#waSelectAll").onclick=()=>$$("[data-wa-select]").forEach(c=>c.checked=true);
 $("#waCopySelected").onclick=guardHandler(async()=>{const sel=$$("[data-wa-select]").filter(c=>c.checked).map(c=>Number(c.dataset.waSelect));
  if(!sel.length){toast("حدد رسالة واحدة على الأقل");return}
  const lines=sel.map(i=>{const it=waItems[i],link=waLink(it.mobile,msgOf(i));return `${it.recipient_name} (${it.template}): ${link||"لا يوجد رقم صالح"}`});
  if(!await copyText(lines.join("\n")))toast("تعذر النسخ التلقائي، الروابط ظاهرة بالأسفل");
  $("#waBulkOut").innerHTML=`<div class="wa-bulk"><b>روابط فردية للمحدد (${sel.length}) — افتح كل رابط على حدة:</b>${sel.map(i=>{const it=waItems[i],link=waLink(it.mobile,msgOf(i));return link?`<a class="btn small" href="${link}" target="_blank" rel="noopener">واتساب ${esc(it.recipient_name)}</a>`:`<span class="badge red">${esc(it.recipient_name)}: لا رقم صالح</span>`}).join("")}</div>`;
  toast("تم نسخ "+sel.length+" رابط فردي")});
 const docRefresh=()=>{const e=emps.find(x=>sameId(x.id,$("#waDocEmp").value)),doc=$("#waDocType").value;if(!e)return;
  $("#waDocMsg").value=`السلام عليكم ${e.name_ar}،\nيرجى تزويد شؤون العاملين في ${companyName()} بـ: ${doc}.\nيمكنكم الرد على هذه الرسالة بالمستند، وسيُحفظ في ملفكم.\nشكرًا لكم.`;
  const link=waLink(e.mobile,$("#waDocMsg").value),a=$("#waDocOpen");a.href=link||"#";a.classList.toggle("disabled",!link);a.textContent=link?"فتح واتساب":"لا يوجد جوال صالح للعامل"};
 $("#waDocEmp").onchange=docRefresh;$("#waDocType").onchange=docRefresh;$("#waDocMsg").oninput=()=>{const e=emps.find(x=>sameId(x.id,$("#waDocEmp").value));$("#waDocOpen").href=waLink(e?.mobile,$("#waDocMsg").value)||"#"};docRefresh();
 $("#waDocCopy").onclick=guardHandler(async()=>{toast(await copyText($("#waDocMsg").value)?"تم نسخ طلب المستند":"تعذر النسخ")});
 const waDocLog=$("#waDocLog");if(waDocLog)waDocLog.onclick=guardHandler(()=>withBusy(waDocLog,async()=>{const e=emps.find(x=>sameId(x.id,$("#waDocEmp").value));await logWhatsApp(waItem("طلب مستند: "+$("#waDocType").value,e,$("#waDocMsg").value));toast("تم تسجيل الإرسال اليدوي");render()}));
 const selfRefresh=()=>{const name=$("#waSelfName").value.trim()||"—",no=$("#waSelfNo").value.trim()||"—",type=$("#waSelfType").value,det=$("#waSelfDetails").value.trim()||"—";
  $("#waSelfMsg").value=`السلام عليكم شؤون العاملين،\nأنا ${name}، الرقم الوظيفي ${no}.\nأطلب: ${type}.\nالتفاصيل: ${det}\nشكرًا لكم.`;
  $("#waSelfOpen").href=waLink(sender,$("#waSelfMsg").value)};
 ["waSelfName","waSelfNo","waSelfType","waSelfDetails"].forEach(id=>$("#"+id).oninput=selfRefresh);selfRefresh();
 $("#waSelfCopy").onclick=guardHandler(async()=>{toast(await copyText($("#waSelfMsg").value)?"تم نسخ الطلب":"تعذر النسخ")});
}
export async function logWhatsApp(it){
 assertCanEdit("whatsapp","صلاحيتك في واتساب للعرض فقط، لا يمكن تسجيل إرسال");
 if(!waDigits(waSenderNumber()))throw new Error("لا يوجد رقم واتساب إرسال للشركة، أضفه أولًا من إعدادات الشركة");
 await saveRow("whatsapp",{id:uid("wa"),employee_id:it.employee_id||"",template:it.template,recipient_name:it.recipient_name,mobile:it.mobile,message:it.message,status:"أُرسل يدويًا",sent_by:state.user.username,created_at:new Date().toLocaleString("ar-SA-u-nu-latn")},false);
}
