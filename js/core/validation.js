// تحقق وتطبيع نقي (بدون DOM أو شبكة) — قابل للاختبار في Node.
// تطبيع الجوال موحّد هنا بعد اختبارات توصيف: كل صيغة كانت مقبولة في أي مكان
// (waDigits / إرسال بيانات الموظف / حفظ رقم الشركة / كشف التكرار) تظل مقبولة،
// وبعض الصيغ الصحيحة التي كان يرفضها موضع واحد (00966 والأرقام العربية في رقم
// الشركة) أصبحت مقبولة في كل المواضع.

export const arabicDigitsToLatin = v =>
  String(v ?? "")
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));

// جوال سعودي: يقبل +9665xxxxxxxx / 009665xxxxxxxx / 9665xxxxxxxx / 05xxxxxxxx / 5xxxxxxxx
// مع مسافات وشرطات وأقواس وأرقام عربية. يرجع null لغير الصالح.
export function normalizeSaudiMobile(v) {
  const digits = arabicDigitsToLatin(v).replace(/\D/g, "");
  const m = digits.match(/^(?:00966|966|0)?(5\d{8})$/);
  if (!m) return null;
  return { local: "0" + m[1], intl: "+966" + m[1], digits966: "966" + m[1] };
}

// مفتاح مقارنة الموظفين المكررين (نفس سلوك normEmpKey السابق حرفيًا لغير السعودي).
export function normalizeEmployeeKey(field, v) {
  let s = arabicDigitsToLatin(v).trim().toLowerCase().replace(/[\s\-()]/g, "");
  if (!s) return "";
  if (field === "mobile") {
    const saudi = normalizeSaudiMobile(v);
    if (saudi) return saudi.local;
    s = s.replace(/^\+/, "");
  }
  if (field === "national_id" || field === "employee_no") s = s.replace(/[^0-9a-z]/g, "");
  return s;
}

export const EMP_DUP_FIELDS = [["employee_no", "الرقم الوظيفي"], ["national_id", "رقم الهوية/الإقامة"], ["mobile", "رقم الجوال"]];

export function findDuplicateEmployee(obj, pool) {
  const others = (pool || []).filter(e => String(e.id) !== String(obj.id || ""));
  for (const [f, label] of EMP_DUP_FIELDS) {
    const k = normalizeEmployeeKey(f, obj[f]);
    if (!k) continue;
    const hit = others.find(e => normalizeEmployeeKey(f, e[f]) === k);
    if (hit) return { field: f, label, hit };
  }
  return null;
}

export function assertNoDuplicateEmployee(obj, pool) {
  const d = findDuplicateEmployee(obj, pool);
  if (d) throw new Error(d.label + " مكرر: مسجل بالفعل للموظف «" + (d.hit.name_ar || "") + "»" + (d.hit.employee_no ? " (الرقم الوظيفي " + d.hit.employee_no + ")" : "") + " — عدّل السجل الموجود بدل إنشاء نسخة جديدة");
}

// تطبيع معرّف الدخول (اسم مستخدم/هوية/جوال) في الوضع التجريبي — نفس السابق حرفيًا.
export const normalizeLoginId = s =>
  arabicDigitsToLatin(s).replace(/[^0-9a-zA-Z_.-]/g, "").replace(/^(?:\+?966|00966)/, "0");

// مقارنة معرّفات بنوع موحّد: السيرفر قد يرجع id رقمًا والواجهة نصًا.
export const sameId = (a, b) => String(a ?? "") === String(b ?? "");

// رابط https فقط: يرجع href المطبّع أو "" لأي شيء آخر (javascript: وغيره).
export function httpsUrl(v) {
  try {
    const parsed = new URL(String(v || ""));
    return parsed.protocol === "https:" ? parsed.href : "";
  } catch (e) {
    return "";
  }
}

export function mustChangeFlag(v) {
  return v === true || ["نعم", "true", "1", "yes"].includes(String(v == null ? "" : v).trim().toLowerCase());
}

// الحقول الجوهرية المطلوبة في نماذج الإدخال. employee_id مطلوب فقط حيث
// السجل بطبيعته لموظف بعينه؛ مهام/مستندات/تنبيهات/سجلات واتساب عامة
// قد تكون بلا موظف فلا تُمنع.
const EMPLOYEE_REQUIRED_MODULES = new Set([
  "dependents", "contracts", "iqamas", "work_permits", "passports", "gosi",
  "medical", "attendance", "leaves", "overtime", "payroll", "loans", "eosb",
  "discipline", "evaluations", "employee_requests", "custody", "employee_movements"
]);
export function isRequiredField(moduleKey, field) {
  if (moduleKey === "employees" && field.key === "name_ar") return true;
  if (moduleKey === "settings" && field.key === "key") return true;
  if (moduleKey === "payroll" && field.key === "period") return true;
  if (field.type === "employee" && EMPLOYEE_REQUIRED_MODULES.has(moduleKey)) return true;
  return false;
}

