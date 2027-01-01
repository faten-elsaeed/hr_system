#!/usr/bin/env node
// Create or reset the first admin (passwords do not migrate from the
// secret-free backup). Password is read from the environment, never argv.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   HR_ADMIN_USERNAME=admin HR_ADMIN_PASSWORD='...' \
//   node scripts/create-admin.mjs
import { randomBytes, pbkdf2Sync } from "node:crypto";

const BASE = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const username = (process.env.HR_ADMIN_USERNAME || "admin").trim();
const password = process.env.HR_ADMIN_PASSWORD || "";
if (!BASE || !KEY) { console.error("اضبط SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY"); process.exit(2); }
if (password.length < 6) { console.error("HR_ADMIN_PASSWORD لازم 6 حروف على الأقل"); process.exit(2); }

const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, 210000, 32, "sha256");
const passwordHash = `pbkdf2$210000$${salt.toString("base64")}$${hash.toString("base64")}`;

async function rest(path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const existing = await rest(
  `/rest/v1/users?select=id&username=eq.${encodeURIComponent(username)}`);
const row = { username, display_name: "مدير النظام", role: "admin",
  branch_scope: "الكل", department_scope: "الكل", permissions: "",
  status: "نشط", password_hash: passwordHash, password_salt: null,
  failed_attempts: 0, locked_until: null, must_change_password: false,
  deleted_at: null, updated_at: new Date().toISOString() };
if (existing.length) {
  await rest(`/rest/v1/users?id=eq.${encodeURIComponent(existing[0].id)}`,
    { method: "PATCH", body: JSON.stringify(row) });
  console.log(`تمت إعادة تعيين كلمة مرور المدير «${username}»`);
} else {
  await rest("/rest/v1/users", { method: "POST", body: JSON.stringify({
    id: "usr_" + randomBytes(4).toString("hex"),
    created_at: new Date().toISOString(), ...row }) });
  console.log(`تم إنشاء المدير «${username}»`);
}
