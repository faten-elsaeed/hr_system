// العاملون: كشف/دمج المكرر والملف الكامل بتبويبات تُحمَّل عند النقر.
import { MODULES, EMPLOYEE_RELATED_COLLECTIONS } from "../domain/modules-registry.js?v=53";
import { state } from "../core/state.js?v=53";
import { canModule, assertAdmin } from "../core/permissions.js?v=53";
import { api } from "../core/api-client.js?v=53";
import { apiMode } from "../core/config.js?v=53";
import { dataStore, refreshCollections } from "../core/data-store.js?v=53";
import { audit, saveDemo } from "../core/repository.js?v=53";
import { EMP_DUP_FIELDS, normalizeEmployeeKey, sameId } from "../core/validation.js?v=53";
import { $, $$, esc } from "../ui/dom.js?v=53";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=53";
import { closeModal, confirmModal } from "../ui/modal.js?v=53";
import { valueHtml } from "../ui/list-engine.js?v=53";
import { render } from "../app/router.js?v=53";
import { loaderHtml } from "../ui/loader.js?v=53";
import { icon } from "../ui/icons.js?v=53";
import { paginate, pagerHtml, bindPagers, pageSize, currentPage } from "../ui/pagination.js?v=53";

function empCompleteness(e){return Object.keys(e).filter(k=>!["id","deleted_at"].includes(k)&&e[k]!==""&&e[k]!=null&&String(e[k]).trim()!=="").length}
export function localDuplicateGroups(){const emps=state.data.employees||[],parent={};emps.forEach(e=>parent[e.id]=e.id);const find=x=>{while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x]}return x};const union=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[b]=a};EMP_DUP_FIELDS.forEach(([f])=>{const seen={};emps.forEach(e=>{const k=normalizeEmployeeKey(f,e[f]);if(!k)return;if(seen[k])union(seen[k],e.id);else seen[k]=e.id})});const groups={};emps.forEach(e=>{(groups[find(e.id)]=groups[find(e.id)]||[]).push(e)});return Object.values(groups).filter(g=>g.length>1).map(g=>{const sorted=g.slice().sort((a,b)=>empCompleteness(b)-empCompleteness(a));const reasons=EMP_DUP_FIELDS.filter(([f])=>{const vals={};g.forEach(e=>{const k=normalizeEmployeeKey(f,e[f]);if(k)vals[k]=(vals[k]||0)+1});return Object.values(vals).some(n=>n>1)}).map(x=>x[1]);return{ids:sorted.map(e=>e.id),keeper_id:sorted[0].id,reasons,employees:sorted.map(e=>({...e,completeness:empCompleteness(e)}))}})}
export async function openDuplicateEmployees(){
 try{assertAdmin("أداة المكرر لمدير النظام فقط")}catch(err){toast(err.message);return}
 let groups;
 try{groups=apiMode()?(await api("duplicateEmployees",{})).groups:localDuplicateGroups()}catch(err){toast(err.message);return}
 groups=(groups||[]).map(g=>({...g,reasons:g.reasons&&g.reasons.length?g.reasons:["تكرار"],keeper_id:g.keeper_id||g.employees?.[0]?.id,employees:(g.employees||[]).map(e=>({...e,completeness:e.completeness??empCompleteness(e)}))}));
 $("#modalTitle").textContent="كشف الموظفين المكررين";
 const draw=()=>{const page=paginate("dup-groups",groups,10);$("#modalBody").innerHTML=groups.length?`<p class="muted">وجدنا ${groups.length} مجموعة مكررة. الدمج يُبقي على السجل الأكمل، ويملأ بياناته الناقصة من النسخ، وينقل السجلات المرتبطة إليه، ثم يحذف النسخ حذفًا ناعمًا مسجلًا في التدقيق. يُفضّل تنزيل نسخة احتياطية أولًا.</p>`+page.rows.map((g,gi)=>{gi=(page.page-1)*page.size+gi;return `<div class="card" style="margin-bottom:1rem"><div class="toolbar"><b>مجموعة ${gi+1}: ${g.employees.length} نسخ</b><span class="badge red">سبب التكرار: ${esc(g.reasons.join(" + "))}</span><div class="spacer"></div><button class="btn danger" data-merge-dup="${gi}">دمج والإبقاء على الأكمل</button></div><div class="table-wrap"><table><thead><tr><th>يبقى؟</th><th>الرقم الوظيفي</th><th>الاسم</th><th>الهوية</th><th>الجوال</th><th>القسم</th><th>اكتمال البيانات</th></tr></thead><tbody>${g.employees.map(e=>`<tr><td>${sameId(e.id,g.keeper_id)?'<span class="badge gold">الأكمل — يبقى</span>':'<span class="badge red">تُدمج وتُحذف ناعمًا</span>'}</td><td>${esc(e.employee_no||"—")}</td><td>${esc(e.name_ar||"—")}</td><td dir="ltr">${esc(e.national_id||"—")}</td><td dir="ltr">${esc(e.mobile||"—")}</td><td>${esc(e.department||"—")}</td><td>${e.completeness} حقل</td></tr>`).join("")}</tbody></table></div></div>`}).join("")+pagerHtml("dup-groups",groups.length,10):`<div class="empty">${icon("check",18)} لا يوجد موظفون مكررون بالرقم الوظيفي أو الهوية أو الجوال</div>`;
 bindPagers(draw,$("#modalBody"));
 $$("[data-merge-dup]").forEach(b=>b.onclick=guardHandler(async()=>{const g=groups[Number(b.dataset.mergeDup)];if(!await confirmModal("دمج الموظفين المكررين","دمج "+g.employees.length+" نسخ والإبقاء على الأكمل؟\nالسجلات المرتبطة ستُنقل إليه والنسخ تُحذف حذفًا ناعمًا.","دمج الآن"))return;await withBusy(b,async()=>{
   if(apiMode()){const r=await api("mergeDuplicateEmployees",{ids:g.ids});toast("تم الدمج: أُبقي على سجل واحد وحُذفت "+r.merged+" نسخة ونُقل "+r.moved_records+" سجل مرتبط");dataStore.invalidate(EMPLOYEE_RELATED_COLLECTIONS);await refreshCollections(["employees"],{background:true})}
   else{const recs=g.ids.map(id=>(state.data.employees||[]).find(e=>e.id===id)).filter(Boolean).sort((a,b)=>empCompleteness(b)-empCompleteness(a));const keeper=recs[0];recs.slice(1).forEach(d=>{Object.keys(d).forEach(k=>{if((keeper[k]===""||keeper[k]==null)&&d[k]&&k!=="id")keeper[k]=d[k]});Object.values(state.data).forEach(rows=>{if(Array.isArray(rows))rows.forEach(r=>{if(sameId(r.employee_id,d.id))r.employee_id=keeper.id})})});dataStore.setRows("employees",(state.data.employees||[]).filter(e=>e.id===keeper.id||!g.ids.includes(e.id)));audit("دمج موظفين مكررين","ملفات العاملين",keeper.id,(recs.length-1)+" نسخة");saveDemo();toast("تم الدمج محليًا")}
   closeModal();render();
 })}));};
 draw();
 $("#modal").classList.remove("hidden");
}

