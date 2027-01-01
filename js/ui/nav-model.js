// نموذج القائمة الجانبية النقي: ترتيب المجموعات وبحثها وأيقوناتها.
// بلا DOM ولا حالة، حتى يُختبر وحده في tests/nav.test.mjs.

// أيقونة كل مجموعة في القائمة (أسماء من سجل js/ui/icons.js)
export const GROUP_ICONS = {
  "الرئيسية": "dashboard",
  "منصة الموظف": "account",
  "العاملون": "employees",
  "الحضور والوقت": "attendance",
  "الرواتب": "payroll",
  "الوثائق والامتثال": "government",
  "الأداء والانضباط": "evaluations",
  "طلبات الموظفين": "requests",
  "الإعدادات": "settings",
  "إدارة النظام": "permissions",
};
export const groupIcon = group => GROUP_ICONS[group] || "documents";

// توحيد عربي بسيط للبحث: همزات وتاء مربوطة وألف مقصورة وتشكيل
export function normalizeSearch(text) {
  return String(text || "")
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[إأآا]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim()
    .toLowerCase();
}

// groups: [[اسم المجموعة, [[key, module], ...]], ...] بعد فلترة الصلاحيات.
// البحث يطابق عنوان القسم أو اسم مجموعته؛ بلا بحث ترجع كما هي.
export function filterNavGroups(groups, query) {
  const q = normalizeSearch(query);
  if (!q) return groups;
  return groups
    .map(([group, items]) => [
      group,
      normalizeSearch(group).includes(q)
        ? items
        : items.filter(([, m]) => normalizeSearch(m.title).includes(q)),
    ])
    .filter(([, items]) => items.length);
}

// Accordion أحادي الفتح: مجموعة واحدة مفتوحة في أي وقت.
// openGroup: اسم المجموعة المفتوحة، أو null (الكل مقفل)، أو undefined
// (لم يختر المستخدم بعد → مجموعة القسم الحالي).
export function resolveOpenGroup(openGroup, currentGroup) {
  return openGroup === undefined ? (currentGroup || null) : openGroup;
}
export function nextOpenGroup(openGroup, currentGroup, clickedGroup) {
  return resolveOpenGroup(openGroup, currentGroup) === clickedGroup ? null : clickedGroup;
}

const GROUP_ORDER = ["الرئيسية", "منصة الموظف", "العاملون", "الحضور والوقت", "الرواتب", "الوثائق والامتثال", "الأداء والانضباط", "طلبات الموظفين", "الإعدادات", "إدارة النظام"];
export function sortNavGroups(groups) {
  return [...groups].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a[0]), ib = GROUP_ORDER.indexOf(b[0]);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}
