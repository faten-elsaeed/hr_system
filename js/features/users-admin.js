// مديرو النظام والصلاحيات: عرض المستخدمين وإدارتهم وإعدادات الشركة والبصمة.
import { MODULES, ROLE_LABELS, PERM_MODULES } from "../domain/modules-registry.js?v=51";
import { getSettingRaw } from "../domain/settings.js?v=51";
import { state } from "../core/state.js?v=51";
import { parsePerms, defaultPerms, assertAdmin, ROLES, SPECIAL_PERMS } from "../core/permissions.js?v=51";
import { api } from "../core/api-client.js?v=51";
import { apiMode } from "../core/config.js?v=51";
import { dataStore } from "../core/data-store.js?v=51";
import { saveRow, audit, saveDemo } from "../core/repository.js?v=51";
import { normalizeSaudiMobile, sameId } from "../core/validation.js?v=51";
import { $, $$, esc, uid, today } from "../ui/dom.js?v=51";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=51";
import { closeModal, confirmModal, promptModal } from "../ui/modal.js?v=51";
import { valueHtml } from "../ui/list-engine.js?v=51";
import { exportCSV, downloadAdminBackup, backupStatusText, fetchBackupStatus, runDriveBackup, installDailyBackup } from "./export-backup.js?v=51";
import { openDuplicateEmployees } from "./employees.js?v=51";
import { errorLogCardHtml, fetchErrorLog, bindErrorLog } from "./error-log.js?v=51";
import { permSummary, generateEmployeeAccounts, resetEmployeePin, sendEmployeeWhatsApp, printEmployeeCards } from "./employee-accounts.js?v=51";
import { render } from "../app/router.js?v=51";
import { icon } from "../ui/icons.js?v=51";
import { loaderHtml, withPageLoader } from "../ui/loader.js?v=51";
import { pagerHtml, bindPagers, resetPage, pageSize, currentPage } from "../ui/pagination.js?v=51";

