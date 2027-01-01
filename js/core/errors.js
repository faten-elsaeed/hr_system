// أخطاء موحدة: كل فشل شبكة/خادم يتحول إلى ApiError برسالة عربية ونوع مصنّف،
// حتى تتعامل الواجهة مع انتهاء الجلسة وإجبار تغيير كلمة المرور مركزيًا.
export class ApiError extends Error {
  constructor(message, { kind = "server", action = "", status = 0, cause } = {}) {
    super(message);
    this.name = "ApiError";
    this.kind = kind; // server|network|timeout|http|json|shape|session|must_change|unknown_action|demo|aborted
    this.action = action;
    this.status = status;
    if (cause) this.cause = cause;
  }
}

export const SESSION_RE = /انتهت الجلسة|المستخدم غير نشط|session|unauthorized/i;
export const MUST_CHANGE_RE = /يجب تغيير كلمة المرور المؤقتة/;
export const UNKNOWN_ACTION_RE = /إجراء غير معروف|unknown action/i;

export function classifyServerMessage(message) {
  const msg = String(message || "");
  if (MUST_CHANGE_RE.test(msg)) return "must_change";
  if (SESSION_RE.test(msg)) return "session";
  if (UNKNOWN_ACTION_RE.test(msg)) return "unknown_action";
  return "server";
}

export function errorMessage(err, fallback = "حدث خطأ غير متوقع، حاول مرة أخرى") {
  const msg = err && err.message ? String(err.message) : "";
  return msg && msg !== "demo" ? msg : fallback;
}
