/* حسابات دخول الموظفين: التوليد وإعادة الرقم السري والبطاقات — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function permSummary(u){if(u.role==="admin")return "كل الأقسام: عرض وتعديل";const p=parsePerms(u.permissions)||defaultPerms(u.role),e=Object.values(p).filter(v=>v==="edit").length,v=Object.values(p).filter(v=>v==="view").length;return e+" تعديل • "+v+" عرض فقط"}

let lastGeneratedPins={};
function empAccountUser(empId){return (state.data.users||[]).find(u=>u.role==="employee"&&String(u.employee_id)===String(empId))}
function genPin(){const a=new Uint32Array(1);crypto.getRandomValues(a);return String(100000+(a[0]%900000))}
async function generateEmployeeAccounts(){
 if(!await confirmModal("حسابات الموظفين","توليد حساب اطلاع فقط لكل موظف نشط ليس له حساب، برقم سري مولّد؟ ستظهر الأرقام مرة واحدة للبطاقات والواتساب.","توليد الحسابات"))return;
 try{
  let created=[];
  if(apiMode()){const r=await api("generateEmployeeAccounts",{});created=r.created||[];const boot=await api("bootstrap",{});state.data=boot.data||boot}
  else{const users=state.data.users=state.data.users||[];(state.data.employees||[]).filter(e=>e.employment_status==="نشط"&&!empAccountUser(e.id)).forEach(e=>{let username=String(e.employee_no||e.national_id||e.mobile||e.id).trim();if(users.some(u=>u.username.toLowerCase()===username.toLowerCase()))username=username+"-"+String(e.id).slice(-4);const pin=genPin();const u={id:uid("usr"),username,display_name:e.name_ar,role:"employee",employee_id:e.id,branch_scope:e.branch||"الكل",department_scope:e.department||"الكل",permissions:JSON.stringify(defaultPerms("employee")),last_login_at:"",status:"نشط",demo_password:pin};users.unshift(u);created.push({user_id:u.id,employee_id:e.id,username,pin,name:e.name_ar})});saveDemo()}
  created.forEach(c=>lastGeneratedPins[c.user_id]=c.pin);
  toast(created.length?"تم توليد "+created.length+" حساب موظف":"كل الموظفين النشطين لديهم حسابات");
  render();if(created.length)printEmployeeCards(created.map(c=>c.user_id));
 }catch(err){toast(err.message)}
}
async function resetEmployeePin(userId){
 const u=(state.data.users||[]).find(x=>x.id===userId);if(!u)return;
 if(!await confirmModal("رقم سري جديد","توليد رقم سري جديد للموظف "+(u.display_name||u.username)+"؟ سيتوقف الرقم القديم فورًا.","توليد"))return;
 try{let pin;if(apiMode()){const r=await api("resetEmployeePin",{id:userId});pin=r.pin}else{pin=genPin();u.demo_password=pin;saveDemo()}
 lastGeneratedPins[userId]=pin;toast("الرقم السري الجديد: "+pin+" — أرسله واتساب أو اطبع البطاقة الآن");render()}catch(err){toast(err.message)}
}
function employeeLoginMessage(u,pin){
 const e=(state.data.employees||[]).find(x=>x.id===u.employee_id)||{};
 const contacts=String((state.data.settings||[]).find(x=>x.key==="hr_contacts")?.value||"").trim();
 return "السلام عليكم "+(e.name_ar||u.display_name||"")+"\nبيانات دخولك لنظام شؤون العاملين (اطلاع على بياناتك فقط):\nاسم المستخدم: "+u.username+"\nالرقم السري: "+pin+"\nيمكنك الدخول أيضًا برقم الهوية أو رقم الجوال مع الرقم السري.\nالرابط: "+location.origin+location.pathname+(contacts?"\nلأي مشكلة تواصل مع شؤون العاملين:\n"+contacts:"")+"\nحافظ على الرقم السري ولا تشاركه مع أحد.";
}
async function sendEmployeeWhatsApp(userId){
 const u=(state.data.users||[]).find(x=>x.id===userId);if(!u)return;
 const sender=waSenderNumber();if(!sender){toast("لا يوجد رقم واتساب إرسال للشركة، لابد من إضافته أولًا من إعدادات الشركة قبل الإرسال");return}
 const pin=lastGeneratedPins[userId];if(!pin){toast("الرقم السري لا يظهر إلا عند التوليد؛ اضغط «رقم سري جديد» أولًا ثم أرسل واتساب");return}
 const e=(state.data.employees||[]).find(x=>x.id===u.employee_id)||{};
 const mobile=String(e.mobile||"").replace(/[٠-٩]/g,d=>"٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[\s\-()]/g,"");
 const m=mobile.match(/^(?:\+?966|00966|0)?(5\d{8})$/);if(!m){toast("رقم جوال الموظف غير صحيح أو غير محفوظ");return}
 const msg=employeeLoginMessage(u,pin);
 try{await saveRow("whatsapp",{id:uid("wa"),employee_id:e.id||"",template:"بيانات دخول موظف",recipient_name:e.name_ar||u.display_name,mobile:"+966"+m[1],message:msg.replace(pin,"******"),status:"أُرسل يدويًا",sent_by:state.user.username,created_at:new Date().toLocaleString("ar-SA-u-nu-latn")},false)}catch(err){toast(err.message);return}
 window.open("https://wa.me/966"+m[1]+"?text="+encodeURIComponent(msg),"_blank","noopener");
 toast("افتح واتساب من حساب الشركة "+sender+" واضغط إرسال");
}
function printEmployeeCards(userIds){
 const users=(state.data.users||[]).filter(u=>u.role==="employee"&&(!userIds||userIds.includes(u.id)));
 if(!users.length){toast("لا توجد حسابات موظفين للطباعة");return}
 const cards=users.map(u=>{const e=(state.data.employees||[]).find(x=>x.id===u.employee_id)||{};const pin=lastGeneratedPins[u.id]||"•••••• (ولّد رقمًا جديدًا لإظهاره)";return `<div style="border:2px solid #14532d;border-radius:12px;padding:14px;break-inside:avoid"><b>حساب موظف — اطلاع فقط</b><br>${esc(e.name_ar||u.display_name||"")}<br>القسم: ${esc(e.department||"—")}<br>اسم المستخدم: <b dir="ltr">${esc(u.username)}</b><br>الرقم السري: <b dir="ltr">${esc(pin)}</b><br><small>الدخول أيضًا برقم الهوية أو الجوال. لا تشارك الرقم السري.</small></div>`}).join("");
 const w=window.open("","_blank");if(!w){toast("اسمح بالنوافذ المنبثقة لطباعة البطاقات");return}
 w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>بطاقات حسابات الموظفين</title><style>body{font-family:Tahoma,Arial;padding:16px}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}@media print{button{display:none}}</style></head><body><h2>بطاقات حسابات الموظفين</h2><button onclick="print()">طباعة</button><div class="grid">${cards}</div></body></html>`);w.document.close();
}
function hrContactsHtml(){
 const raw=String((state.data.settings||[]).find(x=>x.key==="hr_contacts")?.value||"").trim();
 if(!raw)return `<div class="card" style="margin-top:1rem"><h3>📞 التواصل مع شؤون العاملين</h3><p class="muted">حسابك للاطلاع فقط دون تعديل. إذا وجدت مشكلة في بياناتك تواصل مع شؤون العاملين.</p></div>`;
 const rows=raw.split(/\n+/).map(line=>{const m=line.match(/(05\d{8}|\+?9665\d{8})/);const num=m?m[1].replace(/^\+?966/,"0"):"";const label=line.replace(/[:：]?\s*(05\d{8}|\+?9665\d{8})/,"").trim()||"شؤون العاملين";return num?`<p><b>${esc(label)}</b> <span dir="ltr">${esc(num)}</span> <a class="btn small" href="tel:${esc(num)}">اتصال</a> <a class="btn small" target="_blank" rel="noopener" href="https://wa.me/966${esc(num.slice(1))}">واتساب</a></p>`:`<p>${esc(line)}</p>`}).join("");
 return `<div class="card" style="margin-top:1rem"><h3>📞 التواصل مع شؤون العاملين</h3><p class="muted">حسابك للاطلاع فقط دون تعديل. إذا وجدت مشكلة في بياناتك تواصل معنا:</p>${rows}</div>`;
}
