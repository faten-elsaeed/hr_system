// بنية ترجمة نظيفة قابلة للتوسع: قاموس مفاتيح للشل والعناصر المشتركة،
// وعناوين الأقسام والمجموعات، وتسميات الحقول تُشتق من مفتاح الحقل
// مع تجاوزات للمصطلحات الشائعة. البيانات نفسها لا تُترجم أبدًا.
import { storageGet, storageSet } from "./state.js?v=50";

const DICT = {
  appName: ["شؤون العاملين", "Human Resources"],
  company: ["مدارس أجيال الحديثة الأهلية في المدينة المنورة", "Ajyal Alhaditha Private Schools — Madinah"],
  menuSearch: ["بحث في القائمة", "Search menu"],
  noMenuMatch: ["لا توجد أقسام مطابقة للبحث", "No sections match your search"],
  logout: ["تسجيل الخروج", "Log out"],
  alerts: ["التنبيهات", "Alerts"],
  print: ["طباعة", "Print"],
  printShown: ["طباعة", "Print"],
  language: ["تغيير اللغة", "Switch language"],
  theme: ["الوضع الليلي / النهاري", "Dark / light mode"],
  contact: ["تواصل مع شؤون العاملين", "Contact HR"],
  notifications: ["الإشعارات", "Notifications"],
  mail: ["البريد الداخلي", "Internal mail"],
  loading: ["جارٍ التحميل", "Loading"],
  records: ["سجل", "records"],
  actions: ["إجراءات", "Actions"],
  add: ["إضافة", "Add"],
  edit: ["تعديل", "Edit"],
  delete: ["حذف", "Delete"],
  exportCsv: ["تصدير", "Export"],
  searchPlaceholder: ["بحث بالاسم أو الرقم أو أي معلومة…", "Search by name, number, or anything…"],
  allStatuses: ["كل الحالات", "All statuses"],
  noRecords: ["لا توجد سجلات مطابقة.", "No matching records."],
  sort: ["ترتيب", "Sort"],
  fullProfile: ["الملف الكامل", "Full profile"],
  retry: ["إعادة المحاولة", "Retry"],
  close: ["إغلاق", "Close"],
  menu: ["القائمة", "Menu"],
  demoMode: ["وضع تجريبي", "Demo mode"],
  systemName: ["نظام شؤون العاملين", "HR System"],
  pageSubDefault: ["بحث وإضافة وتعديل وتصدير وطباعة", "Search, add, edit, export and print"],
  printedShownNote: ["المعروض في الصفحة الحالية", "Shown on the current page"],
  contactTitle: ["التواصل مع شؤون العاملين", "Contact Human Resources"],
  contactEmpty: ["لم تُضبط بيانات تواصل شؤون العاملين بعد في إعدادات النظام.", "HR contact details are not set in system settings yet."],
  openAlerts: ["فتح قسم التنبيهات", "Open alerts section"],
  alertsSummary: ["تنبيه نشط يحتاج متابعة", "active alerts need follow-up"]
};

const MODULE_EN = {
  dashboard: "Dashboard", my_account: "My Portal", my_profile: "My Profile",
  my_attendance: "My Attendance", my_leaves: "My Leaves", my_loans: "My Loans",
  my_payslips: "My Payslips", my_custody: "My Custody", my_documents: "My Documents",
  my_warnings: "My Warnings", my_evaluations: "My Evaluations", my_requests: "My Requests",
  mailbox: "Internal Mail",
  employee_requests: "Employee Requests", employee_movements: "Employee Movements",
  custody: "Custody & Assets", employees: "Employee Files", dependents: "Dependents",
  contracts: "Contracts & Qiwa", iqamas: "Iqamas", work_permits: "Work Permits",
  passports: "Passports & Visas", gov_tasks: "Government Tasks", gosi: "Social Insurance (GOSI)",
  medical: "Medical Insurance", attendance: "Attendance", leaves: "Leaves",
  overtime: "Overtime", payroll: "Payroll & Wage Protection", loans: "Loans & Advances",
  eosb: "End of Service", discipline: "Discipline", evaluations: "Evaluation & Training",
  nitaqat: "Nitaqat & Saudization", documents: "Documents", alerts: "Alerts",
  whatsapp: "WhatsApp Services", reports: "Reports & Calculators",
  branches: "Branches & Locations", users: "System Admins & Permissions", audit: "Audit Log",
  settings: "Settings & Rules", about: "About the System"
};

