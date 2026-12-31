/* العاملون: منع التكرار والدمج والحفظ والحذف والملف الشخصي — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function normEmpDigits(v){return String(v??"").replace(/[٠-٩]/g,d=>"٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g,d=>"۰۱۲۳۴۵۶۷۸۹".indexOf(d))}
function normEmpKey(field,v){let s=normEmpDigits(v).trim().toLowerCase().replace(/[\s\-()]/g,"");if(!s)return "";if(field==="mobile"){s=s.replace(/^\+/,"");if(/^9665\d{8}$/.test(s))s="0"+s.slice(3);else if(/^009665\d{8}$/.test(s))s="0"+s.slice(5);else if(/^5\d{8}$/.test(s))s="0"+s}if(field==="national_id"||field==="employee_no")s=s.replace(/[^0-9a-z]/g,"");return s}
const EMP_DUP_FIELDS=[["employee_no","الرقم الوظيفي"],["national_id","رقم الهوية/الإقامة"],["mobile","رقم الجوال"]];
function findDuplicateEmployee(obj,pool){const others=(pool||state.data.employees||[]).filter(e=>String(e.id)!==String(obj.id||""));for(const [f,label] of EMP_DUP_FIELDS){const k=normEmpKey(f,obj[f]);if(!k)continue;const hit=others.find(e=>normEmpKey(f,e[f])===k);if(hit)return{field:f,label,hit}}return null}
function assertNoDuplicateEmployee(obj,pool){const d=findDuplicateEmployee(obj,pool);if(d)throw new Error(d.label+" مكرر: مسجل بالفعل للموظف «"+(d.hit.name_ar||"")+"»"+(d.hit.employee_no?" (الرقم الوظيفي "+d.hit.employee_no+")":"")+" — عدّل السجل الموجود بدل إنشاء نسخة جديدة")}
function empCompleteness(e){return Object.keys(e).filter(k=>!["id","deleted_at"].includes(k)&&e[k]!==""&&e[k]!=null&&String(e[k]).trim()!=="").length}
function localDuplicateGroups(){const emps=state.data.employees||[],parent={};emps.forEach(e=>parent[e.id]=e.id);const find=x=>{while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x]}return x};const union=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[b]=a};EMP_DUP_FIELDS.forEach(([f])=>{const seen={};emps.forEach(e=>{const k=normEmpKey(f,e[f]);if(!k)return;if(seen[k])union(seen[k],e.id);else seen[k]=e.id})});const groups={};emps.forEach(e=>{(groups[find(e.id)]=groups[find(e.id)]||[]).push(e)});return Object.values(groups).filter(g=>g.length>1).map(g=>{const sorted=g.slice().sort((a,b)=>empCompleteness(b)-empCompleteness(a));const reasons=EMP_DUP_FIELDS.filter(([f])=>{const vals={};g.forEach(e=>{const k=normEmpKey(f,e[f]);if(k)vals[k]=(vals[k]||0)+1});return Object.values(vals).some(n=>n>1)}).map(x=>x[1]);return{ids:sorted.map(e=>e.id),keeper_id:sorted[0].id,reasons,employees:sorted.map(e=>({...e,completeness:empCompleteness(e)}))}})}
async function openDuplicateEmployees(){
 if(state.user?.role!=="admin"){toast("أداة المكرر لمدير النظام فقط");return}
 let groups;
 try{groups=apiMode()?(await api("duplicateEmployees",{})).groups:localDuplicateGroups()}catch(err){toast(err.message);return}
 $("#modalTitle").textContent="كشف الموظفين المكررين";
 $("#modalBody").innerHTML=groups.length?`<p class="muted">وجدنا ${groups.length} مجموعة مكررة. الدمج يُبقي على السجل الأكمل، ويملأ بياناته الناقصة من النسخ، وينقل السجلات المرتبطة إليه، ثم يحذف النسخ حذفًا ناعمًا مسجلًا في التدقيق. يُفضّل تنزيل نسخة احتياطية أولًا.</p>`+groups.map((g,gi)=>`<div class="card" style="margin-bottom:1rem"><div class="toolbar"><b>مجموعة ${gi+1}: ${g.employees.length} نسخ</b><span class="badge red">سبب التكرار: ${esc(g.reasons.join(" + "))}</span><div class="spacer"></div><button class="btn danger" data-merge-dup="${gi}">دمج والإبقاء على الأكمل</button></div><div class="table-wrap"><table><thead><tr><th>يبقى؟</th><th>الرقم الوظيفي</th><th>الاسم</th><th>الهوية</th><th>الجوال</th><th>القسم</th><th>اكتمال البيانات</th></tr></thead><tbody>${g.employees.map(e=>`<tr><td>${e.id===g.keeper_id?'<span class="badge gold">الأكمل — يبقى</span>':'<span class="badge red">تُدمج وتُحذف ناعمًا</span>'}</td><td>${esc(e.employee_no||"—")}</td><td>${esc(e.name_ar||"—")}</td><td dir="ltr">${esc(e.national_id||"—")}</td><td dir="ltr">${esc(e.mobile||"—")}</td><td>${esc(e.department||"—")}</td><td>${e.completeness} حقل</td></tr>`).join("")}</tbody></table></div></div>`).join(""):`<div class="empty">لا يوجد موظفون مكررون بالرقم الوظيفي أو الهوية أو الجوال ✅</div>`;
 $("#modal").classList.remove("hidden");
 $$("[data-merge-dup]").forEach(b=>b.onclick=async()=>{const g=groups[Number(b.dataset.mergeDup)];if(!await confirmModal("دمج الموظفين المكررين","دمج "+g.employees.length+" نسخ والإبقاء على الأكمل؟\nالسجلات المرتبطة ستُنقل إليه والنسخ تُحذف حذفًا ناعمًا.","دمج الآن"))return;try{
   if(apiMode()){const r=await api("mergeDuplicateEmployees",{ids:g.ids});toast("تم الدمج: أُبقي على سجل واحد وحُذفت "+r.merged+" نسخة ونُقل "+r.moved_records+" سجل مرتبط");const _b=await api("bootstrap",{});state.data=(_b&&_b.data)||_b||{}}
   else{const recs=g.ids.map(id=>(state.data.employees||[]).find(e=>e.id===id)).filter(Boolean).sort((a,b)=>empCompleteness(b)-empCompleteness(a));const keeper=recs[0];recs.slice(1).forEach(d=>{Object.keys(d).forEach(k=>{if((keeper[k]===""||keeper[k]==null)&&d[k]&&k!=="id")keeper[k]=d[k]});Object.values(state.data).forEach(rows=>{if(Array.isArray(rows))rows.forEach(r=>{if(r.employee_id===d.id)r.employee_id=keeper.id})})});state.data.employees=(state.data.employees||[]).filter(e=>e.id===keeper.id||!g.ids.includes(e.id));audit("دمج موظفين مكررين","ملفات العاملين",keeper.id,(recs.length-1)+" نسخة");saveDemo();toast("تم الدمج محليًا")}
   closeModal();render();
 }catch(err){toast(err.message)}});
}

async function saveRow(key,obj,notify=true){
 if(key==="employees")assertNoDuplicateEmployee(obj);
 if(apiMode()){const saved=await api("save",{collection:key,row:obj});obj=saved}
 const arr=state.data[key]=state.data[key]||[],i=arr.findIndex(r=>r.id===obj.id);if(i>=0)arr[i]=obj;else arr.unshift(obj);
 if(!apiMode()){audit(i>=0?"تعديل":"إضافة",MODULES[key]?.title||key,obj.id,JSON.stringify(obj).slice(0,300));saveDemo()}
 if(notify)toast("تم الحفظ");return obj;
}
async function deleteRow(key,id){
 if(!await confirmModal("حذف السجل","حذف هذا السجل؟ يكون الحذف ناعمًا ومسجلًا في التدقيق.","حذف"))return;
 if(apiMode())await api("delete",{collection:key,id});
 state.data[key]=(state.data[key]||[]).filter(r=>r.id!==id);
 if(!apiMode()){audit("حذف",MODULES[key].title,id,"");saveDemo()}
 toast("تم الحذف");render();
}
function openProfile(id){
 const e=(state.data.employees||[]).find(x=>x.id===id);if(!e)return;
 const related=["contracts","iqamas","work_permits","passports","gosi","medical","attendance","leaves","payroll","documents","evaluations","discipline","custody","employee_movements","employee_requests","mailbox"].filter(k=>canModule(k));
 $("#drawerTitle").textContent="ملف العامل";
 $("#drawerBody").innerHTML=`<div class="profile-head"><div class="avatar">${esc((e.name_ar||"ع").slice(0,1))}</div><div><h3 style="margin:0">${esc(e.name_ar)}</h3><span class="muted">${esc(e.job)} • ${esc(e.department)} • ${esc(e.employee_no)}</span><br><span class="badge">${esc(e.employment_status)}</span> <span class="badge gold">${esc(e.nationality)}</span></div></div>
 <div class="detail-grid" style="margin-top:1rem">${MODULES.employees.fields.map(f=>`<div class="detail"><span>${esc(f.label)}</span><b>${valueHtml("employees",f,e)}</b></div>`).join("")}</div>
 <div class="tabs">${related.map((k,i)=>`<button class="tab ${i===0?"active":""}" data-tab="${k}">${MODULES[k].icon} ${MODULES[k].title}</button>`).join("")}</div><div id="profileTab"></div>`;
 $("#drawer").classList.remove("hidden");
 const show=k=>{$$("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===k));const rows=(state.data[k]||[]).filter(r=>r.employee_id===id),cols=MODULES[k].fields.filter(f=>f.type!=="employee").slice(0,6);$("#profileTab").innerHTML=rows.length?`<div class="table-wrap"><table><thead><tr>${cols.map(f=>`<th>${esc(f.label)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(f=>`<td>${valueHtml(k,f,r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:`<div class="empty">لا سجلات في ${MODULES[k].title}.</div>`};
 $$("[data-tab]").forEach(b=>b.onclick=()=>show(b.dataset.tab));if(related[0])show(related[0]);
}