// قوالب حرفية مستخرجة من renderUsers دون تغيير HTML الناتج.
function dupCardHtml(){return `<div class="card" style="margin-bottom:1rem"><h3>${icon("employees",20)} الموظفون المكررون</h3><p class="muted">لمدير النظام فقط: كشف النسخ المكررة بالرقم الوظيفي أو الهوية أو الجوال ودمجها مع الإبقاء على السجل الأكمل ونقل السجلات المرتبطة وحذف النسخ حذفًا ناعمًا مسجلًا في التدقيق.</p><div class="toolbar"><button class="btn primary" id="dupEmployeesBtn">${icon("search",16)} فحص الموظفين المكررين</button></div></div>`}
function backupCardHtml(){return `<div class="card" style="margin-bottom:1rem"><h3>${icon("database",20)} النسخة الاحتياطية لقاعدة البيانات</h3><p class="muted">لمدير النظام فقط: نسخة كاملة من كل أوراق قاعدة البيانات شاملة السجلات المحذوفة ناعمًا، دون كلمات مرور أو جلسات أو أسرار. النسخ المجدول يحفظ JSON بتاريخه في مجلد «HR - نسخ احتياطية» على Drive مع احتفاظ تلقائي. الملف حساس (عاملون ورواتب) فلا ترسله لأحد. تُسجَّل كل عملية في سجل التدقيق.</p><div id="backupStatus">${loaderHtml("")}</div><div class="toolbar"><button class="btn primary" id="dbBackupNowBtn">${icon("database",16)} نسخة احتياطية الآن على Drive</button><button class="btn" id="dbBackupTriggerBtn">${icon("check",16)} تفعيل النسخ اليومي التلقائي</button><button class="btn" id="dbBackupJsonBtn">${icon("download",16)} تنزيل JSON</button><button class="btn" id="dbBackupExcelBtn">${icon("download",16)} تنزيل Excel</button></div></div>`}
function paintBackupStatus(status){const el=$("#backupStatus");if(el)el.textContent=backupStatusText(status)}
function empAccountsCardHtml(){return `<div class="card" style="margin-bottom:1rem"><h3>${icon("account",20)} حسابات الموظفين (اطلاع فقط)</h3><p class="muted">حساب لكل موظف نشط: اسم المستخدم هو الرقم الوظيفي، والدخول أيضًا برقم الهوية أو الجوال مع الرقم السري المولّد (6 أرقام، يظهر مرة واحدة). الموظف يرى بياناته فقط دون تعديل، ومشكلته يتواصل بها مع شؤون العاملين.</p><div class="toolbar"><button class="btn primary" id="genEmpAccountsBtn">${icon("pin",16)} توليد حسابات الموظفين الناقصة</button><button class="btn" id="printEmpCardsBtn">${icon("iqama",16)} طباعة بطاقات الحسابات</button></div><label style="display:block;margin-top:.7rem">أرقام شؤون العاملين للتواصل (سطر لكل رقم، تظهر للموظف في «حسابي»)<textarea id="hrContacts" rows="2" style="width:100%" placeholder="شؤون العاملين: 05xxxxxxxx">${esc(getSettingRaw("hr_contacts"))}</textarea></label><button class="btn" id="saveHrContacts">حفظ أرقام التواصل</button></div>`}
function fingerprintCardHtml(){return `<div class="card" style="margin-bottom:1rem"><h3>${icon("fingerprint",20)} ربط جهاز البصمة ZKTeco MB10</h3><p class="muted">الجهاز على شبكة المدرسة الداخلية، والموقع لا يصله مباشرة: وسيط صغير على كمبيوتر داخل المدرسة (مكتبك أو مسؤول شؤون العاملين) يقرأ البصمات كل 5 دقائق ويرفعها هنا. املأ الإعدادات الآن، وبكرة لما يتوفر IP الجهاز نكمل الربط. رقم كل موظف على الجهاز يُكتب في ملفه «رقم الموظف على جهاز البصمة».</p><div class="form-grid"><label>IP جهاز البصمة<input id="fpIp" dir="ltr" placeholder="192.168.1.201" value="${esc(getSettingRaw("fingerprint_ip"))}"></label><label>المنفذ<input id="fpPort" dir="ltr" type="number" value="${esc(getSettingRaw("fingerprint_port","4370"))}"></label><label>بداية الدوام<input id="fpStart" type="time" value="${esc(getSettingRaw("work_start","07:00"))}"></label><label>سماحية التأخير (دقيقة)<input id="fpGrace" type="number" min="0" value="${esc(getSettingRaw("grace_minutes","10"))}"></label></div><div class="toolbar" style="margin-top:.6rem"><button class="btn primary" id="saveFpBtn">حفظ إعدادات البصمة</button><button class="btn" id="fpTokenBtn">${icon("key",16)} توليد رمز الوسيط</button><button class="btn" id="fpTestBtn">اختبار جاهزية الربط</button></div><p class="muted" id="fpStatus">حالة المزامنة: ${esc(getSettingRaw("fingerprint_last_sync","لم تتم مزامنة بعد — بانتظار تشغيل الوسيط على كمبيوتر المدرسة"))}</p></div>`}
function companySettingsCardHtml(){return `<div class="card" style="margin-bottom:1rem"><h3>${icon("building",20)} إعدادات الشركة</h3><div class="form-grid"><label>رقم واتساب الإرسال (للإرسال مستقبلًا)<input id="waSenderNumber" dir="ltr" inputmode="tel" placeholder="05xxxxxxxx" value="${esc(getSettingRaw("whatsapp_sender_number"))}"></label><div><button class="btn primary" id="saveWaSender" style="margin-top:1.35rem">حفظ الرقم</button></div></div><p class="muted">يُحفظ الرقم فقط الآن بصيغة سعودية صحيحة، ولا يوجد أي إرسال واتساب حاليًا. يُستخدم مستقبلًا عند تفعيل WhatsApp Business API.</p></div>`}
function usersToolbarHtml(){return `<div class="toolbar"><input class="search" id="searchInput" placeholder="بحث باسم المستخدم أو الاسم أو الدور…" value="${esc(state.search)}"><div class="spacer"></div><button class="btn" id="exportBtn">تصدير</button><button class="btn primary" id="addUserBtn">${icon("add",16)} إضافة مستخدم</button></div>
 `}
function usersKpiHtml(kpi={}){return `<div class="grid kpi">${[["permissions","كل المستخدمين",kpi.total??"—"],["crown","مديرو نظام نشطون",kpi.adminActive??"—"],["check","نشطون",kpi.active??"—"],["ban","موقوفون",kpi.suspended??"—"]].map(x=>`<div class="card kpi-card"><div class="icon">${icon(x[0],26)}</div><b>${x[2]}</b><span>${x[1]}</span></div>`).join("")}</div>
 `}
