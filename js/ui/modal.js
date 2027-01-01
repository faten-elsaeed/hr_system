// نماذج الإدخال والنوافذ المنبثقة والتأكيد.
import { MODULES } from "../domain/modules-registry.js?v=52";
import { state } from "../core/state.js?v=52";
import { canEdit } from "../core/permissions.js?v=52";
import { saveRow } from "../core/repository.js?v=52";
import { isRequiredField, sameId } from "../core/validation.js?v=52";
import { $, esc, uid, today } from "./dom.js?v=52";
import { toast, withBusy } from "./toast.js?v=52";
import { errorMessage } from "../core/errors.js?v=52";
import { dataStore } from "../core/data-store.js?v=52";

// حقل إدخال واحد: required للحقول الجوهرية، maxlength لآخر 4 آيبان،
// وقيمة select غير موجودة في الخيارات تُحفظ كخيار محدد بدل تغييرها صامتًا.
// سجل قائم قيمته الجوهرية فارغة أصلًا لا يأخذ required: تحرير حقل آخر
// لا يُمنع في المتصفح، وvalidateRow يحكم (يمر القديم غير المتغير ويمنع
// إنشاء/إفراغ جديد). النموذج نفسه novalidate للسبب نفسه.
export function fieldInput(moduleKey, f, row) {
  const v = row?.[f.key] ?? (f.key === "status" ? "نشط" : f.type === "date" ? today() : "");
  const legacyEmpty = Boolean(row) && String(v ?? "").trim() === "";
  const required = isRequiredField(moduleKey, f) && !legacyEmpty ? " required" : "";
  if (f.type === "employee") {
    const emps = state.data.employees || [];
    const unknown = v && !emps.some(e => sameId(e.id, v)) ? `<option value="${esc(v)}" selected>${esc(v)}</option>` : "";
    return `<select name="${f.key}"${required}><option value="">اختر العامل</option>${unknown}${emps.map(e => `<option value="${esc(e.id)}" ${sameId(v, e.id) ? "selected" : ""}>${esc(e.name_ar)} - ${esc(e.employee_no)}</option>`).join("")}</select>`;
  }
  if (f.type === "branch") {
    const branches = state.data.branches || [];
    // فرع نصي قديم بلا معرف: يُعرض كما هو ولا يُحفظ كمعرف.
    const legacy = !v && row?.branch ? `<option value="" selected>الفرع الحالي (نص قديم): ${esc(row.branch)} — اختر فرعًا لربطه</option>` : "";
    const unknown = v && !branches.some(b => sameId(b.id, v)) ? `<option value="${esc(v)}" selected>${esc(v)}</option>` : "";
    return `<select name="${f.key}"${required}>${legacy || '<option value="">اختر الفرع</option>'}${unknown}${branches.map(b => `<option value="${esc(b.id)}" ${sameId(v, b.id) ? "selected" : ""}>${esc(b.name)}${b.city ? " - " + esc(b.city) : ""}</option>`).join("")}</select>`;
  }
  if (f.type === "select") {
    const opts = f.options || [];
    const unknown = v && !opts.includes(String(v)) ? `<option selected>${esc(v)}</option>` : "";
    return `<select name="${f.key}"${required}>${unknown}${opts.map(o => `<option ${String(v) === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  }
  if (f.type === "textarea") return `<textarea name="${f.key}"${required}>${esc(v)}</textarea>`;
  const type = f.type === "money" ? "number" : f.type;
  // بلا min=0: السالب التصحيحي/القديم يمر من النموذج ويحكم عليه validateRow.
  const attrs = (f.type === "money" ? ' step="0.01"' : f.type === "number" ? ' step="any"' : "")
    + (f.key === "iban_last4" ? ' maxlength="4" inputmode="numeric"' : "")
    + (f.key === "period" || f.key === "start_period" ? ' placeholder="YYYY-MM"' : "");
  return `<input name="${f.key}" type="${type}"${attrs}${required} value="${esc(v)}">`;
}

export async function openForm(key, row, onDone) {
  if (!canEdit(key)) { toast("صلاحيتك في هذا القسم للعرض فقط"); return; }
  // قائمة اختيار الموظف خفيفة الحقول وتُجلب عند فتح النموذج فقط.
  if (MODULES[key]?.fields?.some(f => f.type === "employee")) {
    try { state.data.employees = await dataStore.fetchLookup("employees", ["name_ar", "employee_no"]); } catch (e) { /* يبقى ما هو محمّل */ }
  }
  if (MODULES[key]?.fields?.some(f => f.type === "branch")) {
    try { state.data.branches = await dataStore.fetchLookup("branches", ["name", "city"]); } catch (e) { /* يبقى ما هو محمّل */ }
  }
  const m = MODULES[key];
  $("#modalTitle").textContent = (row ? "تعديل " : "إضافة ") + m.title;
  $("#modalBody").innerHTML = `<form id="crudForm" novalidate><div class="form-grid">${m.fields.map(f => `<label>${esc(f.label)}${fieldInput(key, f, row)}</label>`).join("")}</div>
 ${key === "users" ? `<p class="muted">كلمة المرور لا تُحفظ هنا. الحد الأدنى 6 حروف، وينشئ المدير المستخدم أو يعيد تعيين كلمة المرور، وتُحفظ مجزأة فقط.</p>` : ""}
 <div class="form-actions"><button class="btn primary" type="submit">حفظ</button><button class="btn" type="button" id="cancelForm">إلغاء</button></div></form>`;
  $("#modal").classList.remove("hidden");
  $("#cancelForm").onclick = closeModal;
  $("#crudForm").onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    await withBusy(btn, async () => {
      try {
        const fd = new FormData(e.target), obj = { ...(row || {}), id: row?.id || uid(key.slice(0, 3)) };
        m.fields.forEach(f => { let v = fd.get(f.key); if (f.type === "money" || f.type === "number") v = Number(v || 0); obj[f.key] = v; });
        if (key === "payroll") { obj.gross = Number(obj.basic || 0) + Number(obj.housing || 0) + Number(obj.transport || 0) + Number(obj.other_allowances || 0) + Number(obj.overtime_amount || 0) + Number(obj.bonus || 0); obj.net = obj.gross - Number(obj.absence_deduction || 0) - Number(obj.gosi_employee || 0) - Number(obj.loan_deduction || 0) - Number(obj.other_deductions || 0); }
        if (key === "leaves" && obj.start_date && obj.end_date) obj.days = Math.max(1, Math.round((new Date(obj.end_date) - new Date(obj.start_date)) / 86400000) + 1);
        await saveRow(key, obj, true);
        closeModal();
        if (onDone) onDone();
      } catch (err) {
        toast(errorMessage(err));
      }
    });
  };
}

