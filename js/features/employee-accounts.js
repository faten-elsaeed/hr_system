// حسابات دخول الموظفين: التوليد وإعادة الرقم السري والبطاقات وإرسال البيانات.
import { state } from "../core/state.js?v=31";
import { userPerms, defaultPerms, assertAdmin } from "../core/permissions.js?v=31";
import { getSettingRaw } from "../domain/settings.js?v=31";
import { api } from "../core/api-client.js?v=31";
import { apiMode } from "../core/config.js?v=31";
import { dataStore } from "../core/data-store.js?v=31";
import { saveRow, saveDemo } from "../core/repository.js?v=31";
import { normalizeSaudiMobile, sameId } from "../core/validation.js?v=31";
import { esc, uid } from "../ui/dom.js?v=31";
import { toast, withBusy } from "../ui/toast.js?v=31";
import { confirmModal } from "../ui/modal.js?v=31";
import { waSenderNumber } from "./whatsapp.js?v=31";
import { render } from "../app/router.js?v=31";

export function permSummary(u){if(u.role==="admin")return "كل الأقسام: عرض وتعديل";const p=userPerms(u),e=Object.values(p).filter(v=>v==="edit").length,v=Object.values(p).filter(v=>v==="view").length;return e+" تعديل • "+v+" عرض فقط"}

