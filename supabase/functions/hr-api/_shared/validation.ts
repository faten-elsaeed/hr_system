// تحقق منطقي نقي من القيم (أرقام/تواريخ/حمولات طلبات) — بلا قاعدة
// بيانات حتى يُختبر وحده. وُضع بعد اختبار شامل 2027-01-01 وجد قيمًا
// سالبة ودرجات فوق الحد وتواريخ معكوسة تُقبل بصمت.
import type { Row } from "./permissions.ts";

const num = (v: unknown): number | null =>
  v === "" || v === null || v === undefined ? null : Number(v);

// حقول لا تقبل السالب في كل قسم (مبالغ/ساعات/أعداد).
const NON_NEGATIVE: Record<string, [string, string][]> = {
  employees: [["basic_salary", "الراتب الأساسي"], ["housing", "بدل السكن"],
    ["transport", "بدل النقل"], ["other_allowances", "البدلات الأخرى"]],
  contracts: [["basic_salary", "الراتب الأساسي"], ["housing", "بدل السكن"],
    ["transport", "بدل النقل"], ["probation_days", "أيام التجربة"]],
  overtime: [["hours", "ساعات العمل الإضافي"], ["amount", "مبلغ العمل الإضافي"],
    ["rate_multiplier", "معامل الأجر"]],
  attendance: [["late_minutes", "دقائق التأخير"],
    ["overtime_minutes", "دقائق العمل الإضافي"]],
  payroll: [["basic", "الأساسي"], ["housing", "بدل السكن"],
    ["transport", "بدل النقل"], ["other_allowances", "البدلات"],
    ["overtime_amount", "مبلغ الإضافي"], ["bonus", "المكافأة"],
    ["absence_deduction", "خصم الغياب"], ["gosi_employee", "تأمينات العامل"],
    ["loan_deduction", "خصم السلفة"], ["other_deductions", "الخصومات الأخرى"],
    ["gross", "الإجمالي"], ["net", "الصافي"]],
  loans: [["principal", "مبلغ السلفة"], ["installment", "القسط الشهري"],
    ["balance", "المتبقي من السلفة"]],
  eosb: [["service_years", "سنوات الخدمة"], ["last_wage", "آخر أجر"],
    ["eosb_amount", "مكافأة نهاية الخدمة"],
    ["leave_balance_amount", "بدل الإجازات"], ["other_dues", "المستحقات الأخرى"],
    ["deductions", "الخصومات"], ["net_amount", "الصافي"]],
  discipline: [["deduction_amount", "مبلغ الخصم"]],
  custody: [["value", "قيمة العهدة"]],
  medical: [["premium", "قسط التأمين"], ["dependents_count", "عدد المعالين"]],
  work_permits: [["fee", "رسوم الرخصة"],
    ["financial_compensation", "المقابل المالي"]],
  gosi: [["contribution_wage", "أجر الاشتراك"],
    ["employee_share", "حصة العامل"], ["employer_share", "حصة المنشأة"]],
  gov_tasks: [["cost_estimate", "التكلفة المتوقعة"],
    ["actual_cost", "التكلفة الفعلية"]],
  leaves: [["days", "أيام الإجازة"], ["balance_before", "الرصيد قبل الإجازة"]],
};

// أزواج تاريخ بداية/نهاية لا تنعكس.
const DATE_PAIRS: Record<string, [string, string, string]> = {
  contracts: ["start_date", "end_date", "تاريخ نهاية العقد قبل بدايته"],
  iqamas: ["issue_date", "expiry_date", "تاريخ انتهاء الإقامة قبل إصدارها"],
  work_permits: ["issue_date", "expiry_date", "تاريخ انتهاء الرخصة قبل إصدارها"],
  passports: ["issue_date", "expiry_date", "تاريخ انتهاء الجواز قبل إصداره"],
  medical: ["start_date", "end_date", "تاريخ نهاية التأمين قبل بدايته"],
  documents: ["issue_date", "expiry_date", "تاريخ انتهاء المستند قبل إصداره"],
  leaves: ["start_date", "end_date", "تاريخ نهاية الإجازة قبل بدايتها"],
  custody: ["issued_at", "return_due", "موعد إرجاع العهدة قبل تسليمها"],
};

