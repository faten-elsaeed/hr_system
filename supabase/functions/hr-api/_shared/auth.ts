// Login / sessions / password hashing.
// New hashes: PBKDF2-SHA256 (WebCrypto, 210k iterations) stored as
// "pbkdf2$<iterations>$<salt_b64>$<hash_b64>" in users.password_hash.
// Legacy Apps Script hashes (iterated SHA-256 with pepper+salt, or the older
// single-round variant) still verify when HR_LEGACY_PEPPER is configured,
// and are upgraded to PBKDF2 on the first successful login — so a direct
// users-table import keeps working. (The secret-free JSON backup does NOT
// contain password hashes; see README for the account re-issue path.)
import { insert, select, selectOne, update, updateWhere } from "./db.ts";
import { mustChangePassword, normId, publicUser, type HrUser, type Row } from "./permissions.ts";
import { clean, newId, now, sha256B64, sha256Hex } from "./util.ts";

const PBKDF2_ITERATIONS = 210000;
const SESSION_HOURS = 8;

function b64(bytes: Uint8Array): string {
  let s = ""; bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password),
    "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}

async function verifyPbkdf2(password: string, stored: string): Promise<boolean> {
  const [, iter, saltB64, hashB64] = stored.split("$");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password),
    "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations: Number(iter) }, key, 256);
  return b64(new Uint8Array(bits)) === hashB64;
}

// Returns "current" | "legacy" | "" like the Apps Script verifyPassword_.
export async function verifyPassword(password: string, user: HrUser): Promise<string> {
  if (!user?.password_hash) return "";
  if (user.password_hash.startsWith("pbkdf2$")) {
    return (await verifyPbkdf2(password, user.password_hash)) ? "current" : "";
  }
  const pepper = Deno.env.get("HR_LEGACY_PEPPER") || "";
  if (!pepper || !user.password_salt) return "";
  let v = `${pepper}|${user.password_salt}|${password}`;
  for (let i = 0; i < 10000; i++) v = await sha256B64(v);
  if (v === user.password_hash) return "legacy";
  const single = await sha256B64(`${pepper}|${user.password_salt}|${password}`);
  return single === user.password_hash ? "legacy" : "";
}

export async function hashToken(token: string): Promise<string> {
  return await sha256Hex((Deno.env.get("HR_TOKEN_PEPPER") || "") + "|" + token);
}

export async function login(body: Row): Promise<Row> {
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  let user = await selectOne("users",
    `select=*&username=eq.${encodeURIComponent(username)}&status=eq.${encodeURIComponent("نشط")}&deleted_at=is.null`) as HrUser | null;
  if (!user) {
    // Employee login by national id / mobile, only when unambiguous (parity).
    const key = normId(username);
    if (key) {
      const emps = await select("employees", "select=id,national_id,mobile&deleted_at=is.null");
      const empIds = emps.filter((e) => normId(e.national_id) === key || normId(e.mobile) === key)
        .map((e) => String(e.id));
      if (empIds.length) {
        const hits = await select("users",
          `select=*&status=eq.${encodeURIComponent("نشط")}&deleted_at=is.null&employee_id=in.(${empIds.map(encodeURIComponent).join(",")})`);
        if (hits.length === 1) user = hits[0] as HrUser;
      }
    }
  }
  if (!user) throw new Error("بيانات الدخول غير صحيحة");
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new Error("الحساب مقفل مؤقتًا بسبب محاولات فاشلة");
  }
  const pwCheck = await verifyPassword(password, user);
  if (!pwCheck) {
    const failed = Number(user.failed_attempts || 0) + 1;
    await update("users", user.id, {
      failed_attempts: failed,
      locked_until: failed >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : (user.locked_until || null),
      updated_at: new Date().toISOString(),
    });
    throw new Error("بيانات الدخول غير صحيحة");
  }
  const patch: Row = { failed_attempts: 0, locked_until: null,
    last_login_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  if (pwCheck === "legacy") { patch.password_hash = await hashPassword(password); patch.password_salt = null; }
  await update("users", user.id, patch);
  const token = crypto.randomUUID() + crypto.randomUUID();
  await insert("sessions", {
    id: newId("ses"), user_id: user.id, token_hash: await hashToken(token),
    expires_at: new Date(Date.now() + SESSION_HOURS * 3600000).toISOString(),
    ip: String(body.ip || ""), user_agent: String(body.user_agent || ""),
    created_at: new Date().toISOString(),
  });
  const fresh = { ...user, last_login_at: now() } as HrUser;
  return { token, user: publicUser(fresh), must_change_password: mustChangePassword(fresh) };
}

export async function requireUser(token: unknown): Promise<HrUser> {
  if (!token) throw new Error("انتهت الجلسة، سجل الدخول من جديد");
  const ses = await selectOne("sessions",
    `select=*&token_hash=eq.${await hashToken(String(token))}&revoked_at=is.null`);
  if (!ses || new Date(String(ses.expires_at)) <= new Date()) {
    throw new Error("انتهت الجلسة، سجل الدخول من جديد");
  }
  const user = await selectOne("users",
    `select=*&id=eq.${encodeURIComponent(String(ses.user_id))}&deleted_at=is.null`) as HrUser | null;
  if (!user || user.status !== "نشط") throw new Error("المستخدم غير نشط");
  return user;
}

export async function revoke(token: unknown): Promise<void> {
  if (!token) return;
  await updateWhere("sessions", `token_hash=eq.${await hashToken(String(token))}`,
    { revoked_at: new Date().toISOString() });
}
export async function revokeUserSessions(userId: string): Promise<void> {
  await updateWhere("sessions",
    `user_id=eq.${encodeURIComponent(userId)}&revoked_at=is.null`,
    { revoked_at: new Date().toISOString() });
}
export async function revokeOtherSessions(userId: string, currentToken: unknown): Promise<void> {
  const currentHash = currentToken ? await hashToken(String(currentToken)) : "";
  await updateWhere("sessions",
    `user_id=eq.${encodeURIComponent(userId)}&revoked_at=is.null&token_hash=neq.${currentHash}`,
    { revoked_at: new Date().toISOString() });
}

export async function changePassword(user: HrUser, body: Row, currentToken: unknown): Promise<Row> {
  if (String(body.newPassword || "").length < 6) {
    throw new Error("كلمة المرور الجديدة 6 حروف على الأقل");
  }
  if (!(await verifyPassword(String(body.currentPassword || ""), user))) {
    throw new Error("كلمة المرور الحالية غير صحيحة");
  }
  await update("users", user.id, {
    password_hash: await hashPassword(String(body.newPassword)),
    password_salt: null, must_change_password: false, temp_password_issued_at: null,
    failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
  });
  await revokeOtherSessions(user.id, currentToken);
  return { done: true, user: publicUser({ ...user, must_change_password: false }) };
}

export async function audit(user: { id: string; username: string }, action: string,
  entity: string, entityId: string, after = "", before = ""): Promise<void> {
  try {
    await insert("audit_log", {
      id: newId("aud"), user_id: user.id, username: user.username, action, entity,
      entity_id: entityId, before_json: before || "", after_json: after || "",
      created_at: new Date().toISOString(),
    });
  } catch { /* audit must never break the operation */ }
}

export { clean };