const lastGeneratedPins={};
export function empAccountUser(empId){return (state.data.users||[]).find(u=>u.role==="employee"&&String(u.employee_id)===String(empId))}
export function genPin(){const a=new Uint32Array(1);crypto.getRandomValues(a);return String(100000+(a[0]%900000))}
export async function generateEmployeeAccounts(){
 assertAdmin("توليد حسابات الموظفين لمدير النظام فقط");
 if(!await confirmModal("حسابات الموظفين","توليد حساب اطلاع فقط لكل موظف نشط ليس له حساب، برقم سري مولّد؟ ستظهر الأرقام مرة واحدة للبطاقات والواتساب.","توليد الحسابات"))return;
 await withBusy("generate-employee-accounts",async()=>{try{
  let created=[];
  if(apiMode()){const r=await api("generateEmployeeAccounts",{});created=(r.created||[]).map(c=>({...c,user_id:c.user_id||c.id||"",name:c.name||c.name_ar||""}));dataStore.invalidateAudit();dataStore.invalidate(["users"])}
  else{const users=[...(state.data.users||[])];(state.data.employees||[]).filter(e=>e.employment_status==="نشط"&&!empAccountUser(e.id)).forEach(e=>{let username=String(e.employee_no||e.national_id||e.mobile||e.id).trim();if(users.some(u=>u.username.toLowerCase()===username.toLowerCase()))username=username+"-"+String(e.id).slice(-4);const pin=genPin();const u={id:uid("usr"),username,display_name:e.name_ar,role:"employee",employee_id:e.id,branch_scope:e.branch||"الكل",department_scope:e.department||"الكل",permissions:JSON.stringify(defaultPerms("employee")),last_login_at:"",status:"نشط",demo_password:pin};users.unshift(u);created.push({user_id:u.id,employee_id:e.id,username,pin,name:e.name_ar})});dataStore.setRows("users",users);saveDemo()}
  created.forEach(c=>lastGeneratedPins[c.user_id]=c.pin);
  toast(created.length?"تم توليد "+created.length+" حساب موظف":"كل الموظفين النشطين لديهم حسابات");
  render();if(created.length)printEmployeeCards(created.map(c=>c.user_id));
 }catch(err){toast(err.message)}});
}
export async function resetEmployeePin(userId){
 assertAdmin("إعادة الرقم السري لمدير النظام فقط");
 const u=(state.data.users||[]).find(x=>sameId(x.id,userId));if(!u)return;
 if(!await confirmModal("رقم سري جديد","توليد رقم سري جديد للموظف "+(u.display_name||u.username)+"؟ سيتوقف الرقم القديم فورًا.","توليد"))return;
 await withBusy("reset-pin:"+userId,async()=>{try{let pin;if(apiMode()){const r=await api("resetEmployeePin",{id:userId});pin=r.pin;dataStore.invalidateAudit()}else{pin=genPin();u.demo_password=pin;saveDemo()}
 lastGeneratedPins[userId]=pin;toast("الرقم السري الجديد: "+pin+" — أرسله واتساب أو اطبع البطاقة الآن");render()}catch(err){toast(err.message)}});
}
export function employeeLoginMessage(u,pin){
 const e=(state.data.employees||[]).find(x=>sameId(x.id,u.employee_id))||{};
 const contacts=getSettingRaw("hr_contacts").trim();
 return "السلام عليكم "+(e.name_ar||u.display_name||"")+"\nبيانات دخولك لنظام شؤون العاملين (اطلاع على بياناتك فقط):\nاسم المستخدم: "+u.username+"\nالرقم السري: "+pin+"\nيمكنك الدخول أيضًا برقم الهوية أو رقم الجوال مع الرقم السري.\nالرابط: "+location.origin+location.pathname+(contacts?"\nلأي مشكلة تواصل مع شؤون العاملين:\n"+contacts:"")+"\nحافظ على الرقم السري ولا تشاركه مع أحد.";
}
export async function sendEmployeeWhatsApp(userId){
 assertAdmin("إرسال بيانات الدخول لمدير النظام فقط");
 const u=(state.data.users||[]).find(x=>sameId(x.id,userId));if(!u)return;
 const sender=waSenderNumber();if(!sender){toast("لا يوجد رقم واتساب إرسال للشركة، لابد من إضافته أولًا من إعدادات الشركة قبل الإرسال");return}
 const pin=lastGeneratedPins[userId];if(!pin){toast("الرقم السري لا يظهر إلا عند التوليد؛ اضغط «رقم سري جديد» أولًا ثم أرسل واتساب");return}
 let e=(state.data.employees||[]).find(x=>sameId(x.id,u.employee_id))||{};
 if(!e.mobile&&apiMode()){
   // جوال الموظف لم يعد يُجلب مع فتح قسم المديرين: lookup خفيف عند الحاجة.
   try{const emps=await dataStore.fetchLookup("employees",["name_ar","mobile"]);state.data.employees=emps;e=emps.find(x=>sameId(x.id,u.employee_id))||e}catch(err){console.warn("employees lookup",err)}
 }
 const mobile=normalizeSaudiMobile(e.mobile);if(!mobile){toast("رقم جوال الموظف غير صحيح أو غير محفوظ");return}
 const msg=employeeLoginMessage(u,pin);
 try{await withBusy("send-emp-wa:"+userId,()=>saveRow("whatsapp",{id:uid("wa"),employee_id:e.id||"",template:"بيانات دخول موظف",recipient_name:e.name_ar||u.display_name,mobile:mobile.intl,message:msg.replace(pin,"******"),status:"أُرسل يدويًا",sent_by:state.user.username,created_at:new Date().toLocaleString("ar-SA-u-nu-latn")},false))}catch(err){toast(err.message);return}
 window.open("https://wa.me/"+mobile.digits966+"?text="+encodeURIComponent(msg),"_blank","noopener");
 toast("افتح واتساب من حساب الشركة "+sender+" واضغط إرسال");
}
export async function printEmployeeCards(userIds){
 let users=(state.data.users||[]).filter(u=>u.role==="employee"&&(!userIds||userIds.some(id=>sameId(id,u.id))));
 if(apiMode()&&(!userIds||users.length<userIds.length)){
   // طباعة صريحة: جلب حسابات الموظفين المفلترة وقائمة أسماء خفيفة عند الطلب.
   const [all,emps]=await Promise.all([dataStore.fetchAllFiltered("users",{filters:{role:"employee"}}),dataStore.fetchLookup("employees",["name_ar","department"])]);
   state.data.employees=emps;
   users=all.filter(u=>!userIds||userIds.some(id=>sameId(id,u.id)));
 }
 if(!users.length){toast("لا توجد حسابات موظفين للطباعة");return}
 const cards=users.map(u=>{const e=(state.data.employees||[]).find(x=>sameId(x.id,u.employee_id))||{};const pin=lastGeneratedPins[u.id]||"•••••• (ولّد رقمًا جديدًا لإظهاره)";return `<div style="border:2px solid #14532d;border-radius:12px;padding:14px;break-inside:avoid"><b>حساب موظف — اطلاع فقط</b><br>${esc(e.name_ar||u.display_name||"")}<br>القسم: ${esc(e.department||"—")}<br>اسم المستخدم: <b dir="ltr">${esc(u.username)}</b><br>الرقم السري: <b dir="ltr">${esc(pin)}</b><br><small>الدخول أيضًا برقم الهوية أو الجوال. لا تشارك الرقم السري.</small></div>`}).join("");
 const w=window.open("","_blank");if(!w){toast("اسمح بالنوافذ المنبثقة لطباعة البطاقات");return}
 w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>بطاقات حسابات الموظفين</title><style>body{font-family:Tahoma,Arial;padding:16px}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}@media print{button{display:none}}</style></head><body><h2>بطاقات حسابات الموظفين</h2><button onclick="print()">طباعة</button><div class="grid">${cards}</div></body></html>`);w.document.close();
}