function usersTableHtml(res){const rows=res.rows;return `<div class="card" style="margin-top:1rem"><div class="toolbar"><b>${res.total} مستخدم</b><span class="muted">الأدوار: مدير نظام، شؤون عاملين، رواتب، مدير قسم، مشاهد — والصلاحيات التفصيلية لكل قسم عرض/تعديل/منع، مع نطاق فرع وقسم.</span></div>
 ${rows.length?`<div class="table-wrap"><table><thead><tr><th>المستخدم</th><th>الاسم</th><th>الدور</th><th>النطاق</th><th>الصلاحيات</th><th>آخر دخول</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
 ${rows.map(u=>`<tr><td><b dir="ltr">${esc(u.username)}</b>${sameId(u.id,state.user.id)?' <span class="badge gold">أنت</span>':""}</td><td>${esc(u.display_name||"—")}</td><td><span class="badge ${u.role==="admin"?"gold":"blue"}">${esc(ROLE_LABELS[u.role]||u.role)}</span></td><td>${esc(u.branch_scope||"الكل")} / ${esc(u.department_scope||"الكل")}</td><td>${esc(permSummary(u))}</td><td>${esc(u.last_login_at||"لم يدخل بعد")}</td><td>${valueHtml("users",{key:"status"},u)}</td>
 <td><div class="actions"><button class="btn small" data-user-edit="${esc(u.id)}">تعديل والصلاحيات</button><button class="btn small" data-user-reset="${esc(u.id)}">إعادة كلمة المرور</button><button class="btn small" data-user-toggle="${esc(u.id)}">${u.status==="نشط"?"إيقاف":"تفعيل"}</button>${u.role==="employee"?`<button class="btn small" data-emp-pin="${esc(u.id)}">${icon("pin",14)} رقم سري جديد</button><button class="btn small" data-emp-wa="${esc(u.id)}">${icon("whatsapp",14)} واتساب البيانات</button><button class="btn small" data-emp-card="${esc(u.id)}">${icon("iqama",14)} بطاقة</button>`:""}<button class="btn small danger" data-user-delete="${esc(u.id)}">حذف</button></div></td></tr>`).join("")}
 </tbody></table></div>`:`<div class="empty">لا يوجد مستخدمون مطابقون.</div>`}
 ${pagerHtml("users-list",res.total)}
 <p class="muted">كلمات المرور 6 حروف على الأقل وتُحفظ مجزأة في الخادم فقط. إيقاف أو حذف أو تغيير دور/صلاحيات أي مستخدم ينهي جلساته. لا يمكن إيقاف أو حذف نفسك أو آخر مدير نظام نشط.</p></div>
 `}
function auditCardHtml(res){if(!res)return `<div class="card" style="margin-top:1rem"><h3>${icon("audit",20)} آخر نشاط في سجل التدقيق</h3><div class="empty"><p>تعذر تحميل سجل التدقيق الآن.</p><button class="btn primary" id="auditRetry">إعادة المحاولة</button></div></div>`;const audits=res.rows;return `<div class="card" style="margin-top:1rem"><h3>${icon("audit",20)} آخر نشاط في سجل التدقيق</h3>${audits.length?`<div class="table-wrap"><table><thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>القسم</th><th>التفاصيل</th></tr></thead><tbody>${audits.map(a=>`<tr><td>${esc(a.created_at||"")}</td><td>${esc(a.username||"")}</td><td>${esc(a.action||"")}</td><td>${esc(a.entity||"")}</td><td>${esc(String(a.details||"").slice(0,140))}</td></tr>`).join("")}</tbody></table></div>${pagerHtml("audit-card",res.total)}`:`<div class="empty">لا نشاط مسجل بعد.</div>`}</div>`}