// حقول يجوز فيها السالب كتصحيح مشروع (خصم بالسالب = إضافة، رصيد مكشوف...).
const NEGATIVE_ALLOWED = {
  payroll: ["other_deductions", "bonus", "absence_deduction", "overtime_amount"],
  eosb: ["deductions", "net_amount", "leave_balance_amount", "other_dues"],
  loans: ["balance"],
  gosi: ["employee_share", "employer_share"],
  leaves: ["balance_before"],
  overtime: ["amount"],
  discipline: ["deduction_amount"]
};
// صيغة الفترة تُفرض فقط حيث مؤكدة ومستخدمة حسابيًا: مسير الرواتب
// وبداية خصم السلفة. تقييمات/GOSI/نطاقات قد تحمل سنة أو ربعًا في بيانات قائمة.
const PERIOD_FIELDS = { payroll: ["period"], loans: ["start_period"] };
const DATE_PAIRS = [["start_date", "end_date"], ["issue_date", "expiry_date"], ["issued_at", "return_due"], ["issued_at", "returned_at"]];
export const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const isEmpty = v => v === "" || v == null || String(v).trim() === "";
const unchanged = (obj, original, key) =>
  Boolean(original) && String(obj[key] ?? "") === String(original[key] ?? "");

// تحقق قبل الحفظ: يرمي Error برسالة عربية عند أول مخالفة جديدة، ويرجع
// قائمة تحذيرات لبيانات قائمة مخالفة لم تتغير في هذا التحرير (لا تمنع الحفظ).
// original هو السجل قبل التحرير إن وجد.
export function validateRow(moduleKey, obj, fields = [], original = null) {
  const warnings = [];
  const labelOf = k => (fields.find(f => f.key === k) || {}).label || k;
  for (const f of fields) {
    const v = obj[f.key];
    if (isRequiredField(moduleKey, f) && isEmpty(v) && !unchanged(obj, original, f.key)) {
      throw new Error("حقل «" + f.label + "» مطلوب");
    }
    if ((f.type === "money" || f.type === "number") && v !== "" && v != null) {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Error("حقل «" + f.label + "» يجب أن يكون رقمًا");
      const negativeAllowed = (NEGATIVE_ALLOWED[moduleKey] || []).includes(f.key);
      if (n < 0 && !negativeAllowed && !unchanged(obj, original, f.key)) {
        throw new Error("حقل «" + f.label + "» لا يقبل قيمة سالبة");
      }
    }
    if (f.key === "iban_last4" && v != null && String(v).trim() !== "" && String(v).trim().length > 4
        && !unchanged(obj, original, f.key)) {
      throw new Error("حقل «" + f.label + "» يقبل آخر 4 أرقام فقط من الآيبان");
    }
  }
  if (moduleKey === "mailbox") {
    if (!String(obj.subject || "").trim() && !unchanged(obj, original, "subject")) throw new Error("موضوع الرسالة مطلوب");
    if (!String(obj.body || "").trim() && !unchanged(obj, original, "body")) throw new Error("نص الرسالة مطلوب");
    if (obj.recipient_type === "employee" && !obj.employee_id && !unchanged(obj, original, "employee_id")) {
      throw new Error("اختر الموظف المستلم");
    }
    if (obj.attachment_url && !httpsUrl(obj.attachment_url) && !unchanged(obj, original, "attachment_url")) {
      throw new Error("رابط المرفق يجب أن يبدأ بـ https://");
    }
  }
  for (const k of PERIOD_FIELDS[moduleKey] || []) {
    const v = String(obj[k] || "").trim();
    if (v && !PERIOD_RE.test(v) && !unchanged(obj, original, k)) {
      throw new Error("حقل «" + labelOf(k) + "» بصيغة YYYY-MM مثل 2026-12");
    }
  }
  for (const [a, b] of DATE_PAIRS) {
    const va = String(obj[a] || "").slice(0, 10), vb = String(obj[b] || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(va) && /^\d{4}-\d{2}-\d{2}$/.test(vb) && vb < va) {
      const msg = "«" + labelOf(b) + "» لا يمكن أن يكون قبل «" + labelOf(a) + "»";
      // مخالفة قديمة لم يمسّها هذا التحرير: تحذير لا منع.
      if (original && unchanged(obj, original, a) && unchanged(obj, original, b)) warnings.push(msg);
      else throw new Error(msg);
    }
  }
  return warnings;
}
