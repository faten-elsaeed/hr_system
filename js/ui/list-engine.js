// محرك عرض القوائم: القيم والفلترة وشريط الأدوات والجداول.
import { MODULES } from "../domain/modules-registry.js?v=27";
import { allAlerts, computedAlerts } from "../domain/alerts.js?v=27";
import { state, empName } from "../core/state.js?v=27";
import { canEdit } from "../core/permissions.js?v=27";
import { saveRow, deleteRow } from "../core/repository.js?v=27";
import { httpsUrl, sameId } from "../core/validation.js?v=27";
import { $, $$, esc, uid, fmtMoney, fmtDate, renderErrorCard } from "./dom.js?v=27";
import { toast, withBusy, guardHandler } from "./toast.js?v=27";
import { openForm, confirmModal } from "./modal.js?v=27";
import { openProfile } from "../features/employees.js?v=27";
import { exportCSV, downloadBackup, downloadEmployeeTemplate, bulkDeleteEmployees } from "../features/export-backup.js?v=27";
import { generatePayroll } from "../features/payroll.js?v=27";
import { render } from "../app/router.js?v=27";
import { icon } from "./icons.js?v=27";
import { paginate, pagerHtml, bindPagers, resetPage } from "./pagination.js?v=27";

export function valueHtml(moduleKey,field,row){
 let v=row[field.key];if(field.type==="employee")v=empName(v);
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
export function toolbar(key){
 const statuses=[...new Set((state.data[key]||[]).map(r=>r.status||r.employment_status).filter(Boolean))];
 return `<div class="toolbar"><input class="search" id="searchInput" placeholder="بحث بالاسم أو الرقم أو أي معلومة…" value="${esc(state.search)}">
 <select id="statusFilter"><option value="">كل الحالات</option>${statuses.map(s=>`<option ${state.statusFilter===s?"selected":""}>${esc(s)}</option>`).join("")}</select><div class="spacer"></div>
 ${key==="payroll"&&canEdit(key)?`<button class="btn gold" id="generatePayroll">${icon("payroll",16)} توليد مسير الشهر</button><button class="btn" id="wpsExport">${icon("download",16)} تصدير CSV مراجعة داخلي</button>`:""}
 ${key==="alerts"&&canEdit(key)?`<button class="btn gold" id="saveAlerts">${icon("save",16)} حفظ التنبيهات المحسوبة</button>`:""}
 ${canEdit(key)?`<button class="btn" id="exportBtn">${icon("download",16)} تصدير CSV</button>`:""}${key==="employees"&&state.user?.role==="admin"?`<button class="btn" id="backupBtn">${icon("database",16)} نسخة احتياطية JSON</button><button class="btn" id="templateBtn">${icon("file",16)} قالب استيراد الموظفين</button><button class="btn danger" id="deleteDemoBtn">${icon("delete",16)} حذف الموظفين التجريبيين</button><button class="btn danger" id="deleteAllEmpBtn">${icon("delete",16)} حذف كل الموظفين</button>`:""}${canEdit(key)&&key!=="audit"&&key!=="users"?`<button class="btn" id="importBtn">${icon("upload",16)} ${key==="employees"?"استيراد CSV/Excel":"استيراد CSV/JSON"}</button><button class="btn primary" id="addBtn">${icon("add",16)} إضافة</button>`:""}</div>`;
}
export function renderList(key){try{renderListInner(key)}catch(err){console.error("renderList",err);renderErrorCard(err,()=>renderList(key))}}
function renderListInner(key){
 const m=MODULES[key],rows=filteredRows(key),page=paginate(key,rows),cols=key==="employees"?m.fields.filter(f=>["employee_no","name_ar","department","job","branch","employment_status","mobile"].includes(f.key)):(m.fields||[]).slice(0,7);
 $("#content").innerHTML=toolbar(key)+`<div class="card"><div class="toolbar"><b>${rows.length} سجل</b><span class="muted">${key==="alerts"?"تشمل تنبيهات محسوبة تلقائيًا من تواريخ الانتهاء":""}</span></div>
 ${rows.length?`<div class="table-wrap"><table><thead><tr>${cols.map(f=>`<th>${esc(f.label)}</th>`).join("")}<th>إجراءات</th></tr></thead><tbody>
 ${page.rows.map(r=>`<tr>${cols.map(f=>`<td>${valueHtml(key,f,r)}</td>`).join("")}<td><div class="actions">
 ${key==="employees"?`<button class="btn small gold" data-profile="${esc(r.id)}">${icon("account",14)} الملف الكامل</button>`:""}
 ${canEdit(key)&&!String(r.id).startsWith("calc_")?`<button class="btn small" data-edit="${esc(r.id)}">${icon("edit",14)} تعديل</button><button class="btn small danger" data-delete="${esc(r.id)}">${icon("delete",14)} حذف</button>`:""}
 </div></td></tr>`).join("")}</tbody></table></div>${pagerHtml(key,rows.length)}`:`<div class="empty">لا توجد سجلات مطابقة.</div>`}</div>`;
 bindToolbar(key);bindPagers(()=>renderList(key));
 $$("[data-edit]").forEach(b=>b.onclick=()=>openForm(key,(state.data[key]||[]).find(r=>sameId(r.id,b.dataset.edit)),render));
 $$("[data-delete]").forEach(b=>b.onclick=guardHandler(async()=>{if(!await confirmModal("حذف السجل","حذف هذا السجل؟ يكون الحذف ناعمًا ومسجلًا في التدقيق.","حذف"))return;await withBusy(b,async()=>{await deleteRow(key,b.dataset.delete);render()})}));
 $$("[data-profile]").forEach(b=>b.onclick=guardHandler(()=>openProfile(b.dataset.profile)));
}
export function bindToolbar(key){
 const s=$("#searchInput");if(s)s.oninput=e=>{state.search=e.target.value;resetPage(key);const pos=e.target.selectionStart;renderList(key);const n=$("#searchInput");if(n){n.focus();n.setSelectionRange(pos,pos)}};
 const f=$("#statusFilter");if(f)f.onchange=e=>{state.statusFilter=e.target.value;resetPage(key);renderList(key)};
 const add=$("#addBtn");if(add)add.onclick=()=>openForm(key,null,render);
 const exp=$("#exportBtn");if(exp)exp.onclick=guardHandler(()=>exportCSV(key,filteredRows(key)));
 const imp=$("#importBtn");if(imp)imp.onclick=()=>{state.importModule=key;$("#importFile").click()};
 const bk=$("#backupBtn");if(bk)bk.onclick=guardHandler(()=>withBusy(bk,()=>downloadBackup()));
 const tp=$("#templateBtn");if(tp)tp.onclick=guardHandler(downloadEmployeeTemplate);
 const dd=$("#deleteDemoBtn");if(dd)dd.onclick=guardHandler(()=>bulkDeleteEmployees(true));
 const da=$("#deleteAllEmpBtn");if(da)da.onclick=guardHandler(()=>bulkDeleteEmployees(false));
 const gp=$("#generatePayroll");if(gp)gp.onclick=guardHandler(()=>generatePayroll());
 const wps=$("#wpsExport");if(wps)wps.onclick=guardHandler(()=>exportCSV("wps_mudad",filteredRows("payroll")));
 const sa=$("#saveAlerts");if(sa)sa.onclick=guardHandler(()=>withBusy(sa,async()=>{for(const a of computedAlerts()){if(!(state.data.alerts||[]).some(x=>x.title===a.title&&x.due_date===a.due_date))await saveRow("alerts",{...a,id:uid("alert")},false)}toast("تم حفظ التنبيهات المحسوبة");render()}));
}