const GROUP_EN = {
  "الرئيسية": "Main", "منصة الموظف": "Employee Portal", "العاملون": "Employees",
  "الحضور والوقت": "Attendance & Time", "الرواتب": "Payroll",
  "الوثائق والامتثال": "Documents & Compliance", "الأداء والانضباط": "Performance & Discipline",
  "طلبات الموظفين": "Employee Requests", "الإعدادات": "Settings",
  "إدارة النظام": "System Administration"
};

const ROLE_EN = { admin: "System Admin", hr: "HR", payroll: "Payroll", manager: "Department Manager", viewer: "Viewer", employee: "Employee" };

// تجاوزات تسميات حقول شائعة؛ الباقي يُشتق من المفتاح (snake_case → Title Case).
const FIELD_EN = {
  employee_id: "Employee", employee_no: "Employee No.", name_ar: "Name (Arabic)",
  name_en: "Name (English)", national_id: "National ID / Iqama", iqama_no: "Iqama No.",
  mobile: "Mobile", department: "Department", branch: "Branch", job: "Job Title",
  employment_status: "Employment Status", status: "Status", basic_salary: "Basic Salary",
  housing: "Housing Allowance", transport: "Transport Allowance", hire_date: "Hire Date",
  expiry_date: "Expiry Date", issue_date: "Issue Date", start_date: "Start Date",
  end_date: "End Date", created_at: "Created At", notes: "Notes", title: "Title",
  manager: "Direct Manager", nationality: "Nationality", gender: "Gender",
  birth_date: "Birth Date", passport_no: "Passport No.", email: "Email"
};

let current = storageGet("hr_lang") === "en" ? "en" : "ar";
export const lang = () => current;
export const isEn = () => current === "en";
export function t(key) {
  const pair = DICT[key];
  return pair ? pair[current === "en" ? 1 : 0] : key;
}
export function moduleTitle(key, fallback) {
  return current === "en" ? (MODULE_EN[key] || fallback || key) : (fallback || key);
}
export function groupName(group) {
  return current === "en" ? (GROUP_EN[group] || group) : group;
}
export function roleLabel(role, fallback) {
  return current === "en" ? (ROLE_EN[role] || fallback || role) : (fallback || role);
}
export function fieldLabel(field) {
  if (current !== "en") return field.label;
  if (FIELD_EN[field.key]) return FIELD_EN[field.key];
  return field.key.replace(/_id$/, "").split("_")
    .map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
export function setLang(next) {
  current = next === "en" ? "en" : "ar";
  storageSet("hr_lang", current);
  applyLang();
  return current;
}
export function applyLang() {
  if (typeof document === "undefined" || !document.documentElement || typeof document.querySelectorAll !== "function") return;
  document.documentElement.lang = current;
  document.documentElement.dir = current === "en" ? "ltr" : "rtl";
  document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-ph]").forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  document.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
  document.querySelectorAll("[data-i18n-title]").forEach(el => { el.title = t(el.dataset.i18nTitle); });
  const langBtn = document.querySelector("#langBtn span");
  if (langBtn) langBtn.textContent = current === "en" ? "عربي" : "EN";
  translateDocument();
}

// ── ترجمة الشاشات العميقة ──────────────────────────────────────────────
// قاموس عبارات الواجهة (مصدر عربي ← إنجليزي) في i18n-phrases.js يغطي كل
// نص واجهة في الكود (يحرسه tests/i18n-coverage.test.mjs). التطبيق على DOM:
// النص الأصلي يُحفظ ويُستعاد عند الرجوع للعربية، وقيم الخيارات لا تتغير
// أبدًا (تُثبَّت value قبل ترجمة نص العرض). البيانات المدخلة تبقى كما هي؛
// ما يُترجم هو نصوص الواجهة والخيارات الثابتة ورسائل الخادم المعروفة.
import { PHRASES } from "./i18n-phrases.js?v=50";

const PHRASE_KEYS = Object.keys(PHRASES).sort((a, b) => b.length - a.length);
const AR_RE = /[\u0600-\u06FF]/;

