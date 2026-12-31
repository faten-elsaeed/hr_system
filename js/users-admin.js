/* مديرو النظام والصلاحيات: عرض المستخدمين وإدارتهم — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function renderUsers(){
 if(state.user.role!=="admin"){$("#content").innerHTML=`<div class="card empty">قسم مديري النظام والصلاحيات للمدير فقط.</div>`;return}
 const rows=filteredRows("users"),audits=(state.data.audit||[]).slice(0,12);
 const waSender=(state.data.settings||[]).find(x=>x.key==="whatsapp_sender_number")?.value||"";
 $("#content").innerHTML=`<div class="card" style="margin-bottom:1rem"><h3>👥 الموظفون المكررون</h3><p class="muted">لمدير النظام فقط: كشف النسخ المكررة بالرقم الوظيفي أو الهوية أو الجوال ودمجها مع الإبقاء على السجل الأكمل ونقل السجلات المرتبطة وحذف النسخ حذفًا ناعمًا مسجلًا في التدقيق.</p><div class="toolbar"><button class="btn primary" id="dupEmployeesBtn">🔍 فحص الموظفين المكررين</button></div></div><div class="card" style="margin-bottom:1rem"><h3>💾 النسخة الاحتياطية لقاعدة البيانات</h3><p class="muted">لمدير النظام فقط: تنزيل نسخة كاملة من كل أوراق قاعدة البيانات شاملة السجلات المحذوفة ناعمًا، دون تجزئات كلمات المرور أو الجلسات. الملف حساس (عاملون ورواتب) فاحفظه في مكان آمن ولا ترسله لأحد. تُسجَّل كل عملية تنزيل في سجل التدقيق.</p><div class="toolbar"><button class="btn primary" id="dbBackupJsonBtn">⬇ نسخة JSON كاملة</button><button class="btn" id="dbBackupExcelBtn">⬇ نسخة Excel كاملة</button></div></div><div class="card" style="margin-bottom:1rem"><h3>🧑‍💼 حسابات الموظفين (اطلاع فقط)</h3><p class="muted">حساب لكل موظف نشط: اسم المستخدم هو الرقم الوظيفي، والدخول أيضًا برقم الهوية أو الجوال مع الرقم السري المولّد (6 أرقام، يظهر مرة واحدة). الموظف يرى بياناته فقط دون تعديل، ومشكلته يتواصل بها مع شؤون العاملين.</p><div class="toolbar"><button class="btn primary" id="genEmpAccountsBtn">🔢 توليد حسابات الموظفين الناقصة</button><button class="btn" id="printEmpCardsBtn">🪪 طباعة بطاقات الحسابات</button></div><label style="display:block;margin-top:.7rem">أرقام شؤون العاملين للتواصل (سطر لكل رقم، تظهر للموظف في «حسابي»)<textarea id="hrContacts" rows="2" style="width:100%" placeholder="شؤون العاملين: 05xxxxxxxx">${esc((state.data.settings||[]).find(x=>x.key==="hr_contacts")?.value||"")}</textarea></label><button class="btn" id="saveHrContacts">حفظ أرقام التواصل</button></div><div class="card" style="margin-bottom:1rem"><h3>🖐 ربط جهاز البصمة ZKTeco MB10</h3><p class="muted">الجهاز على شبكة المدرسة الداخلية، والموقع لا يصله مباشرة: وسيط صغير على كمبيوتر داخل المدرسة (مكتبك أو مسؤول شؤون العاملين) يقرأ البصمات كل 5 دقائق ويرفعها هنا. املأ الإعدادات الآن، وبكرة لما يتوفر IP الجهاز نكمل الربط. رقم كل موظف على الجهاز يُكتب في ملفه «رقم الموظف على جهاز البصمة».</p><div class="form-grid"><label>IP جهاز البصمة<input id="fpIp" dir="ltr" placeholder="192.168.1.201" value="${esc((state.data.settings||[]).find(x=>x.key==="fingerprint_ip")?.value||"")}"></label><label>المنفذ<input id="fpPort" dir="ltr" type="number" value="${esc((state.data.settings||[]).find(x=>x.key==="fingerprint_port")?.value||"4370")}"></label><label>بداية الدوام<input id="fpStart" type="time" value="${esc((state.data.settings||[]).find(x=>x.key==="work_start")?.value||"07:00")}"></label><label>سماحية التأخير (دقيقة)<input id="fpGrace" type="number" min="0" value="${esc((state.data.settings||[]).find(x=>x.key==="grace_minutes")?.value||"10")}"></label></div><div class="toolbar" style="margin-top:.6rem"><button class="btn primary" id="saveFpBtn">حفظ إعدادات البصمة</button><button class="btn" id="fpTokenBtn">🔑 توليد رمز الوسيط</button><button class="btn" id="fpTestBtn">اختبار جاهزية الربط</button></div><p class="muted" id="fpStatus">حالة المزامنة: ${esc((state.data.settings||[]).find(x=>x.key==="fingerprint_last_sync")?.value||"لم تتم مزامنة بعد — بانتظار تشغيل الوسيط على كمبيوتر المدرسة")}</p></div><div class="card" style="margin-bottom:1rem"><h3>🏢 إعدادات الشركة</h3><div class="form-grid"><label>رقم واتساب الإرسال (للإرسال مستقبلًا)<input id="waSenderNumber" dir="ltr" inputmode="tel" placeholder="05xxxxxxxx" value="${esc(waSender)}"></label><div><button class="btn primary" id="saveWaSender" style="margin-top:1.35rem">حفظ الرقم</button></div></div><p class="muted">يُحفظ الرقم فقط الآن بصيغة سعودية صحيحة، ولا يوجد أي إرسال واتساب حاليًا. يُستخدم مستقبلًا عند تفعيل WhatsApp Business API.</p></div><div class="toolbar"><input class="search" id="searchInput" placeholder="بحث باسم المستخدم أو الاسم أو الدور…" value="${esc(state.search)}"><div class="spacer"></div><button class="btn" id="exportBtn">تصدير CSV</button><button class="btn primary" id="addUserBtn">＋ إضافة مستخدم</button></div>
 <div class="grid kpi">${[["🔐","كل المستخدمين",(state.data.users||[]).length],["👑","مديرو نظام نشطون",(state.data.users||[]).filter(u=>u.role==="admin"&&u.status==="نشط").length],["✅","نشطون",(state.data.users||[]).filter(u=>u.status==="نشط").length],["⛔","موقوفون",(state.data.users||[]).filter(u=>u.status!=="نشط").length]].map(x=>`<div class="card kpi-card"><div class="icon">${x[0]}</div><b>${x[2]}</b><span>${x[1]}</span></div>`).join("")}</div>
 <div class="card" style="margin-top:1rem"><div class="toolbar"><b>${rows.length} مستخدم</b><span class="muted">الأدوار: مدير نظام، شؤون عاملين، رواتب، مدير قسم، مشاهد — والصلاحيات التفصيلية لكل قسم عرض/تعديل/منع، مع نطاق فرع وقسم.</span></div>
 ${rows.length?`<div class="table-wrap"><table><thead><tr><th>المستخدم</th><th>الاسم</th><th>الدور</th><th>النطاق</th><th>الصلاحيات</th><th>آخر دخول</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
 ${rows.map(u=>`<tr><td><b dir="ltr">${esc(u.username)}</b>${u.id===state.user.id?' <span class="badge gold">أنت</span>':""}</td><td>${esc(u.display_name||"—")}</td><td><span class="badge ${u.role==="admin"?"gold":"blue"}">${esc(ROLE_LABELS[u.role]||u.role)}</span></td><td>${esc(u.branch_scope||"الكل")} / ${esc(u.department_scope||"الكل")}</td><td>${esc(permSummary(u))}</td><td>${esc(u.last_login_at||"لم يدخل بعد")}</td><td>${valueHtml("users",{key:"status"},u)}</td>
 <td><div class="actions"><button class="btn small" data-user-edit="${esc(u.id)}">تعديل والصلاحيات</button><button class="btn small" data-user-reset="${esc(u.id)}">إعادة كلمة المرور</button><button class="btn small" data-user-toggle="${esc(u.id)}">${u.status==="نشط"?"إيقاف":"تفعيل"}</button>${u.role==="employee"?`<button class="btn small" data-emp-pin="${esc(u.id)}">🔢 رقم سري جديد</button><button class="btn small" data-emp-wa="${esc(u.id)}">💬 واتساب البيانات</button><button class="btn small" data-emp-card="${esc(u.id)}">🪪 بطاقة</button>`:""}<button class="btn small danger" data-user-delete="${esc(u.id)}">حذف</button></div></td></tr>`).join("")}
 </tbody></table></div>`:`<div class="empty">لا يوجد مستخدمون مطابقون.</div>`}
 <p class="muted">كلمات المرور 6 حروف على الأقل وتُحفظ مجزأة في الخادم فقط. إيقاف أو حذف أو تغيير دور/صلاحيات أي مستخدم ينهي جلساته. لا يمكن إيقاف أو حذف نفسك أو آخر مدير نظام نشط.</p></div>
 <div class="card" style="margin-top:1rem"><h3>🧾 آخر نشاط في سجل التدقيق</h3>${audits.length?`<div class="table-wrap"><table><thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>القسم</th><th>التفاصيل</th></tr></thead><tbody>${audits.map(a=>`<tr><td>${esc(a.created_at||"")}</td><td>${esc(a.username||"")}</td><td>${esc(a.action||"")}</td><td>${esc(a.entity||"")}</td><td>${esc(String(a.details||"").slice(0,140))}</td></tr>`).join("")}</tbody></table></div>`:`<div class="empty">لا نشاط مسجل بعد.</div>`}</div>`;
 const s=$("#searchInput");s.oninput=e=>{state.search=e.target.value;const pos=e.target.selectionStart;renderUsers();const n=$("#searchInput");n.focus();n.setSelectionRange(pos,pos)};
 $("#exportBtn").onclick=()=>exportCSV("users",rows.map(u=>({...u,role:ROLE_LABELS[u.role]||u.role,permissions:permSummary(u)})));
 const dupB=$("#dupEmployeesBtn");if(dupB)dupB.onclick=openDuplicateEmployees;const dbJ=$("#dbBackupJsonBtn");if(dbJ)dbJ.onclick=()=>downloadAdminBackup("json");const dbX=$("#dbBackupExcelBtn");if(dbX)dbX.onclick=()=>downloadAdminBackup("excel");
 $("#addUserBtn").onclick=()=>openUserForm(null);
 $("#saveWaSender").onclick=async()=>{const raw=$("#waSenderNumber").value.replace(/[\s\-()]/g,"");const m=raw.match(/^(?:\+?966|0)?(5\d{8})$/);if(!m){toast("اكتب رقم جوال سعودي صحيح بصيغة 05xxxxxxxx");return}const value="+966"+m[1];const old=(state.data.settings||[]).find(x=>x.key==="whatsapp_sender_number");try{await saveRow("settings",{id:old?.id||uid("set"),key:"whatsapp_sender_number",value,effective_from:today(),description:"رقم واتساب إرسال الشركة - للإرسال مستقبلًا عند تفعيل WhatsApp Business API"},false);toast("تم حفظ رقم واتساب الإرسال "+value);render()}catch(err){toast(err.message)}};
 $$("[data-user-edit]").forEach(b=>b.onclick=()=>openUserForm((state.data.users||[]).find(u=>u.id===b.dataset.userEdit)));
 $$("[data-user-reset]").forEach(b=>b.onclick=()=>resetUserPassword((state.data.users||[]).find(u=>u.id===b.dataset.userReset)));
 const genBtn=$("#genEmpAccountsBtn");if(genBtn)genBtn.onclick=generateEmployeeAccounts;
 const printBtn=$("#printEmpCardsBtn");if(printBtn)printBtn.onclick=()=>printEmployeeCards();
 const saveContacts=$("#saveHrContacts");if(saveContacts)saveContacts.onclick=async()=>{const value=$("#hrContacts").value.trim();const old=(state.data.settings||[]).find(x=>x.key==="hr_contacts");try{await saveRow("settings",{id:old?.id||uid("set"),key:"hr_contacts",value,effective_from:today(),description:"أرقام شؤون العاملين للتواصل"},false);toast("تم حفظ أرقام شؤون العاملين");render()}catch(err){toast(err.message)}};
 const saveFp=$("#saveFpBtn");if(saveFp)saveFp.onclick=async()=>{const ip=$("#fpIp").value.trim();if(ip&&!/^(\\d{1,3}\\.){3}\\d{1,3}$/.test(ip)){toast("اكتب IP صحيحًا للجهاز مثل 192.168.1.201");return}try{for(const [k,val,desc] of [["fingerprint_ip",ip,"IP جهاز البصمة MB10"],["fingerprint_port",$("#fpPort").value||"4370","منفذ جهاز البصمة"],["work_start",$("#fpStart").value||"07:00","بداية الدوام"],["grace_minutes",$("#fpGrace").value||"10","سماحية التأخير بالدقائق"]]){const old=(state.data.settings||[]).find(x=>x.key===k);await saveRow("settings",{id:old?.id||uid("set"),key:k,value:String(val),effective_from:today(),description:desc},false)}toast("تم حفظ إعدادات البصمة");render()}catch(err){toast(err.message)}};
 const fpTok=$("#fpTokenBtn");if(fpTok)fpTok.onclick=async()=>{if(!await confirmModal("رمز وسيط البصمة","توليد رمز جديد؟ الرمز القديم سيتوقف، وسيظهر الرمز مرة واحدة لنسخه في إعدادات الوسيط على كمبيوتر المدرسة.","توليد الرمز"))return;try{let token;if(apiMode()){token=(await api("fingerprintToken",{})).token}else{token="fp_"+Array.from(crypto.getRandomValues(new Uint8Array(18))).map(b=>b.toString(16).padStart(2,"0")).join("");const old=(state.data.settings||[]).find(x=>x.key==="fingerprint_agent_token");await saveRow("settings",{id:old?.id||uid("set"),key:"fingerprint_agent_token",value:token,effective_from:today(),description:"رمز وسيط البصمة (تجريبي محلي)"},false)}await promptModal("رمز الوسيط — انسخه الآن","الصقه في config.json على كمبيوتر المدرسة. لن يظهر مرة أخرى.",token)}catch(err){toast(err.message)}};
 const fpTest=$("#fpTestBtn");if(fpTest)fpTest.onclick=()=>{const ip=$("#fpIp").value.trim(),last=(state.data.settings||[]).find(x=>x.key==="fingerprint_last_sync")?.value||"";toast(!ip?"أدخل IP جهاز البصمة أولًا ثم احفظ":last?"الإعدادات جاهزة وآخر مزامنة: "+last:"الإعدادات محفوظة ("+ip+") — الاختبار الحقيقي من كمبيوتر المدرسة: ping "+ip+" ثم تشغيل الوسيط، لأن الموقع لا يصل لشبكة المدرسة الداخلية")};
 $$("[data-emp-pin]").forEach(b=>b.onclick=()=>resetEmployeePin(b.dataset.empPin));
 $$("[data-emp-wa]").forEach(b=>b.onclick=()=>sendEmployeeWhatsApp(b.dataset.empWa));
 $$("[data-emp-card]").forEach(b=>b.onclick=()=>printEmployeeCards([b.dataset.empCard]));
 $$("[data-user-toggle]").forEach(b=>b.onclick=()=>toggleUser((state.data.users||[]).find(u=>u.id===b.dataset.userToggle)));
 $$("[data-user-delete]").forEach(b=>b.onclick=()=>deleteUser((state.data.users||[]).find(u=>u.id===b.dataset.userDelete)));
}
function scopeOptions(key,current){const vals=[...new Set((state.data.employees||[]).map(e=>e[key]).filter(Boolean))];return ["الكل",...vals.filter(v=>v!=="الكل")].map(v=>`<option ${String(current||"الكل")===v?"selected":""}>${esc(v)}</option>`).join("")}
function openUserForm(u){
 const isNew=!u,role=u?.role||"hr",perms=parsePerms(u?.permissions)||defaultPerms(role);
 $("#modalTitle").textContent=isNew?"إضافة مستخدم":"تعديل المستخدم والصلاحيات";
 $("#modalBody").innerHTML=`<form id="userForm"><div class="form-grid">
 <label>اسم المستخدم<input name="username" dir="ltr" required value="${esc(u?.username||"")}" placeholder="مثال: hr.madinah"></label>
 <label>الاسم المعروض<input name="display_name" required value="${esc(u?.display_name||"")}"></label>
 <label>الدور<select name="role" id="userRole">${Object.entries(ROLE_LABELS).map(([k,v])=>`<option value="${k}" ${role===k?"selected":""}>${v}</option>`).join("")}</select></label>
 <label>الموظف المرتبط (لحساب موظف)<select name="employee_id"><option value="">غير مرتبط</option>${(state.data.employees||[]).map(e=>`<option value="${esc(e.id)}" ${u?.employee_id===e.id?"selected":""}>${esc(e.name_ar)} - ${esc(e.employee_no)}</option>`).join("")}</select></label>
 <label>الحالة<select name="status"><option ${u?.status!=="موقوف"?"selected":""}>نشط</option><option ${u?.status==="موقوف"?"selected":""}>موقوف</option></select></label>
 <label>نطاق الفرع<select name="branch_scope">${scopeOptions("branch",u?.branch_scope)}</select></label>
 <label>نطاق القسم<select name="department_scope">${scopeOptions("department",u?.department_scope)}</select></label>
 ${isNew?`<label>كلمة المرور (6 حروف على الأقل)<input name="password" type="password" minlength="6" required autocomplete="new-password"></label><label>تأكيد كلمة المرور<input name="password2" type="password" minlength="6" required autocomplete="new-password"></label>`:`<p class="muted">لتغيير كلمة المرور استخدم زر «إعادة كلمة المرور» في القائمة.</p>`}
 </div>
 <h3 style="margin:1rem 0 .4rem">الصلاحيات التفصيلية لكل قسم</h3>
 <p class="muted">مدير النظام له كل الصلاحيات دائمًا. تغيير الدور يملأ الصلاحيات الافتراضية، وبعدها عدّل أي قسم: منع / عرض فقط / عرض وتعديل. قسم مديري النظام نفسه للمدير فقط مهما اخترت.</p>
 <div class="perm-grid">${PERM_MODULES.map(m=>`<label class="perm-item"><span>${MODULES[m].icon} ${esc(MODULES[m].title)}</span><select name="perm_${m}" ${m==="users"?"disabled":""}><option value="" ${!perms[m]?"selected":""}>منع</option><option value="view" ${perms[m]==="view"?"selected":""}>عرض فقط</option><option value="edit" ${perms[m]==="edit"?"selected":""}>عرض وتعديل</option></select></label>`).join("")}</div>
 <div class="form-actions"><button class="btn primary" type="submit">${isNew?"إنشاء المستخدم":"حفظ التعديلات"}</button><button class="btn" type="button" id="cancelForm">إلغاء</button></div></form>`;
 $("#modal").classList.remove("hidden");$("#cancelForm").onclick=closeModal;
 $("#userRole").onchange=e=>{const d=defaultPerms(e.target.value);PERM_MODULES.forEach(m=>{const sel=document.querySelector(`[name="perm_${m}"]`);if(sel&&!sel.disabled)sel.value=e.target.value==="admin"?"edit":(d[m]||"")})};
 $("#userForm").onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.target);
  if(isNew&&fd.get("password")!==fd.get("password2")){toast("كلمتا المرور غير متطابقتين");return}
  const permissions={};PERM_MODULES.forEach(m=>{const v=m==="users"?"":fd.get("perm_"+m);if(v)permissions[m]=v});
  const obj={id:u?.id||"",username:String(fd.get("username")).trim(),display_name:String(fd.get("display_name")).trim(),role:fd.get("role"),employee_id:fd.get("employee_id")||"",status:fd.get("status"),branch_scope:fd.get("branch_scope"),department_scope:fd.get("department_scope"),permissions:JSON.stringify(permissions)};
  if(isNew)obj.password=fd.get("password");
  try{await saveUser(obj);closeModal();toast(isNew?"تم إنشاء المستخدم":"تم حفظ المستخدم والصلاحيات");render()}catch(err){toast(err.message)}};
}
async function saveUser(obj){
 if(apiMode()){const saved=await api("saveUser",{row:obj});const arr=state.data.users=state.data.users||[],i=arr.findIndex(x=>x.id===saved.id);if(i>=0)arr[i]=saved;else arr.unshift(saved);if(saved.id===state.user.id)state.user={...state.user,...saved};return saved}
 const arr=state.data.users=state.data.users||[];
 if(arr.some(x=>x.username===obj.username&&x.id!==obj.id))throw new Error("اسم المستخدم موجود من قبل");
 if(obj.id===state.user.id&&(obj.role!=="admin"||obj.status!=="نشط"))throw new Error("لا يمكنك إيقاف نفسك أو إلغاء دورك كمدير نظام");
 const old=arr.find(x=>x.id===obj.id);
 if(old?.role==="admin"&&old.status==="نشط"&&(obj.role!=="admin"||obj.status!=="نشط")&&arr.filter(x=>x.role==="admin"&&x.status==="نشط").length<=1)throw new Error("لا يمكن إيقاف أو تغيير دور آخر مدير نظام نشط");
 const saved={...(old||{}),...obj,id:obj.id||uid("usr"),last_login_at:old?.last_login_at||""};
 if(obj.password){if(String(obj.password).length<6)throw new Error("كلمة المرور 6 حروف على الأقل");saved.demo_password=obj.password}
 delete saved.password;
 const i=arr.findIndex(x=>x.id===saved.id);if(i>=0)arr[i]=saved;else arr.unshift(saved);
 audit(old?"تعديل مستخدم وصلاحيات":"إنشاء مستخدم","مديرو النظام والصلاحيات",saved.id,saved.username+" • "+(ROLE_LABELS[saved.role]||saved.role));saveDemo();
 if(saved.id===state.user.id)state.user=saved;
 return saved;
}
async function resetUserPassword(u){
 if(!u)return;const p1=await promptModal("إعادة كلمة المرور","كلمة المرور الجديدة للمستخدم "+u.username+" (6 حروف على الأقل)","","password");if(p1===null)return;
 if(String(p1).length<6){toast("كلمة المرور 6 حروف على الأقل");return}
 const p2=await promptModal("تأكيد كلمة المرور","أعد كتابة كلمة المرور الجديدة للتأكيد","","password");if(p1!==p2){toast("كلمتا المرور غير متطابقتين");return}
 try{
  if(apiMode())await api("resetUserPassword",{id:u.id,password:p1});
  else{u.demo_password=p1;audit("إعادة تعيين كلمة مرور","مديرو النظام والصلاحيات",u.id,u.username);saveDemo()}
  toast("تمت إعادة تعيين كلمة مرور "+u.username+" وإنهاء جلساته");
 }catch(err){toast(err.message)}
}
async function toggleUser(u){
 if(!u)return;const next=u.status==="نشط"?"موقوف":"نشط";
 if(!await confirmModal("حالة المستخدم",(next==="موقوف"?"إيقاف":"تفعيل")+" المستخدم "+u.username+"؟"+(next==="موقوف"?" ستنتهي جلساته فورًا.":""),next==="موقوف"?"إيقاف":"تفعيل"))return;
 try{await saveUser({...u,status:next});toast(next==="موقوف"?"تم إيقاف المستخدم":"تم تفعيل المستخدم");render()}catch(err){toast(err.message)}
}
async function deleteUser(u){
 if(!u)return;if(u.id===state.user.id){toast("لا يمكنك حذف نفسك");return}
 if(!await confirmModal("حذف مستخدم","حذف المستخدم "+u.username+" نهائيًا من الدخول؟ سيبقى أثره في سجل التدقيق.","حذف"))return;
 try{
  if(apiMode())await api("deleteUser",{id:u.id});
  else{
   if(u.role==="admin"&&u.status==="نشط"&&(state.data.users||[]).filter(x=>x.role==="admin"&&x.status==="نشط").length<=1)throw new Error("لا يمكن حذف آخر مدير نظام نشط");
   audit("حذف مستخدم","مديرو النظام والصلاحيات",u.id,u.username);saveDemo();
  }
  state.data.users=(state.data.users||[]).filter(x=>x.id!==u.id);toast("تم حذف المستخدم");render();
 }catch(err){toast(err.message)}
}

