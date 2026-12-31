/* توليد مسير الرواتب الشهري — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
async function generatePayroll(){
 const period=await promptModal("توليد مسير الرواتب","شهر المسير بصيغة YYYY-MM",today().slice(0,7));if(!period)return;
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)){toast("صيغة الشهر غير صحيحة، استخدم YYYY-MM");return}
 if((state.data.payroll||[]).some(r=>r.period===period)){toast("يوجد مسير لهذا الشهر، لن تتم إعادة توليده حتى لا تتكرر السجلات");return}
 for(const e of (state.data.employees||[]).filter(x=>x.employment_status==="نشط")){
  const ot=(state.data.overtime||[]).filter(x=>x.employee_id===e.id&&String(x.date).startsWith(period)&&x.status==="معتمد").reduce((s,x)=>s+Number(x.amount||0),0);
  const loan=(state.data.loans||[]).find(x=>x.employee_id===e.id&&x.status==="نشط"&&(!x.start_period||x.start_period<=period));const loanDeduction=loan?Math.min(Number(loan.installment||0),Math.max(Number(loan.balance||0),0)):0;
  const wage=Math.min(Number(e.basic_salary||0)+Number(e.housing||0),45000),gosi=e.is_saudi==="نعم"?Math.round(wage*setting("gosi_saudi_employee_rate",9.75)/100):0;
  const gross=Number(e.basic_salary||0)+Number(e.housing||0)+Number(e.transport||0)+Number(e.other_allowances||0)+ot;
  const deductions=gosi+loanDeduction;
  await saveRow("payroll",{id:uid("pay"),period,employee_id:e.id,basic:e.basic_salary,housing:e.housing,transport:e.transport,other_allowances:e.other_allowances,overtime_amount:ot,bonus:0,absence_deduction:0,gosi_employee:gosi,loan_deduction:loanDeduction,other_deductions:0,gross,net:gross-deductions,iban_last4:e.iban_last4,wps_status:"جاهز للرفع",status:"مسودة"},false);
 }
 toast("تم توليد مسير "+period);render();
}

