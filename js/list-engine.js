/* محرك عرض القوائم: القيم والفلترة وشريط الأدوات والجداول — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function valueHtml(moduleKey,field,row){
 let v=row[field.key];if(field.type==="employee")v=empName(v);
 if(field.type==="money")return esc(fmtMoney(v));
 if(field.type==="date")return esc(fmtDate(v));
 if(field.key==="status"||field.key.endsWith("_status")){const cls=v==="نشط"||v==="معتمد"||v==="مكتمل"?"":v==="موقوف"||v==="مرفوض"?"red":v==="قيد الإجراء"||v==="مسودة"?"amber":"blue";return `<span class="badge ${cls}">${esc(v||"—")}</span>`}
 if(field.key==="drive_url"&&v){let u="";try{const parsed=new URL(v);if(parsed.protocol==="https:")u=parsed.href}catch(e){}return u?`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">فتح المستند</a>`:esc(v)}
 return esc(v??"—")||"—";
}
function ownEmployeeId(){return state.user?.role==="employee"?state.user.employee_id:""}
function filteredRows(key){const own=ownEmployeeId();if(own&&state.data[key]){const orig=state.data[key];/* filter below via rows override */}
 let rows=[...(state.data[key]||[])];
 if(key==="alerts")rows=allAlerts();
 const q=state.search.trim().toLowerCase();
 if(q)rows=rows.filter(r=>JSON.stringify({...r,employee:empName(r.employee_id)}).toLowerCase().includes(q));
 if(state.statusFilter)rows=rows.filter(r=>r.status===state.statusFilter||r.employment_status===state.statusFilter);
 return rows;
}
function toolbar(key){
 const statuses=[...new Set((state.data[key]||[]).map(r=>r.status||r.employment_status).filter(Boolean))];
 return `<div class="toolbar"><input class="search" id="searchInput" placeholder="بحث بالاسم أو الرقم أو أي معلومة…" value="${esc(state.search)}">
 <select id="statusFilter"><option value="">كل الحالات</option>${statuses.map(s=>`<option ${state.statusFilter===s?"selected":""}>${esc(s)}</option>`).join("")}</select><div class="spacer"></div>
 ${key==="payroll"&&canEdit(key)?`<button class="btn gold" id="generatePayroll">توليد مسير الشهر</button><button class="btn" id="wpsExport">تصدير CSV مراجعة داخلي</button>`:""}
 ${key==="alerts"&&canEdit(key)?`<button class="btn gold" id="saveAlerts">حفظ التنبيهات المحسوبة</button>`:""}
 ${canEdit(key)?`<button class="btn" id="exportBtn">تصدير CSV</button>`:""}${key==="employees"&&state.user?.role==="admin"?`<button class="btn" id="backupBtn">نسخة احتياطية JSON</button><button class="btn" id="templateBtn">قالب استيراد الموظفين</button><button class="btn danger" id="deleteDemoBtn">حذف الموظفين التجريبيين</button><button class="btn danger" id="deleteAllEmpBtn">حذف كل الموظفين</button>`:""}${canEdit(key)&&key!=="audit"&&key!=="users"?`<button class="btn" id="importBtn">${key==="employees"?"استيراد CSV/Excel":"استيراد CSV/JSON"}</button><button class="btn primary" id="addBtn">＋ إضافة</button>`:""}</div>`;
}
function renderList(key){
 const m=MODULES[key],rows=filteredRows(key),cols=key==="employees"?m.fields.filter(f=>["employee_no","name_ar","department","job","branch","employment_status","mobile"].includes(f.key)):(m.fields||[]).slice(0,7);
 $("#content").innerHTML=toolbar(key)+`<div class="card"><div class="toolbar"><b>${rows.length} سجل</b><span class="muted">${key==="alerts"?"تشمل تنبيهات محسوبة تلقائيًا من تواريخ الانتهاء":""}</span></div>
 ${rows.length?`<div class="table-wrap"><table><thead><tr>${cols.map(f=>`<th>${esc(f.label)}</th>`).join("")}<th>إجراءات</th></tr></thead><tbody>
 ${rows.map(r=>`<tr>${cols.map(f=>`<td>${valueHtml(key,f,r)}</td>`).join("")}<td><div class="actions">
 ${key==="employees"?`<button class="btn small gold" data-profile="${esc(r.id)}">الملف الكامل</button>`:""}
 ${canEdit(key)&&!String(r.id).startsWith("calc_")?`<button class="btn small" data-edit="${esc(r.id)}">تعديل</button><button class="btn small danger" data-delete="${esc(r.id)}">حذف</button>`:""}
 </div></td></tr>`).join("")}</tbody></table></div>`:`<div class="empty">لا توجد سجلات مطابقة.</div>`}</div>`;
 bindToolbar(key);
 $$("[data-edit]").forEach(b=>b.onclick=()=>openForm(key,(state.data[key]||[]).find(r=>r.id===b.dataset.edit)));
 $$("[data-delete]").forEach(b=>b.onclick=()=>deleteRow(key,b.dataset.delete));
 $$("[data-profile]").forEach(b=>b.onclick=()=>openProfile(b.dataset.profile));
}
function bindToolbar(key){
 const s=$("#searchInput");if(s)s.oninput=e=>{state.search=e.target.value;const pos=e.target.selectionStart;renderList(key);const n=$("#searchInput");n.focus();n.setSelectionRange(pos,pos)};
 const f=$("#statusFilter");if(f)f.onchange=e=>{state.statusFilter=e.target.value;renderList(key)};
 const add=$("#addBtn");if(add)add.onclick=()=>openForm(key,null);
 const exp=$("#exportBtn");if(exp)exp.onclick=()=>exportCSV(key,filteredRows(key));
 const imp=$("#importBtn");if(imp)imp.onclick=()=>{state.importModule=key;$("#importFile").click()};
 const bk=$("#backupBtn");if(bk)bk.onclick=downloadBackup;
 const tp=$("#templateBtn");if(tp)tp.onclick=downloadEmployeeTemplate;
 const dd=$("#deleteDemoBtn");if(dd)dd.onclick=()=>bulkDeleteEmployees(true);
 const da=$("#deleteAllEmpBtn");if(da)da.onclick=()=>bulkDeleteEmployees(false);
 const gp=$("#generatePayroll");if(gp)gp.onclick=generatePayroll;
 const wps=$("#wpsExport");if(wps)wps.onclick=()=>exportCSV("wps_mudad",filteredRows("payroll"));
 const sa=$("#saveAlerts");if(sa)sa.onclick=async()=>{for(const a of computedAlerts()){if(!(state.data.alerts||[]).some(x=>x.title===a.title&&x.due_date===a.due_date))await saveRow("alerts",{...a,id:uid("alert")},false)}toast("تم حفظ التنبيهات المحسوبة");render()};
}