// أنماط رسائل ديناميكية (خادم/واجهة) فيها أرقام أو أسماء.
const PATTERNS = [
  [/^تم تصدير (\d+) سجل$/, "Exported $1 records"],
  [/^تم تنزيل النسخة الاحتياطية: (\d+) ورقة • (\d+) صف$/, "Backup downloaded: $1 sheets • $2 rows"],
  [/^(\d+) سجل$/, "$1 records"],
  [/^(\d+) تنبيه نشط يحتاج متابعة$/, "$1 active alerts need follow-up"],
  [/^أقرب (\d+) من (\d+)$/, "Nearest $1 of $2"],
  [/^الموظف غير معروف: (.+)$/, "Unknown employee: $1"],
  [/^يوجد عامل مسجل بنفس الهوية أو الجوال أو الرقم الوظيفي: (.+)$/, "An employee is already registered with the same ID, mobile, or employee number: $1"],
  [/^فشل إرسال ملخص الأخطاء اليومي: (.+)$/, "Failed to send the daily error digest: $1"]
];

export function trText(text) {
  const s = String(text ?? "");
  if (current !== "en" || !AR_RE.test(s)) return s;
  const trimmed = s.trim();
  if (PHRASES[trimmed]) {
    const lead = s.slice(0, s.length - s.trimStart().length);
    const trail = s.slice(s.trimEnd().length);
    return lead + PHRASES[trimmed] + trail;
  }
  for (const [re, rep] of PATTERNS) {
    if (re.test(trimmed)) return s.replace(trimmed, trimmed.replace(re, rep));
  }
  let out = s;
  for (const key of PHRASE_KEYS) {
    if (key.length >= 6 && out.includes(key)) out = out.split(key).join(PHRASES[key]);
  }
  return out;
}

const originalText = new WeakMap();
const originalAttrs = new WeakMap();
let translating = false;
let observer = null;

function translateTextNode(node) {
  if (!AR_RE.test(node.nodeValue || "")) return;
  const parent = node.parentElement;
  if (!parent || parent.closest("script,style,textarea,[data-no-i18n]")) return;
  if (!originalText.has(node)) originalText.set(node, node.nodeValue);
  const next = trText(originalText.get(node));
  if (next !== node.nodeValue) node.nodeValue = next;
}

function translateElement(el) {
  if (el.tagName === "OPTION" && !el.hasAttribute("value")) {
    // تثبيت القيمة العربية الأصلية: الترجمة للعرض فقط ولا تغيّر ما يُحفظ.
    el.setAttribute("value", el.textContent.trim());
  }
  for (const attr of ["placeholder", "title", "aria-label"]) {
    const val = el.getAttribute && el.getAttribute(attr);
    if (val && AR_RE.test(val)) {
      let saved = originalAttrs.get(el);
      if (!saved) { saved = {}; originalAttrs.set(el, saved); }
      if (!(attr in saved)) saved[attr] = val;
      const next = trText(saved[attr]);
      if (next !== val) el.setAttribute(attr, next);
    }
  }
}

export function translateTree(root) {
  if (typeof document === "undefined" || !root) return;
  translating = true;
  try {
    if (root.nodeType === 3) { translateTextNode(root); return; }
    if (root.nodeType !== 1 && root !== document) return;
    const scope = root === document ? document.body : root;
    if (!scope) return;
    if (scope.nodeType === 1) translateElement(scope);
    scope.querySelectorAll?.("option,[placeholder],[title],[aria-label]").forEach(translateElement);
    const walker = document.createTreeWalker(scope, globalThis.NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) translateTextNode(node);
  } finally { translating = false; }
}

function restoreTree() {
  if (typeof document === "undefined" || !document.body) return;
  translating = true;
  try {
    const walker = document.createTreeWalker(document.body, globalThis.NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (originalText.has(node)) node.nodeValue = originalText.get(node);
    }
    document.body.querySelectorAll("[placeholder],[title],[aria-label]").forEach(el => {
      const saved = originalAttrs.get(el);
      if (saved) for (const [attr, val] of Object.entries(saved)) el.setAttribute(attr, val);
    });
  } finally { translating = false; }
}

function installObserver() {
  if (observer || typeof globalThis.MutationObserver === "undefined" || typeof document === "undefined" || !document.body) return;
  observer = new globalThis.MutationObserver(mutations => {
    if (translating || current !== "en") return;
    for (const m of mutations) {
      if (m.type === "characterData") translateTextNode(m.target);
      else m.addedNodes.forEach(n => translateTree(n));
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

const originalTitle = typeof document !== "undefined" ? document.title : "";
export function translateDocument() {
  if (typeof document === "undefined") return;
  if (current === "en") {
    document.title = trText(originalTitle);
    translateTree(document);
    installObserver();
  } else {
    document.title = originalTitle;
    restoreTree();
  }
}
