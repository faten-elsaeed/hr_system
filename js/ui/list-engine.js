// محرك عرض القوائم: القيم والفلترة وشريط الأدوات والجداول.
import { MODULES } from "../domain/modules-registry.js?v=44";
import { allAlerts, computedAlerts } from "../domain/alerts.js?v=44";
import { state, empName } from "../core/state.js?v=44";
import { canEdit } from "../core/permissions.js?v=44";
import { saveRow, deleteRow } from "../core/repository.js?v=44";
import { httpsUrl, sameId } from "../core/validation.js?v=44";
import { $, $$, esc, uid, fmtMoney, fmtDate, renderErrorCard } from "./dom.js?v=44";
import { toast, withBusy, guardHandler } from "./toast.js?v=44";
import { openForm, confirmModal } from "./modal.js?v=44";
import { openProfile } from "../features/employees.js?v=44";
import { exportCSV, downloadBackup, downloadEmployeeTemplate, bulkDeleteEmployees } from "../features/export-backup.js?v=44";
import { generatePayroll } from "../features/payroll.js?v=44";
import { render } from "../app/router.js?v=44";
import { icon } from "./icons.js?v=44";
import { paginate, pagerHtml, bindPagers, resetPage, pageSize, currentPage } from "./pagination.js?v=44";
import { dataStore } from "../core/data-store.js?v=44";
import { t, fieldLabel, moduleTitle, isEn } from "../core/i18n.js?v=44";
import { withPageLoader } from "./loader.js?v=44";