export async function openProfile(id){
 let e=(state.data.employees||[]).find(x=>sameId(x.id,id));
 if(!e||!e.name_ar){const res=await dataStore.fetchPage("employees",{page:1,page_size:1,filters:{id}});e=res.rows[0]||e}
 if(!e)return;
 const related=["contracts","iqamas","work_permits","passports","gosi","medical","attendance","leaves","payroll","documents","evaluations","discipline","custody","employee_movements","employee_requests","mailbox"].filter(k=>canModule(k));
 $("#drawerTitle").textContent="ملف العامل";
 $("#drawerBody").innerHTML=`<div class="profile-head"><div class="avatar">${esc((e.name_ar||"ع").slice(0,1))}</div><div><h3 style="margin:0">${esc(e.name_ar)}</h3><span class="muted">${esc(e.job)} • ${esc(e.department)} • ${esc(e.employee_no)}</span><br><span class="badge">${esc(e.employment_status)}</span> <span class="badge gold">${esc(e.nationality)}</span></div></div>
 <div class="detail-grid" style="margin-top:1rem">${MODULES.employees.fields.map(f=>`<div class="detail"><span>${esc(f.label)}</span><b>${valueHtml("employees",f,e)}</b></div>`).join("")}</div>
 <div class="tabs">${related.map((k,i)=>`<button class="tab ${i===0?"active":""}" data-tab="${k}">${icon(MODULES[k].icon,16)} ${MODULES[k].title}</button>`).join("")}</div><div id="profileTab"></div>`;
 $("#drawer").classList.remove("hidden");
 let tabSeq=0;
 const show=async k=>{try{await showInner(k)}catch(err){console.error("profileTab",err);const t=$("#profileTab");if(t)t.innerHTML=`<div class="empty">${esc(err.message||"تعذر العرض")} <button class="btn small primary" id="profileTabRetry">إعادة المحاولة</button></div>`;const rb=$("#profileTabRetry");if(rb)rb.onclick=()=>show(k)}};
 const showInner=async k=>{const seq=++tabSeq;$$("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===k));
  $("#profileTab").innerHTML=loaderHtml();
  let res;
  try{res=await dataStore.fetchPage(k,{page:currentPage("profile-"+k,Number.MAX_SAFE_INTEGER),page_size:pageSize(),filters:{employee_id:id}})}
  catch(err){if(seq===tabSeq)$("#profileTab").innerHTML=`<div class="empty">${esc(err.message||"تعذر التحميل")} <button class="btn small primary" id="profileTabRetry">إعادة المحاولة</button></div>`;const rb=$("#profileTabRetry");if(rb)rb.onclick=()=>show(k);return}
  if(seq!==tabSeq||res.stale)return;
  const rows=res.rows,cols=MODULES[k].fields.filter(f=>f.type!=="employee").slice(0,6);$("#profileTab").innerHTML=rows.length?`<div class="table-wrap"><table><thead><tr>${cols.map(f=>`<th>${esc(f.label)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(f=>`<td>${valueHtml(k,f,r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${pagerHtml("profile-"+k,res.total)}`:`<div class="empty">لا سجلات في ${MODULES[k].title}.</div>`;bindPagers(()=>show(k),$("#profileTab"))};
 $$("[data-tab]").forEach(b=>b.onclick=guardHandler(()=>show(b.dataset.tab)));if(related[0])show(related[0]);
}
