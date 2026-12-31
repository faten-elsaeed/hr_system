/* نماذج الإدخال والنوافذ المنبثقة والتأكيد — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
function fieldInput(f,row){
 const v=row?.[f.key]??(f.key==="status"?"نشط":f.type==="date"?today():"");
 if(f.type==="employee")return `<select name="${f.key}"><option value="">اختر العامل</option>${(state.data.employees||[]).map(e=>`<option value="${esc(e.id)}" ${v===e.id?"selected":""}>${esc(e.name_ar)} - ${esc(e.employee_no)}</option>`).join("")}</select>`;
 if(f.type==="select")return `<select name="${f.key}">${(f.options||[]).map(o=>`<option ${String(v)===o?"selected":""}>${esc(o)}</option>`).join("")}</select>`;
 if(f.type==="textarea")return `<textarea name="${f.key}">${esc(v)}</textarea>`;
 const type=f.type==="money"?"number":f.type;
 return `<input name="${f.key}" type="${type}" ${f.type==="money"?'step="0.01" min="0"':""} value="${esc(v)}">`;
}
function openForm(key,row){
 const m=MODULES[key];$("#modalTitle").textContent=(row?"تعديل ":"إضافة ")+m.title;
 $("#modalBody").innerHTML=`<form id="crudForm"><div class="form-grid">${m.fields.map(f=>`<label>${esc(f.label)}${fieldInput(f,row)}</label>`).join("")}</div>
 ${key==="users"?`<p class="muted">كلمة المرور لا تُحفظ هنا. الحد الأدنى 6 حروف، وينشئ المدير المستخدم أو يعيد تعيين كلمة المرور، وتُحفظ مجزأة فقط.</p>`:""}
 <div class="form-actions"><button class="btn primary" type="submit">حفظ</button><button class="btn" type="button" id="cancelForm">إلغاء</button></div></form>`;
 $("#modal").classList.remove("hidden");$("#cancelForm").onclick=closeModal;
 $("#crudForm").onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.target),obj={...(row||{}),id:row?.id||uid(key.slice(0,3))};m.fields.forEach(f=>{let v=fd.get(f.key);if(f.type==="money"||f.type==="number")v=Number(v||0);obj[f.key]=v});
 if(key==="payroll"){obj.gross=Number(obj.basic||0)+Number(obj.housing||0)+Number(obj.transport||0)+Number(obj.other_allowances||0)+Number(obj.overtime_amount||0)+Number(obj.bonus||0);obj.net=obj.gross-Number(obj.absence_deduction||0)-Number(obj.gosi_employee||0)-Number(obj.loan_deduction||0)-Number(obj.other_deductions||0)}
 if(key==="leaves"&&obj.start_date&&obj.end_date)obj.days=Math.max(1,Math.round((new Date(obj.end_date)-new Date(obj.start_date))/86400000)+1);
 await saveRow(key,obj,true);closeModal();render()};
}
function closeModal(){$("#modal").classList.add("hidden")}
function confirmModal(title,msg,okText="تأكيد"){return new Promise(res=>{const o=document.createElement("div");o.className="modal";o.id="confirmModal";o.style.zIndex=9999;o.innerHTML=`<div class="modal-card" role="dialog" aria-modal="true"><div class="modal-head"><h3>${esc(title)}</h3></div><div class="modal-body"><p style="white-space:pre-line">${esc(msg)}</p><div class="toolbar" style="justify-content:flex-start;gap:.5rem"><button class="btn danger" id="confirmYes">${esc(okText)}</button><button class="btn" id="confirmNo">إلغاء</button></div></div></div>`;document.body.appendChild(o);const done=v=>{o.remove();res(v)};o.querySelector("#confirmYes").onclick=()=>done(true);o.querySelector("#confirmNo").onclick=()=>done(false);o.onclick=e=>{if(e.target===o)done(false)};o.querySelector("#confirmYes").focus()})}
function promptModal(title,msg,def="",type="text"){return new Promise(res=>{const o=document.createElement("div");o.className="modal";o.style.zIndex=10000;o.innerHTML=`<div class="modal-card" role="dialog" aria-modal="true"><div class="modal-head"><h3>${esc(title)}</h3></div><div class="modal-body"><p style="white-space:pre-line">${esc(msg)}</p><input id="promptInput" type="${type}" dir="${type==="password"?"ltr":"auto"}" value="${esc(def)}" style="width:100%;padding:.6rem;margin:.5rem 0"><div class="toolbar" style="gap:.5rem"><button class="btn primary" id="promptYes">تأكيد</button><button class="btn" id="promptNo">إلغاء</button></div></div></div>`;document.body.appendChild(o);const inp=o.querySelector("#promptInput");const done=v=>{o.remove();res(v)};o.querySelector("#promptYes").onclick=()=>done(inp.value);o.querySelector("#promptNo").onclick=()=>done(null);o.onclick=e=>{if(e.target===o)done(null)};inp.onkeydown=e=>{if(e.key==="Enter")done(inp.value);if(e.key==="Escape")done(null)};inp.focus();inp.select()})}
async function copyText(t){try{await navigator.clipboard.writeText(t);return true}catch(e){const ta=document.createElement("textarea");ta.value=t;ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();let ok=false;try{ok=document.execCommand("copy")}catch(_){}ta.remove();return ok}}


// ===== منع تكرار الموظفين وكشف/دمج المكرر =====