export function valueHtml(moduleKey,field,row){
 let v=row[field.key];if(field.type==="employee")v=row.employee_name||empName(v);
 if(field.type==="branch")v=(state.data.branches||[]).find(b=>sameId(b.id,v))?.name||row.branch||v;
 if(field.type==="money")return esc(fmtMoney(v));
 if(field.type==="date")return esc(fmtDate(v));
 if(field.key==="status"||field.key.endsWith("_status")){const cls=v==="نشط"||v==="معتمد"||v==="مكتمل"?"":v==="موقوف"||v==="مرفوض"?"red":v==="قيد الإجراء"||v==="مسودة"?"amber":"blue";return `<span class="badge ${cls}">${esc(v||"—")}</span>`}
 if(field.key==="drive_url"&&v){const u=httpsUrl(v);return u?`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">فتح المستند</a>`:esc(v)}
 return esc(v??"—")||"—";
}
export function filteredRows(key){
 let rows=[...(state.data[key]||[])];
 if(key==="alerts")rows=allAlerts();
 const q=state.search.trim().toLowerCase();
 if(q)rows=rows.filter(r=>JSON.stringify({...r,employee:empName(r.employee_id)}).toLowerCase().includes(q));
 if(state.statusFilter)rows=rows.filter(r=>r.status===state.statusFilter||r.employment_status===state.statusFilter);
 return rows;
}
export function toolbar(key,statuses){
 statuses=statuses||[...new Set((state.data[key]||[]).map(r=>r.status||r.employment_status).filter(Boolean))];
 return `<div class="toolbar"><input class="search" id="searchInput" placeholder="${t("searchPlaceholder")}" value="${esc(state.search)}">
 <select id="statusFilter"><option value="">${t("allStatuses")}</option>${statuses.map(s=>`<option ${state.statusFilter===s?"selected":""}>${esc(s)}</option>`).join("")}</select><div class="spacer"></div>
 ${key==="payroll"&&canEdit(key)?`<button class="btn gold" id="generatePayroll">${icon("payroll",16)} توليد مسير الشهر</button><button class="btn" id="wpsExport">${icon("download",16)} تصدير CSV مراجعة داخلي</button>`:""}
 ${key==="alerts"&&canEdit(key)?`<button class="btn gold" id="saveAlerts">${icon("save",16)} حفظ التنبيهات المحسوبة</button>`:""}
 <button class="btn primary" id="printListBtn">${icon("print",16)} ${t("printShown")}</button>${canEdit(key)?`<button class="btn" id="exportBtn">${icon("download",16)} ${t("exportCsv")}</button>`:""}${key==="employees"&&state.user?.role==="admin"?`<button class="btn" id="backupBtn">${icon("database",16)} نسخة احتياطية JSON</button><button class="btn" id="templateBtn">${icon("file",16)} قالب استيراد الموظفين</button><button class="btn danger" id="deleteDemoBtn">${icon("delete",16)} حذف الموظفين التجريبيين</button><button class="btn danger" id="deleteAllEmpBtn">${icon("delete",16)} حذف كل الموظفين</button>`:""}${canEdit(key)&&key!=="audit"&&key!=="users"?`<button class="btn" id="importBtn">${icon("upload",16)} ${key==="employees"?"استيراد CSV/Excel":"استيراد CSV/JSON"}</button><button class="btn primary" id="addBtn">${icon("add",16)} إضافة</button>`:""}</div>`;
}
export function renderList(key){return renderListInner(key).catch(err=>{if(err&&err.kind==="aborted")return;console.error("renderList",err);renderErrorCard(err,()=>renderList(key))})}
let listSeq=0;
async function renderListInner(key){
 const seq=++listSeq;
 const m=MODULES[key],cols=key==="employees"?m.fields.filter(f=>["employee_no","name_ar","department","job","branch_id","employment_status","mobile"].includes(f.key)):(m.fields||[]).slice(0,7);
 let rows,total;
 if(key==="alerts"){
   // التنبيهات تشمل محسوبة من تواريخ الانتهاء: حزمة التنبيهات تُجلب عند
   // فتح القسم فقط، والتصفح فوقها محلي بطبيعتها المحسوبة.
   rows=filteredRows(key);total=rows.length;
   const page=paginate(key,rows);
   drawList(key,m,cols,page.rows,total,null);
   return;
 }
 // صفحة واحدة من الخادم: بحث وفلترة وترتيب وتقطيع خادميًا.
 const sort=state.sort?.[key];
 const query={slot:key,page:currentPage(key,Number.MAX_SAFE_INTEGER),page_size:pageSize(),search:state.search.trim(),filters:state.statusFilter?{status:state.statusFilter}:{},...(sort?{sort}:{})};
 const res=await withPageLoader(()=>dataStore.fetchPage(key,query)); // بحث/فلتر/ترتيب/صفحة: overlay فوق القائمة المعروضة؛ عند التنقّل اللودر الداخلي يكفي فيُخفى
 if(seq!==listSeq||res.stale)return; // تنقل/بحث أحدث تجاوز هذا الرد
 rows=res.rows;total=res.total;const statuses=res.facets?.status;
 if(res.page&&res.page!==query.page){const {setPage}=await import("./pagination.js?v=44");setPage(key,res.page)}
 drawList(key,m,cols,rows,total,statuses);
}
let lastDisplayed=null;
export function printDisplayed(){
 if(!lastDisplayed||!lastDisplayed.rows.length){toast(t("noRecords"));return false}
 const {key,m,cols,rows,total}=lastDisplayed;
 const area=$("#printArea");
 const date=new Date().toLocaleDateString(isEn()?"en-GB":"ar-SA-u-ca-gregory-nu-latn",{weekday:"long",year:"numeric",month:"long",day:"numeric"});
 area.innerHTML=`<div class="print-area-head"><h2>${esc(moduleTitle(key,m.title))}</h2><div class="print-area-meta">${esc(date)}<br>${rows.length} / ${total} ${t("records")} — ${t("printedShownNote")}</div></div><table><thead><tr>${cols.map(f=>`<th>${esc(fieldLabel(f))}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(f=>`<td>${valueHtml(key,f,r)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
 document.body.classList.add("printing-list");
 const cleanup=()=>{document.body.classList.remove("printing-list");window.removeEventListener("afterprint",cleanup)};
 window.addEventListener("afterprint",cleanup);setTimeout(cleanup,1500);
 window.print();return true;
}
function drawList(key,m,cols,rows,total,statuses){
 lastDisplayed={key,m,cols,rows,total};
 const sort=state.sort?.[key];
 const head=cols.map(f=>`<th><button type="button" class="th-sort" data-sort="${esc(f.key)}" title="${t("sort")}">${esc(fieldLabel(f))}${sort?.field===f.key?(sort.dir==="desc"?" ↓":" ↑"):""}</button></th>`).join("");
 $("#content").innerHTML=toolbar(key,statuses)+`<div class="card"><div class="toolbar"><b>${total} ${t("records")}</b><span class="muted">${key==="alerts"?"تشمل تنبيهات محسوبة تلقائيًا من تواريخ الانتهاء":""}</span></div>
 ${total?`<div class="table-wrap"><table><thead><tr>${head}<th>${t("actions")}</th></tr></thead><tbody>
 ${rows.map(r=>`<tr>${cols.map(f=>`<td>${valueHtml(key,f,r)}</td>`).join("")}<td><div class="actions">
 ${key==="employees"?`<button class="btn small gold" data-profile="${esc(r.id)}">${icon("account",14)} ${t("fullProfile")}</button>`:""}
 ${canEdit(key)&&!String(r.id).startsWith("calc_")?`<button class="btn small" data-edit="${esc(r.id)}">${icon("edit",14)} ${t("edit")}</button><button class="btn small danger" data-delete="${esc(r.id)}">${icon("delete",14)} ${t("delete")}</button>`:""}
 </div></td></tr>`).join("")}</tbody></table></div>${pagerHtml(key,total)}`:`<div class="empty">${t("noRecords")}</div>`}</div>`;
 bindToolbar(key);bindPagers(()=>renderList(key));
 const pl=$("#printListBtn");if(pl)pl.onclick=()=>printDisplayed();
 $$("[data-sort]").forEach(b=>b.onclick=()=>{const f=b.dataset.sort,cur=state.sort?.[key];if(!state.sort)state.sort={};state.sort[key]=cur?.field===f&&cur.dir==="asc"?{field:f,dir:"desc"}:{field:f,dir:"asc"};resetPage(key);renderList(key)});
 $$("[data-edit]").forEach(b=>b.onclick=()=>openForm(key,(state.data[key]||[]).find(r=>sameId(r.id,b.dataset.edit)),render));
 $$("[data-delete]").forEach(b=>b.onclick=guardHandler(async()=>{if(!await confirmModal("حذف السجل","حذف هذا السجل؟ يكون الحذف ناعمًا ومسجلًا في التدقيق.","حذف"))return;await withBusy(b,async()=>{await deleteRow(key,b.dataset.delete);render()})}));
 $$("[data-profile]").forEach(b=>b.onclick=guardHandler(()=>openProfile(b.dataset.profile)));
}
let searchTimer=null;
export function bindToolbar(key){
 const s=$("#searchInput");if(s)s.oninput=e=>{state.search=e.target.value;resetPage(key);const pos=e.target.selectionStart;clearTimeout(searchTimer);searchTimer=setTimeout(async()=>{await renderList(key);const n=$("#searchInput");if(n&&document.activeElement!==n){n.focus();n.setSelectionRange(pos,pos)}},300)};
 const f=$("#statusFilter");if(f)f.onchange=e=>{state.statusFilter=e.target.value;resetPage(key);renderList(key)};
 const add=$("#addBtn");if(add)add.onclick=()=>openForm(key,null,render);
 const exp=$("#exportBtn");if(exp)exp.onclick=guardHandler(async()=>{const rows=key==="alerts"?filteredRows(key):await dataStore.fetchAllFiltered(key,{search:state.search.trim(),filters:state.statusFilter?{status:state.statusFilter}:{},...(state.sort?.[key]?{sort:state.sort[key]}:{})});exportCSV(key,rows)});
 const imp=$("#importBtn");if(imp)imp.onclick=()=>{state.importModule=key;$("#importFile").click()};
 const bk=$("#backupBtn");if(bk)bk.onclick=guardHandler(()=>withBusy(bk,()=>downloadBackup()));
 const tp=$("#templateBtn");if(tp)tp.onclick=guardHandler(downloadEmployeeTemplate);
 const dd=$("#deleteDemoBtn");if(dd)dd.onclick=guardHandler(()=>bulkDeleteEmployees(true));
 const da=$("#deleteAllEmpBtn");if(da)da.onclick=guardHandler(()=>bulkDeleteEmployees(false));
 const gp=$("#generatePayroll");if(gp)gp.onclick=guardHandler(()=>generatePayroll());
 const wps=$("#wpsExport");if(wps)wps.onclick=guardHandler(async()=>exportCSV("wps_mudad",await dataStore.fetchAllFiltered("payroll",{search:state.search.trim(),filters:state.statusFilter?{status:state.statusFilter}:{}})));
 const sa=$("#saveAlerts");if(sa)sa.onclick=guardHandler(()=>withBusy(sa,async()=>{for(const a of computedAlerts()){if(!(state.data.alerts||[]).some(x=>x.title===a.title&&x.due_date===a.due_date))await saveRow("alerts",{...a,id:uid("alert")},false)}toast("تم حفظ التنبيهات المحسوبة");render()}));
}
