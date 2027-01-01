// حالة التطبيق المشتركة وتخزين محلي آمن: أي رمي من localStorage (وضع خاص/امتلاء)
// أو فساد JSON لا يكسر التطبيق، ولا يُخزَّن توكن فارغ/undefined أبدًا.
import { sameId } from "./validation.js?v=48";

function storage(kind) {
  try {
    return kind === "session" ? sessionStorage : localStorage;
  } catch (e) {
    return null;
  }
}
export function storageGet(key, kind) {
  try {
    const s = storage(kind);
    return s ? s.getItem(key) : null;
  } catch (e) {
    return null;
  }
}
export function storageSet(key, value, kind) {
  try {
    const s = storage(kind);
    if (!s) return false;
    s.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
}
export function storageRemove(key, kind) {
  try {
    const s = storage(kind);
    if (s) s.removeItem(key);
  } catch (e) { /* تجاهل */ }
}

export const state = {
  user: null,
  module: "dashboard",
  data: {},
  search: "",
  statusFilter: "",
  pages: {},
  sort: {},
  rolePerms: null,
  effectivePermissions: null,
  token: storageGet("hr_token") || storageGet("hr_token", "session") || ""
};

// يرجع false عند فشل الحفظ المحلي حتى تنبّه الواجهة أن الجلسة لن تُستعاد.
export function setToken(token) {
  state.token = typeof token === "string" && token ? token : "";
  if (state.token) return storageSet("hr_token", state.token);
  storageRemove("hr_token");
  return true;
}

export function saveUserLocal(user) {
  if (user && typeof user === "object") return storageSet("hr_user", JSON.stringify(user));
  return false;
}

export function loadUserLocal() {
  try {
    const raw = storageGet("hr_user");
    const user = raw ? JSON.parse(raw) : null;
    return user && typeof user === "object" && user.username ? user : null;
  } catch (e) {
    storageRemove("hr_user"); // JSON فاسد: امسحه ولا تكسر الاستعادة
    return null;
  }
}

export function clearSessionLocal() {
  state.token = "";
  storageRemove("hr_token");
  storageRemove("hr_user");
  storageRemove("hr_token", "session");
}

export function empName(id) {
  const e = (state.data.employees || []).find(x => sameId(x.id, id));
  return e ? e.name_ar : "—";
}
