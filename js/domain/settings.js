// قراءة إعدادات النظام من مجموعة settings المحمّلة — موحّدة في مكان واحد.
// getSetting الرقمية تحفظ سلوك setting() السابق حرفيًا: قيمة موجودة تُحوَّل
// برقم (الفارغة تصبح 0) وغياب المفتاح يرجع البديل.
import { state } from "../core/state.js?v=54";

export function getSettingRaw(key, fallback = "") {
  const s = (state.data.settings || []).find(x => x.key === key);
  return s ? String(s.value ?? "") : fallback;
}

export function getSetting(key, fallback) {
  const s = (state.data.settings || []).find(x => x.key === key);
  return s ? Number(s.value) : fallback;
}