// مصفوفة الصلاحيات: لكل قسم منع/عرض/إضافة/تعديل/حذف/كامل + صلاحيات خاصة.
const PERM_OPTIONS=[["","منع"],["view","عرض فقط"],["create","عرض + إضافة"],["update","عرض + تعديل"],["delete","عرض + حذف"],["edit","كامل (عرض/إضافة/تعديل/حذف)"]];
function permValue(v){if(!v)return "";if(typeof v==="object"){const a=["create","update","delete"].filter(x=>v[x]);return a.length===3?"edit":a.length===1?a[0]:"view"}return v}
export function permMatrixHtml(perms,prefix){
 return `<div class="perm-grid">${PERM_MODULES.map(m=>`<label class="perm-item"><span>${icon(MODULES[m].icon,16)} ${esc(MODULES[m].title)}</span><select name="${prefix}${m}" ${m==="users"?"disabled":""}>${PERM_OPTIONS.map(([v,l])=>`<option value="${v}" ${permValue(perms[m])===v?"selected":""}>${l}</option>`).join("")}</select></label>`).join("")}</div>
 <h4 style="margin:.8rem 0 .3rem">صلاحيات خاصة</h4><div class="perm-grid">${Object.entries(SPECIAL_PERMS).map(([k,l])=>`<label class="perm-item"><span>${esc(l)}</span><input type="checkbox" name="${prefix}special_${k}" ${perms[k]===true||perms[k]==="edit"?"checked":""} style="width:auto"></label>`).join("")}</div>`;
}
export function readPermMatrix(fd,prefix){
 const permissions={};
 PERM_MODULES.forEach(m=>{const v=m==="users"?"":fd.get(prefix+m);if(v)permissions[m]=v});
 Object.keys(SPECIAL_PERMS).forEach(k=>{if(fd.get(prefix+"special_"+k))permissions[k]=true});
 return permissions;
}
export function applyPermMatrix(root,prefix,perms){
 PERM_MODULES.forEach(m=>{const sel=root.querySelector(`[name="${prefix}${m}"]`);if(sel&&!sel.disabled)sel.value=permValue(perms[m])});
 Object.keys(SPECIAL_PERMS).forEach(k=>{const cb=root.querySelector(`[name="${prefix}special_${k}"]`);if(cb)cb.checked=perms[k]===true||perms[k]==="edit"});
}
// نسخ سريع من دور آخر كنقطة بداية ثم التعديل قبل الحفظ.
export function copyFromRoleHtml(id){
 return `<div class="toolbar" style="margin:.5rem 0"><label>نسخ سريع من دور آخر <select id="${id}"><option value="">اختر دورًا للنسخ منه</option>${Object.entries(ROLES).map(([k,v])=>`<option value="${k}">${v.label}</option>`).join("")}</select></label></div>`;
}
function bindCopyFrom(selectId,root,prefix){
 const sel=document.getElementById(selectId);if(!sel)return;
 sel.onchange=()=>{if(!sel.value)return;applyPermMatrix(root,prefix,defaultPerms(sel.value));toast("تم نسخ صلاحيات "+ROLES[sel.value].label+" — عدّل عليها ثم احفظ")};
}
let rolePermsData=null;
async function loadRolePerms(){
 if(!apiMode()){rolePermsData={roles:Object.fromEntries(Object.entries(ROLES).map(([k,v])=>[k,{...v,saved:false,permissions:defaultPerms(k)}]))};return rolePermsData}
 rolePermsData=await api("getRolePermissions",{});
 state.rolePerms={};Object.entries(rolePermsData.roles).forEach(([k,v])=>{if(v.saved)state.rolePerms[k]=v.permissions});
 return rolePermsData;
}
function rolePermsCardHtml(){
 return `<div class="card" style="margin-bottom:1rem"><h3>${icon("permissions",20)} صلاحيات الأدوار</h3><p class="muted">عدّل صلاحيات أي دور وتُحفظ في قاعدة البيانات وتسري فورًا على كل من يحمل الدور، إلا من له صلاحيات مخصصة تتجاوز دوره. صلاحيات مدير النظام كاملة دائمًا ولا تُعدّل.</p><div class="toolbar"><label>الدور <select id="rolePermSelect">${Object.entries(ROLES).map(([k,v])=>`<option value="${k}">${v.label} — ${v.description}</option>`).join("")}</select></label></div><div id="rolePermMatrix">${loaderHtml("")}</div></div>`;
}
async function paintRoleMatrix(){
 const host=$("#rolePermMatrix");if(!host)return;
 try{
  const data=rolePermsData||await loadRolePerms();
  const role=$("#rolePermSelect").value;
  const perms=data.roles[role]?.permissions||defaultPerms(role);
  if(role==="admin"){host.innerHTML=`<p class="muted">مدير النظام له كل الصلاحيات دائمًا، وهذا الدور مقفل للعرض فقط ولا يُعدّل. يمكنك إعطاء الدور لأي حساب من تعديل الشخص بالأسفل.</p><fieldset disabled>${permMatrixHtml({...Object.fromEntries(PERM_MODULES.map(m=>[m,"edit"])),...Object.fromEntries(Object.keys(SPECIAL_PERMS).map(k=>[k,true]))},"roleperm_")}</fieldset>`;return}
  host.innerHTML=`<form id="rolePermForm">${copyFromRoleHtml("roleCopyFrom")}${permMatrixHtml(perms,"roleperm_")}<div class="form-actions"><button class="btn primary" type="submit">حفظ صلاحيات الدور</button></div></form>`;
  bindCopyFrom("roleCopyFrom",host,"roleperm_");
  $("#rolePermForm").onsubmit=async e=>{e.preventDefault();await withBusy(e.target.querySelector('button[type="submit"]'),guardHandler(async()=>{
    const permissions=readPermMatrix(new FormData(e.target),"roleperm_");
    if(apiMode())await api("saveRolePermissions",{role,permissions});
    state.rolePerms=state.rolePerms||{};state.rolePerms[role]=permissions;
    if(rolePermsData?.roles?.[role]){rolePermsData.roles[role].permissions=permissions;rolePermsData.roles[role].saved=true}
    toast("تم حفظ صلاحيات دور "+ROLES[role].label+" وتسري فورًا");render();
  }))};
 }catch(err){host.innerHTML=`<div class="empty">تعذر تحميل صلاحيات الأدوار: ${esc(err.message||"")}</div>`}
}

