// بنية ترجمة نظيفة قابلة للتوسع: قاموس مفاتيح للشل والعناصر المشتركة،
// وعناوين الأقسام والمجموعات، وتسميات الحقول تُشتق من مفتاح الحقل
// مع تجاوزات للمصطلحات الشائعة. البيانات نفسها لا تُترجم أبدًا.
import { storageGet, storageSet } from "./state.js?v=33";

const DICT = {
  appName: ["شؤون العاملين", "Human Resources"],
  company: ["مدارس أجيال الحديثة الأهلية في المدينة المنورة", "Ajyal Alhaditha Private Schools — Madinah"],
  menuSearch: ["بحث في القائمة", "Search menu"],
  noMenuMatch: ["لا توجد أقسام مطابقة للبحث", "No sections match your search"],
  logout: ["تسجيل الخروج", "Log out"],
  alerts: ["التنبيهات", "Alerts"],
  print: ["طباعة", "Print"],
  printShown: ["طباعة المعروض", "Print shown"],
  language: ["تغيير اللغة", "Switch language"],
  theme: ["الوضع الليلي / النهاري", "Dark / light mode"],
  contact: ["تواصل مع شؤون العاملين", "Contact HR"],
  notifications: ["الإشعارات", "Notifications"],
  loading: ["جارٍ التحميل", "Loading"],
  records: ["سجل", "records"],
  actions: ["إجراءات", "Actions"],
  add: ["إضافة", "Add"],
  edit: ["تعديل", "Edit"],
  delete: ["حذف", "Delete"],
  exportCsv: ["تصدير CSV", "Export CSV"],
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
  dashboard: "Dashboard", my_account: "My Account", mailbox: "Internal Mail",
  employee_requests: "Employee Requests", employee_movements: "Employee Movements",
  custody: "Custody & Assets", employees: "Employee Files", dependents: "Dependents",
  contracts: "Contracts & Qiwa", iqamas: "Iqamas", work_permits: "Work Permits",
  passports: "Passports & Visas", gov_tasks: "Government Tasks", gosi: "Social Insurance (GOSI)",
  medical: "Medical Insurance", attendance: "Attendance", leaves: "Leaves",
  overtime: "Overtime", payroll: "Payroll & Wage Protection", loans: "Loans & Advances",
  eosb: "End of Service", discipline: "Discipline", evaluations: "Evaluation & Training",
  nitaqat: "Nitaqat & Saudization", documents: "Documents", alerts: "Alerts",
  whatsapp: "WhatsApp Services", reports: "Reports & Calculators",
  users: "System Admins & Permissions", audit: "Audit Log",
  settings: "Settings & Rules", about: "About the System"
};

const GROUP_EN = {
  "الرئيسية": "Main", "الخدمات الذاتية": "Self Service", "العاملون": "Employees",
  "الوثائق الحكومية": "Government Documents", "التأمينات": "Insurance",
  "الوقت والإجازات": "Time & Leaves", "الرواتب": "Payroll", "الأداء": "Performance",
  "الامتثال": "Compliance", "الخدمات": "Services", "الإدارة": "Management",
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
}
