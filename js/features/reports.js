// التقارير والحاسبات.
import { state } from "../core/state.js?v=45";
import { canModule, canEdit } from "../core/permissions.js?v=45";
import { getSetting } from "../domain/settings.js?v=45";
import { saveRow } from "../core/repository.js?v=45";
import { ensureCollections, dataStore } from "../core/data-store.js?v=45";
import { sameId } from "../core/validation.js?v=45";
import { $, $$, esc, uid, today, fmtMoney } from "../ui/dom.js?v=45";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=45";
import { goTo } from "../app/router.js?v=45";
import { icon } from "../ui/icons.js?v=45";

export async function renderReports(){
 const emps=await dataStore.fetchLookup("employees",["name_ar","hire_date","basic_salary","housing","transport","other_allowances"]).catch(()=>state.data.employees||[]);
 state.data.employees=emps;
 $("#content").innerHTML=`<div class="grid two">
 <div class="card"><h3>تقارير جاهزة</h3><div class="report-list">
 ${[["employees","كشف العاملين"],["contracts","العقود وحالة قوى"],["iqamas","الإقامات القريبة من الانتهاء"],["work_permits","رخص العمل والمقابل المالي"],["gosi","التأمينات الاجتماعية"],["medical","التأمين الطبي والمعالون"],["attendance","الحضور والغياب"],["leaves","الإجازات"],["payroll","مسير الرواتب وحماية الأجور"],["alerts","كل التنبيهات"],["audit","سجل التدقيق"]].filter(x=>canModule(x[0])||x[0]==="audit"&&state.user.role==="admin").map(x=>`<button class="btn report-btn" data-report="${x[0]}"><span>${x[1]}</span><span>CSV / طباعة ${icon("back",15)}</span></button>`).join("")}
 </div><p class="muted">التصدير متاح لمن له صلاحية تعديل القسم فقط، وراجع البيانات الحساسة قبل مشاركتها.</p></div>
 <div class="grid">
  <div class="card"><h3>حاسبة التأمينات GOSI</h3><div class="form-grid"><label>أجر الاشتراك<input id="gosiWage" type="number" min="0" value="10000"></label><label>الجنسية<select id="gosiType"><option value="saudi">سعودي</option><option value="non">غير سعودي</option></select></label></div><div id="gosiResult" class="calc-result"></div><p class="muted">النسب من الإعدادات وبتاريخ سريان، وراجع GOSI قبل الاعتماد النهائي.</p></div>
  <div class="card"><h3>حاسبة مكافأة نهاية الخدمة</h3><div class="form-grid"><label>العامل<select id="eosbEmp">${emps.map(e=>`<option value="${esc(e.id)}">${esc(e.name_ar)}</option>`).join("")}</select></label><label>سبب الانتهاء<select id="eosbReason"><option value="termination">انتهاء/فسخ من المنشأة</option><option value="resignation">استقالة</option></select></label><label>آخر يوم عمل<input id="eosbDate" type="date" value="${today()}"></label></div><button class="btn primary" id="eosbCalc" style="margin-top:1rem">احسب واحفظ مسودة</button><div id="eosbResult" class="calc-result">اختر العامل ثم احسب.</div></div>
  <div class="card"><h3>حاسبة الإضافي</h3><div class="form-grid"><label>الراتب الشهري<input id="otSalary" type="number" min="0" value="8000"></label><label>ساعات الإضافي<input id="otHours" type="number" min="0" value="10"></label><label>المعامل<input id="otMult" type="number" min="0" step="0.1" value="${getSetting("overtime_multiplier",1.5)}"></label></div><div id="otResult" class="calc-result"></div></div>
 </div></div>`;
 $$("[data-report]").forEach(b=>b.onclick=()=>{goTo(b.dataset.report);setTimeout(()=>toast("استخدم تصدير CSV أو زر الطباعة أعلى الصفحة"),100)});
 const calcGosi=()=>{const w=Math.min(Number($("#gosiWage").value||0),45000),saudi=$("#gosiType").value==="saudi",emp=saudi?w*getSetting("gosi_saudi_employee_rate",9.75)/100:0,er=w*(saudi?getSetting("gosi_saudi_employer_rate",11.75):getSetting("gosi_non_saudi_employer_rate",2))/100;$("#gosiResult").innerHTML=`حصة العامل <b>${fmtMoney(emp)}</b><br>حصة المنشأة <b>${fmtMoney(er)}</b><br>الإجمالي ${fmtMoney(emp+er)}`};
 $("#gosiWage").oninput=calcGosi;$("#gosiType").onchange=calcGosi;calcGosi();
 const calcOt=()=>{const amt=Number($("#otSalary").value||0)/240*Number($("#otMult").value||1.5)*Number($("#otHours").value||0);$("#otResult").innerHTML=`قيمة الإضافي <b>${fmtMoney(amt)}</b>`};
 ["otSalary","otHours","otMult"].forEach(id=>$("#"+id).oninput=calcOt);calcOt();
 $("#eosbCalc").onclick=guardHandler(()=>withBusy($("#eosbCalc"),async()=>{const e=emps.find(x=>sameId(x.id,$("#eosbEmp").value));if(!e)return;const years=Math.max(0,(new Date($("#eosbDate").value)-new Date(e.hire_date))/(365.25*86400000)),wage=Number(e.basic_salary||0)+Number(e.housing||0)+Number(e.transport||0)+Number(e.other_allowances||0);let award=(Math.min(years,5)*wage/2+Math.max(years-5,0)*wage);if($("#eosbReason").value==="resignation")award*=years<2?0:years<5?1/3:years<10?2/3:1;$("#eosbResult").innerHTML=`سنوات الخدمة <b>${years.toFixed(2)}</b><br>آخر أجر ${fmtMoney(wage)}<br>المكافأة التقديرية <b>${fmtMoney(award)}</b>`;if(canEdit("eosb")&&canModule("eosb")){await ensureCollections(["eosb"],{background:true});await saveRow("eosb",{id:uid("eosb"),employee_id:e.id,termination_type:$("#eosbReason").value==="resignation"?"استقالة":"انتهاء عقد",last_working_day:$("#eosbDate").value,service_years:years.toFixed(2),last_wage:wage,eosb_amount:Math.round(award),leave_balance_amount:0,other_dues:0,deductions:0,net_amount:Math.round(award),paid_at:"",status:"مسودة"},false)}}));
}
