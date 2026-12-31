// إعدادات نظام شؤون العاملين — عدّلي هنا فقط: رابط الخادم واسم الشركة ووضع التجربة.
// DEMO_MODE يعمل فقط عندما يكون API_URL فارغًا؛ في الإنتاج اتركيه false.
export const HR_CONFIG = {
  API_URL: "https://script.google.com/macros/s/AKfycbwsVTNGtpwT0pxWp45JnBGIrq9Y1poBndF1jlwzFVrEtU6pTkKyoEJ0lPSGABiuUfTWwA/exec",
  COMPANY_NAME: "مدارس أجيال الحديثة الأهلية في المدينة المنورة",
  DEMO_MODE: false
};
// إصدار الواجهة يظهر في سجل الأخطاء لربط الخطأ بالنسخة المنشورة.
export const APP_VERSION = "hr-web-v32-2026-12-31";
// توافق رجعي: أي كود خارجي قديم يقرأ window.HR_CONFIG يظل يعمل.
if (typeof window !== "undefined") window.HR_CONFIG = HR_CONFIG;

export const apiMode = () => Boolean(HR_CONFIG.API_URL);
export const demoMode = () => !apiMode() && HR_CONFIG.DEMO_MODE === true;
export const companyName = () => HR_CONFIG.COMPANY_NAME || "مدارس أجيال الحديثة الأهلية في المدينة المنورة";
