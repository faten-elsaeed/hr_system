#!/usr/bin/env node
// Migrate data from a secret-free HR backup JSON (Drive backup format,
// backup_version 2) into Supabase Postgres, then verify row counts per table.
//
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=<service role key> \
//   node scripts/migrate-from-backup.mjs path/to/HR-backup-....json [--dry-run]
//
// Notes:
// - The backup intentionally contains NO password hashes/sessions, so user
//   rows arrive without passwords and with must_change_password=true.
//   Re-issue access afterwards: scripts/create-admin.mjs for the admin,
//   then «توليد حسابات الموظفين الناقصة» / reset PINs from the system.
// - Idempotent: upserts by id, safe to re-run. Original ids are preserved.
// - No secrets in this file; credentials come from the environment only.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const file = args.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("الاستخدام: node scripts/migrate-from-backup.mjs <backup.json> [--dry-run]");
  process.exit(2);
}
const BASE = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
if (!dryRun && (!BASE || !KEY)) {
  console.error("اضبط SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY في البيئة أولًا");
  process.exit(2);
}

// Column types parsed from the schema migration (single source of truth).
const sql = readFileSync(join(here, "../migrations/20270101000000_hr_schema.sql"), "utf8");
const tableTypes = {};
for (const m of sql.matchAll(/create table if not exists public\.(\w+) \(([\s\S]*?)\n\);/g)) {
  const cols = {};
  m[2].split(",\n").forEach((line) => {
    const cm = line.trim().match(/^(\w+) (.+)$/);
    if (cm) cols[cm[1]] = cm[2];
  });
  tableTypes[m[1]] = cols;
}

const payload = JSON.parse(readFileSync(file, "utf8"));
const sheets = payload.sheets || {};
const SKIP = new Set(["sessions", "fingerprint_tokens"]);

function convert(table, col, value) {
  const type = (tableTypes[table] || {})[col] || "text";
  if (value === "" || value === undefined) return null;
  if (value === null) return null;
  if (type.startsWith("numeric")) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  if (type.startsWith("boolean")) {
    return value === true || ["نعم", "true", "1", "yes"].includes(String(value).toLowerCase());
  }
  if (type.startsWith("date")) {
    const s = String(value).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  }
  if (type.startsWith("timestamptz")) {
    const s = String(value).replace(" ", "T");
    const d = new Date(/Z$|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + "+03:00");
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  return String(value);
}

async function rest(path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${text.slice(0, 300)}`);
  return { text, headers: res.headers };
}

const report = [];
let failures = 0;
for (const [table, sheet] of Object.entries(sheets)) {
  if (SKIP.has(table)) { report.push([table, sheet.rows.length, "تخطي (جلسات/أسرار)"]); continue; }
  if (!tableTypes[table]) { report.push([table, sheet.rows.length, "جدول غير معروف — تخطي"]); continue; }
  const cols = Object.keys(tableTypes[table]);
  const rows = sheet.rows.map((r) => {
    const o = {};
    cols.forEach((c) => { if (c in r) o[c] = convert(table, c, r[c]); });
    if (table === "users") { o.password_hash = null; o.must_change_password = true; }
    return o;
  }).filter((r) => r.id);
  if (dryRun) { report.push([table, rows.length, "dry-run"]); continue; }
  try {
    for (let i = 0; i < rows.length; i += 500) {
      await rest(`/rest/v1/${table}?on_conflict=id`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(rows.slice(i, i + 500)),
      });
    }
    const { headers } = await rest(`/rest/v1/${table}?select=id`, {
      headers: { Prefer: "count=exact", Range: "0-0" },
    });
    const dbCount = Number((headers.get("content-range") || "/0").split("/")[1]);
    const ok = dbCount >= rows.length;
    if (!ok) failures++;
    report.push([table, rows.length, `قاعدة البيانات: ${dbCount} ${ok ? "✓" : "✗ فرق!"}`]);
  } catch (e) {
    failures++;
    report.push([table, rows.length, `فشل: ${e.message}`]);
  }
}
console.table(report.map(([table, source, result]) => ({ table, source, result })));
console.log(failures ? `انتهى مع ${failures} جدول فيه مشكلة` : "كل الجداول اترحلت واتحقق عدّها ✓");
process.exit(failures ? 1 : 0);