let usersSearchTimer=null;
export async function renderUsers(){
 if(state.user.role!=="admin"){$("#content").innerHTML=`<div class="card empty">قسم مديري النظام والصلاحيات للمدير فقط.</div>`;return}
 // قائمة المستخدمين هي الأساس: فشلها يظهر خطأ وإعادة محاولة من الموجّه.
 // التدقيق وعدّادات KPI ثانوية: فشل أيٍّ منها لا يحجب القسم كله صامتًا
 // (كان Promise.all واحدًا يعلّق الشاشة كلها على أبطأ طلب). وقائمة
 // الموظفين الخفيفة (1000+ صف) لم تعد تُجلب عند فتح القسم؛ تُجلب عند
 // فتح نموذج مستخدم فقط حيث تُستخدم فعلًا.
 const [usersSettled,auditSettled,activeSettled,adminSettled,errorLogSettled]=await Promise.allSettled([
   dataStore.fetchPage("users",{slot:"users-list",page:currentPage("users-list",Number.MAX_SAFE_INTEGER),page_size:pageSize(),search:state.search.trim()}),
   dataStore.fetchPage("audit",{slot:"audit-card",page:currentPage("audit-card",Number.MAX_SAFE_INTEGER),page_size:pageSize()}),
   dataStore.fetchPage("users",{page:1,page_size:1,filters:{status:"نشط"}}),
   dataStore.fetchPage("users",{page:1,page_size:1,filters:{role:"admin",status:"نشط"}}),
   fetchErrorLog()
 ]);
 if(usersSettled.status==="rejected")throw usersSettled.reason;
 const usersRes=usersSettled.value;
 if(usersRes.stale)return;
 const auditRes=auditSettled.status==="fulfilled"&&!auditSettled.value.stale?auditSettled.value:null;
 const activeRes=activeSettled.status==="fulfilled"?activeSettled.value:null;
 const adminRes=adminSettled.status==="fulfilled"?adminSettled.value:null;
 const totalAll=dataStore.countFor("users")??usersRes.total;
 const kpi={total:totalAll,adminActive:adminRes?adminRes.total:undefined,active:activeRes?activeRes.total:undefined,suspended:activeRes?Math.max(0,totalAll-activeRes.total):undefined};
 const errorLogRes=errorLogSettled.status==="fulfilled"?errorLogSettled.value:null;
 $("#content").innerHTML=rolePermsCardHtml()+dupCardHtml()+backupCardHtml()+errorLogCardHtml(errorLogRes)+empAccountsCardHtml()+fingerprintCardHtml()+companySettingsCardHtml()+usersToolbarHtml()+usersKpiHtml(kpi)+usersTableHtml(usersRes)+auditCardHtml(auditRes);
 const s=$("#searchInput");s.oninput=e=>{state.search=e.target.value;resetPage("users-list");const pos=e.target.selectionStart;clearTimeout(usersSearchTimer);usersSearchTimer=setTimeout(async()=>{await withPageLoader(()=>renderUsers());const n=$("#searchInput");if(n){n.focus();n.setSelectionRange(pos,pos)}},300)};
 $("#exportBtn").onclick=guardHandler(async()=>{const all=await dataStore.fetchAllFiltered("users",{search:state.search.trim()});exportCSV("users",all.map(u=>({...u,role:ROLE_LABELS[u.role]||u.role,permissions:permSummary(u)})))});
 fetchBackupStatus().then(paintBackupStatus);
 const bkNow=$("#dbBackupNowBtn");if(bkNow)bkNow.onclick=guardHandler(()=>withBusy(bkNow,async()=>{const st=await runDriveBackup();if(st)paintBackupStatus(st)}));
 const bkTrig=$("#dbBackupTriggerBtn");if(bkTrig)bkTrig.onclick=guardHandler(()=>withBusy(bkTrig,async()=>{const st=await installDailyBackup();if(st)paintBackupStatus(st)}));
 const dupB=$("#dupEmployeesBtn");if(dupB)dupB.onclick=guardHandler(()=>withBusy(dupB,openDuplicateEmployees));const dbJ=$("#dbBackupJsonBtn");if(dbJ)dbJ.onclick=guardHandler(()=>withBusy(dbJ,()=>downloadAdminBackup("json")));const dbX=$("#dbBackupExcelBtn");if(dbX)dbX.onclick=guardHandler(()=>withBusy(dbX,()=>downloadAdminBackup("excel")));
 $("#addUserBtn").onclick=()=>openUserForm(null);
 const rps=$("#rolePermSelect");if(rps){rps.onchange=paintRoleMatrix;paintRoleMatrix()}
 $("#saveWaSender").onclick=guardHandler(()=>withBusy($("#saveWaSender"),async()=>{const mobile=normalizeSaudiMobile($("#waSenderNumber").value);if(!mobile){toast("اكتب رقم جوال سعودي صحيح بصيغة 05xxxxxxxx");return}const value=mobile.intl;const old=(state.data.settings||[]).find(x=>x.key==="whatsapp_sender_number");await saveRow("settings",{id:old?.id||uid("set"),key:"whatsapp_sender_number",value,effective_from:today(),description:"رقم واتساب إرسال الشركة - للإرسال مستقبلًا عند تفعيل WhatsApp Business API"},false);toast("تم حفظ رقم واتساب الإرسال "+value);render()}));
 bindPagers(renderUsers);
 bindErrorLog(renderUsers);
 const auditRetry=$("#auditRetry");if(auditRetry)auditRetry.onclick=()=>renderUsers();
 $$("[data-user-edit]").forEach(b=>b.onclick=()=>openUserForm((state.data.users||[]).find(u=>sameId(u.id,b.dataset.userEdit))));
 $$("[data-user-reset]").forEach(b=>b.onclick=guardHandler(()=>resetUserPassword((state.data.users||[]).find(u=>sameId(u.id,b.dataset.userReset)))));
 const genBtn=$("#genEmpAccountsBtn");if(genBtn)genBtn.onclick=guardHandler(()=>generateEmployeeAccounts());
 const printBtn=$("#printEmpCardsBtn");if(printBtn)printBtn.onclick=guardHandler(()=>printEmployeeCards());
 const saveContacts=$("#saveHrContacts");if(saveContacts)saveContacts.onclick=guardHandler(()=>withBusy(saveContacts,async()=>{const value=$("#hrContacts").value.trim();const old=(state.data.settings||[]).find(x=>x.key==="hr_contacts");await saveRow("settings",{id:old?.id||uid("set"),key:"hr_contacts",value,effective_from:today(),description:"أرقام شؤون العاملين للتواصل"},false);toast("تم حفظ أرقام شؤون العاملين");render()}));
 const saveFp=$("#saveFpBtn");if(saveFp)saveFp.onclick=guardHandler(()=>withBusy(saveFp,async()=>{const ip=$("#fpIp").value.trim();if(ip&&!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)){toast("اكتب IP صحيحًا للجهاز مثل 192.168.1.201");return}for(const [k,val,desc] of [["fingerprint_ip",ip,"IP جهاز البصمة MB10"],["fingerprint_port",$("#fpPort").value||"4370","منفذ جهاز البصمة"],["work_start",$("#fpStart").value||"07:00","بداية الدوام"],["grace_minutes",$("#fpGrace").value||"10","سماحية التأخير بالدقائق"]]){const old=(state.data.settings||[]).find(x=>x.key===k);await saveRow("settings",{id:old?.id||uid("set"),key:k,value:String(val),effective_from:today(),description:desc},false)}toast("تم حفظ إعدادات البصمة");render()}));
 const fpTok=$("#fpTokenBtn");if(fpTok)fpTok.onclick=guardHandler(async()=>{if(!await confirmModal("رمز وسيط البصمة","توليد رمز جديد؟ الرمز القديم سيتوقف، وسيظهر الرمز مرة واحدة لنسخه في إعدادات الوسيط على كمبيوتر المدرسة.","توليد الرمز"))return;await withBusy(fpTok,async()=>{let token;if(apiMode()){token=(await api("fingerprintToken",{})).token}else{token="fp_"+Array.from(crypto.getRandomValues(new Uint8Array(18))).map(b=>b.toString(16).padStart(2,"0")).join("");const old=(state.data.settings||[]).find(x=>x.key==="fingerprint_agent_token");await saveRow("settings",{id:old?.id||uid("set"),key:"fingerprint_agent_token",value:token,effective_from:today(),description:"رمز وسيط البصمة (تجريبي محلي)"},false)}await promptModal("رمز الوسيط — انسخه الآن","الصقه في config.json على كمبيوتر المدرسة. لن يظهر مرة أخرى.",token)})});
 const fpTest=$("#fpTestBtn");if(fpTest)fpTest.onclick=()=>{const ip=$("#fpIp").value.trim(),last=getSettingRaw("fingerprint_last_sync");toast(!ip?"أدخل IP جهاز البصمة أولًا ثم احفظ":last?"الإعدادات جاهزة وآخر مزامنة: "+last:"الإعدادات محفوظة ("+ip+") — الاختبار الحقيقي من كمبيوتر المدرسة: ping "+ip+" ثم تشغيل الوسيط، لأن الموقع لا يصل لشبكة المدرسة الداخلية")};
 $$("[data-emp-pin]").forEach(b=>b.onclick=guardHandler(()=>resetEmployeePin(b.dataset.empPin)));
 $$("[data-emp-wa]").forEach(b=>b.onclick=guardHandler(()=>sendEmployeeWhatsApp(b.dataset.empWa)));
 $$("[data-emp-card]").forEach(b=>b.onclick=guardHandler(()=>printEmployeeCards([b.dataset.empCard])));
 $$("[data-user-toggle]").forEach(b=>b.onclick=guardHandler(()=>toggleUser((state.data.users||[]).find(u=>sameId(u.id,b.dataset.userToggle)))));
 $$("[data-user-delete]").forEach(b=>b.onclick=guardHandler(()=>deleteUser((state.data.users||[]).find(u=>sameId(u.id,b.dataset.userDelete)))));
}
function scopeOptions(key,current){const vals=[...new Set((state.data.employees||[]).map(e=>e[key]).filter(Boolean))];const cur=String(current||"الكل");const all=["الكل",...vals.filter(v=>v!=="الكل")];if(!all.includes(cur))all.push(cur);return all.map(v=>`<option ${cur===v?"selected":""}>${esc(v)}</option>`).join("")}
let employeesLookupLoaded=false;
async function ensureEmployeesLookup(){
 if(employeesLookupLoaded)return;
 const emps=await dataStore.fetchLookup("employees",["name_ar","employee_no","branch","department","mobile"]);
 state.data.employees=emps;
 employeesLookupLoaded=true;
}
export async function openUserForm(u){
 assertAdmin("إدارة المستخدمين لمدير النظام فقط");
 // قائمة الموظفين لنموذج الربط/النطاق فقط: تُجلب عند فتح النموذج لا
 // عند فتح القسم، وفشلها لا يمنع فتح النموذج (خيارات أضيق فقط).
 try{await ensureEmployeesLookup()}catch(err){console.warn("employees lookup",err)}
 const isNew=!u,role=u?.role||"hr",perms=parsePerms(u?.permissions)||defaultPerms(role);
 $("#modalTitle").textContent=isNew?"إضافة مستخدم":"تعديل المستخدم والصلاحيات";
 $("#modalBody").innerHTML=`<form id="userForm"><div class="form-grid">
 <label>اسم المستخدم<input name="username" dir="ltr" required value="${esc(u?.username||"")}" placeholder="مثال: hr.madinah"></label>
 <label>الاسم المعروض<input name="display_name" required value="${esc(u?.display_name||"")}"></label>
 <label>الدور<select name="role" id="userRole">${Object.entries(ROLE_LABELS).map(([k,v])=>`<option value="${k}" ${role===k?"selected":""}>${v}</option>`).join("")}</select></label>
 <label>الموظف المرتبط (لحساب موظف)<select name="employee_id"><option value="">غير مرتبط</option>${u?.employee_id&&!(state.data.employees||[]).some(e=>sameId(e.id,u.employee_id))?`<option value="${esc(u.employee_id)}" selected>${esc(u.employee_id)}</option>`:""}${(state.data.employees||[]).map(e=>`<option value="${esc(e.id)}" ${sameId(u?.employee_id,e.id)?"selected":""}>${esc(e.name_ar)} - ${esc(e.employee_no)}</option>`).join("")}</select></label>
 <label>الحالة<select name="status"><option ${u?.status!=="موقوف"?"selected":""}>نشط</option><option ${u?.status==="موقوف"?"selected":""}>موقوف</option></select></label>
 <label>نطاق الفرع<select name="branch_scope">${scopeOptions("branch",u?.branch_scope)}</select></label>
 <label>نطاق القسم<select name="department_scope">${scopeOptions("department",u?.department_scope)}</select></label>
 ${isNew?`<label>كلمة المرور (6 حروف على الأقل)<input name="password" type="password" minlength="6" required autocomplete="new-password"></label><label>تأكيد كلمة المرور<input name="password2" type="password" minlength="6" required autocomplete="new-password"></label>`:`<p class="muted">لتغيير كلمة المرور استخدم زر «إعادة كلمة المرور» في القائمة.</p>`}
 </div>
 <h3 style="margin:1rem 0 .4rem">الصلاحيات التفصيلية لكل قسم</h3>
 <p class="muted">مدير النظام له كل الصلاحيات دائمًا. الصلاحيات هنا مخصصة لهذا الشخص وتتجاوز دوره. أو انسخ سريعًا من دور آخر كنقطة بداية ثم عدّل قبل الحفظ. قسم مديري النظام نفسه للمدير فقط مهما اخترت.</p>
 ${copyFromRoleHtml("userCopyFrom")}${permMatrixHtml(perms,"perm_")}
 <div class="form-actions"><button class="btn primary" type="submit">${isNew?"إنشاء المستخدم":"حفظ التعديلات"}</button><button class="btn" type="button" id="cancelForm">إلغاء</button></div></form>`;
 $("#modal").classList.remove("hidden");$("#cancelForm").onclick=closeModal;
 $("#userRole").onchange=e=>applyPermMatrix(document,"perm_",e.target.value==="admin"?Object.fromEntries(PERM_MODULES.map(m=>[m,"edit"])):defaultPerms(e.target.value));
 bindCopyFrom("userCopyFrom",document,"perm_");
 $("#userForm").onsubmit=async e=>{e.preventDefault();await withBusy(e.target.querySelector('button[type="submit"]'),guardHandler(async()=>{const fd=new FormData(e.target);
  if(isNew&&fd.get("password")!==fd.get("password2")){toast("كلمتا المرور غير متطابقتين");return}
  const permissions=readPermMatrix(fd,"perm_");
  const obj={id:u?.id||"",username:String(fd.get("username")).trim(),display_name:String(fd.get("display_name")).trim(),role:fd.get("role"),employee_id:fd.get("employee_id")||"",status:fd.get("status"),branch_scope:fd.get("branch_scope"),department_scope:fd.get("department_scope"),permissions:JSON.stringify(permissions)};
  if(isNew)obj.password=fd.get("password");
  await saveUser(obj);closeModal();toast(isNew?"تم إنشاء المستخدم":"تم حفظ المستخدم والصلاحيات");render()}))};
}
export async function saveUser(obj){
 assertAdmin("إدارة المستخدمين لمدير النظام فقط");
 if(apiMode()){const saved=await api("saveUser",{row:obj});dataStore.upsertLocal("users",saved,{isNew:!obj.id});dataStore.invalidateAudit();if(sameId(saved.id,state.user.id))state.user={...state.user,...saved};return saved}
 const arr=state.data.users=state.data.users||[];
 if(arr.some(x=>x.username===obj.username&&!sameId(x.id,obj.id)))throw new Error("اسم المستخدم موجود من قبل");
 if(sameId(obj.id,state.user.id)&&(obj.role!=="admin"||obj.status!=="نشط"))throw new Error("لا يمكنك إيقاف نفسك أو إلغاء دورك كمدير نظام");
 const old=arr.find(x=>sameId(x.id,obj.id));
 if(old?.role==="admin"&&old.status==="نشط"&&(obj.role!=="admin"||obj.status!=="نشط")&&arr.filter(x=>x.role==="admin"&&x.status==="نشط").length<=1)throw new Error("لا يمكن إيقاف أو تغيير دور آخر مدير نظام نشط");
 const saved={...(old||{}),...obj,id:obj.id||uid("usr"),last_login_at:old?.last_login_at||""};
 if(obj.password){if(String(obj.password).length<6)throw new Error("كلمة المرور 6 حروف على الأقل");saved.demo_password=obj.password}
 delete saved.password;
 const i=arr.findIndex(x=>sameId(x.id,saved.id));if(i>=0)arr[i]=saved;else arr.unshift(saved);dataStore.setRows("users",arr);
 audit(old?"تعديل مستخدم وصلاحيات":"إنشاء مستخدم","مديرو النظام والصلاحيات",saved.id,saved.username+" • "+(ROLE_LABELS[saved.role]||saved.role));saveDemo();
 if(sameId(saved.id,state.user.id))state.user=saved;
 return saved;
}
export async function resetUserPassword(u){
 assertAdmin("إعادة كلمة المرور لمدير النظام فقط");
 if(!u)return;const p1=await promptModal("إعادة كلمة المرور","كلمة المرور الجديدة للمستخدم "+u.username+" (6 حروف على الأقل)","","password");if(p1===null)return;
 if(String(p1).length<6){toast("كلمة المرور 6 حروف على الأقل");return}
 const p2=await promptModal("تأكيد كلمة المرور","أعد كتابة كلمة المرور الجديدة للتأكيد","","password");if(p1!==p2){toast("كلمتا المرور غير متطابقتين");return}
 await withBusy("reset-user-password:"+u.id,async()=>{
  if(apiMode()){await api("resetUserPassword",{id:u.id,password:p1});dataStore.invalidateAudit()}
  else{u.demo_password=p1;audit("إعادة تعيين كلمة مرور","مديرو النظام والصلاحيات",u.id,u.username);saveDemo()}
  toast("تمت إعادة تعيين كلمة مرور "+u.username+" وإنهاء جلساته");
 });
}
export async function toggleUser(u){
 assertAdmin("إدارة المستخدمين لمدير النظام فقط");
 if(!u)return;const next=u.status==="نشط"?"موقوف":"نشط";
 if(!await confirmModal("حالة المستخدم",(next==="موقوف"?"إيقاف":"تفعيل")+" المستخدم "+u.username+"؟"+(next==="موقوف"?" ستنتهي جلساته فورًا.":""),next==="موقوف"?"إيقاف":"تفعيل"))return;
 await withBusy("toggle-user:"+u.id,async()=>{await saveUser({...u,status:next});toast(next==="موقوف"?"تم إيقاف المستخدم":"تم تفعيل المستخدم");render()});
}
export async function deleteUser(u){
 assertAdmin("إدارة المستخدمين لمدير النظام فقط");
 if(!u)return;if(sameId(u.id,state.user.id)){toast("لا يمكنك حذف نفسك");return}
 if(!await confirmModal("حذف مستخدم","حذف المستخدم "+u.username+" نهائيًا من الدخول؟ سيبقى أثره في سجل التدقيق.","حذف"))return;
 await withBusy("delete-user:"+u.id,async()=>{
  if(apiMode()){await api("deleteUser",{id:u.id});dataStore.invalidateAudit()}
  else{
   if(u.role==="admin"&&u.status==="نشط"&&(state.data.users||[]).filter(x=>x.role==="admin"&&x.status==="نشط").length<=1)throw new Error("لا يمكن حذف آخر مدير نظام نشط");
   audit("حذف مستخدم","مديرو النظام والصلاحيات",u.id,u.username);saveDemo();
  }
  dataStore.removeLocal("users",u.id);toast("تم حذف المستخدم");render();
 });
}