export function validateRowValues(collection: string, row: Row): void {
  for (const [key, label] of NON_NEGATIVE[collection] || []) {
    const v = num(row[key]);
    if (v !== null && (!Number.isFinite(v) || v < 0)) {
      throw new Error(`${label} يجب أن يكون رقمًا غير سالب`);
    }
  }
  const pair = DATE_PAIRS[collection];
  if (pair && row[pair[0]] && row[pair[1]] &&
      String(row[pair[0]]).slice(0, 10) > String(row[pair[1]]).slice(0, 10)) {
    throw new Error(pair[2]);
  }
  if (collection === "evaluations") {
    const score = num(row.score);
    if (score !== null && (score < 0 || score > 100)) {
      throw new Error("درجة التقييم يجب أن تكون بين 0 و100");
    }
  }
  if (collection === "leaves") {
    const ratio = num(row.paid_ratio);
    if (ratio !== null && (ratio < 0 || ratio > 100)) {
      throw new Error("نسبة أجر الإجازة يجب أن تكون بين 0 و100");
    }
  }
  if (collection === "nitaqat") {
    const total = num(row.total_employees), saudi = num(row.saudi_employees);
    if ((total !== null && total < 0) || (saudi !== null && saudi < 0)) {
      throw new Error("أعداد العاملين في نطاقات لا تكون سالبة");
    }
    if (total !== null && saudi !== null && saudi > total) {
      throw new Error("عدد السعوديين في نطاقات أكبر من إجمالي العاملين");
    }
    for (const key of ["saudization_rate", "target_rate"]) {
      const v = num(row[key]);
      if (v !== null && (v < 0 || v > 100)) {
        throw new Error("نسبة السعودة يجب أن تكون بين 0 و100");
      }
    }
  }
  if (collection === "loans") {
    const principal = num(row.principal), installment = num(row.installment),
      balance = num(row.balance);
    if (principal !== null && principal <= 0) {
      throw new Error("مبلغ السلفة يجب أن يكون موجبًا");
    }
    if (installment !== null && installment <= 0) {
      throw new Error("القسط الشهري للسلفة يجب أن يكون موجبًا");
    }
    if (principal !== null && installment !== null && installment > principal) {
      throw new Error("القسط الشهري أكبر من مبلغ السلفة نفسه");
    }
    if (principal !== null && balance !== null && balance > principal) {
      throw new Error("المتبقي من السلفة أكبر من مبلغها الأصلي");
    }
  }
  if (collection === "payroll" && row.period &&
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(row.period))) {
    throw new Error("شهر المسير بصيغة YYYY-MM");
  }
  if (collection === "attendance" && row.check_in && row.check_out &&
      String(row.check_in).slice(0, 5) >= String(row.check_out).slice(0, 5)) {
    throw new Error("وقت الانصراف يجب أن يكون بعد وقت الحضور");
  }
}

// حمولة طلب الموظف حسب نوعه: تواريخ ومبالغ منطقية قبل توليد الاعتمادات.
export function validateRequestPayload(type: string, payload: unknown): void {
  const p = (payload && typeof payload === "object" ? payload : {}) as Row;
  if (type === "إجازة") {
    if (p.start_date && p.end_date &&
        String(p.start_date).slice(0, 10) > String(p.end_date).slice(0, 10)) {
      throw new Error("تاريخ نهاية الإجازة قبل بدايتها");
    }
    const days = num(p.days);
    if (days !== null && days <= 0) {
      throw new Error("أيام الإجازة يجب أن تكون موجبة");
    }
  }
  if (type === "سلفة") {
    const amount = num(p.amount), installment = num(p.installment);
    if (amount !== null && amount <= 0) {
      throw new Error("مبلغ السلفة المطلوب يجب أن يكون موجبًا");
    }
    if (installment !== null && installment <= 0) {
      throw new Error("قسط السلفة المطلوب يجب أن يكون موجبًا");
    }
    if (amount !== null && installment !== null && installment > amount) {
      throw new Error("قسط السلفة أكبر من مبلغها المطلوب");
    }
  }
}