export function closeModal() { $("#modal").classList.add("hidden"); }

export function confirmModal(title,msg,okText="تأكيد"){return new Promise(res=>{const o=document.createElement("div");o.className="modal";o.id="confirmModal";o.style.zIndex=9999;o.innerHTML=`<div class="modal-card" role="dialog" aria-modal="true"><div class="modal-head"><h3>${esc(title)}</h3></div><div class="modal-body"><p style="white-space:pre-line">${esc(msg)}</p><div class="toolbar" style="justify-content:flex-start;gap:.5rem"><button class="btn danger" id="confirmYes">${esc(okText)}</button><button class="btn" id="confirmNo">إلغاء</button></div></div></div>`;document.body.appendChild(o);const done=v=>{o.remove();res(v)};o.querySelector("#confirmYes").onclick=()=>done(true);o.querySelector("#confirmNo").onclick=()=>done(false);o.onclick=e=>{if(e.target===o)done(false)};o.querySelector("#confirmYes").focus()})}
export function promptModal(title,msg,def="",type="text"){return new Promise(res=>{const o=document.createElement("div");o.className="modal";o.style.zIndex=10000;o.innerHTML=`<div class="modal-card" role="dialog" aria-modal="true"><div class="modal-head"><h3>${esc(title)}</h3></div><div class="modal-body"><p style="white-space:pre-line">${esc(msg)}</p><input id="promptInput" type="${type}" dir="${type==="password"?"ltr":"auto"}" value="${esc(def)}" style="width:100%;padding:.6rem;margin:.5rem 0"><div class="toolbar" style="gap:.5rem"><button class="btn primary" id="promptYes">تأكيد</button><button class="btn" id="promptNo">إلغاء</button></div></div></div>`;document.body.appendChild(o);const inp=o.querySelector("#promptInput");const done=v=>{o.remove();res(v)};o.querySelector("#promptYes").onclick=()=>done(inp.value);o.querySelector("#promptNo").onclick=()=>done(null);o.onclick=e=>{if(e.target===o)done(null)};inp.onkeydown=e=>{if(e.key==="Enter")done(inp.value);if(e.key==="Escape")done(null)};inp.focus();inp.select()})}
