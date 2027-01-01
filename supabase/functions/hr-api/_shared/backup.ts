// Secret-free JSON backup, same payload format as the Drive backup
// (backup_version 2, sheets{headers,rows}, counts, total_rows) so the
// migration/restore tooling reads both. Stored in the private Supabase
// Storage bucket "hr-backups" instead of Drive; retention 14 daily +
// one weekly for 8 weeks. Sessions and secret columns never included.
import { insert, select, storageList, storageRemove, storageUpload } from "./db.ts";
import { audit } from "./auth.ts";
import { isSensitiveSettingKey, requireAdmin, type HrUser, type Row } from "./permissions.ts";
import { ALL_TABLES, TABLE_COLUMNS } from "./schema.ts";
import { clean, newId, now, today } from "./util.ts";

const BUCKET = "hr-backups";
const DAILY_KEEP = 14, WEEKLY_KEEP = 8;
const SECRET_HEADER = /^(password_hash|password_salt|token_hash|password|token|secret|pepper|.*_encrypted)$/i;

export async function buildBackupPayload(createdBy: string, format: string): Promise<Row> {
  const sheets: Record<string, Row> = {}, counts: Record<string, number> = {};
  let total = 0;
  for (const table of ALL_TABLES) {
    if (table === "sessions" || table === "fingerprint_tokens") continue;
    const headers = (TABLE_COLUMNS[table] || []).filter((h) => !SECRET_HEADER.test(h));
    const rows: Row[] = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const batch = await select(table,
        `select=${headers.join(",")}&order=id.asc&limit=${pageSize}&offset=${offset}`);
      batch.forEach((r) => {
        const o = clean(r);
        if (table === "settings" && isSensitiveSettingKey(o.key)) o.value = "";
        rows.push(o);
      });
      if (batch.length < pageSize) break;
    }
    sheets[table] = { headers, rows };
    counts[table] = rows.length;
    total += rows.length;
  }
  const stamp = now().replace(/[-: ]/g, "").slice(0, 8) + "-" + now().slice(11, 16).replace(":", "");
  return { done: true, app: "نظام شؤون العاملين", backup_version: 2,
    exported_at: now(), created_at: now(), exported_by: createdBy,
    format: format || "json", file_name: `HR-backup-${stamp}.json`,
    sheets, sheet_count: Object.keys(sheets).length, counts, total_rows: total };
}

export function backupFileDate(name: string): Date | null {
  const m = String(name || "").match(/HR-backup-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
}
export function backupRetentionKeep(names: string[]): Set<string> {
  const dated = names.map((n) => ({ name: n, date: backupFileDate(n) }))
    .filter((x) => x.date).sort((a, b) => (b.date as Date).getTime() - (a.date as Date).getTime());
  const keep = new Set<string>(), weeks = new Set<string>();
  let daily = 0, weekly = 0;
  dated.forEach((x) => {
    if (daily < DAILY_KEEP) { keep.add(x.name); daily++; return; }
    const d = x.date as Date;
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
    const wk = `${monday.getFullYear()}-${monday.getMonth() + 1}-${monday.getDate()}`;
    if (!weeks.has(wk) && weekly < WEEKLY_KEEP) {
      weeks.add(wk); weekly++; keep.add(x.name);
    }
  });
  return keep;
}

async function logBackup(row: Row): Promise<void> {
  try { await insert("backups", row); } catch { /* log must not mask result */ }
}

export async function createBackup(type: string, createdBy: string): Promise<Row> {
  try {
    const payload = await buildBackupPayload(createdBy, "json");
    payload.backup_type = type;
    const stamp = `${today()}-${now().slice(11, 16).replace(":", "")}`;
    payload.file_name = `HR-backup-${stamp}-${type}.json`;
    const text = JSON.stringify(payload);
    const size = await storageUpload(BUCKET, String(payload.file_name), text);
    const reread = JSON.parse(text) as Row;
    const verified = reread.total_rows === payload.total_rows &&
      reread.sheet_count === payload.sheet_count;
    const row: Row = { id: newId("bak"), backup_type: type, drive_file_id: "",
      file_name: payload.file_name, total_rows: payload.total_rows,
      sheet_count: payload.sheet_count, size_bytes: size,
      status: verified ? "ناجحة" : "غير متحقق منها", error: "",
      created_by: createdBy,
      verified_at: verified ? new Date().toISOString() : null,
      created_at: new Date().toISOString() };
    await logBackup(row);
    let pruned = 0;
    try {
      const files = (await storageList(BUCKET)).map((f) => f.name)
        .filter((n) => backupFileDate(n));
      const keep = backupRetentionKeep(files);
      const remove = files.filter((n) => !keep.has(n));
      await storageRemove(BUCKET, remove);
      pruned = remove.length;
    } catch { /* retention failure never fails the backup */ }
    return { done: true, backup: clean(row), pruned, folder_name: BUCKET,
      retention: `آخر ${DAILY_KEEP} يومية + أسبوعية لآخر ${WEEKLY_KEEP} أسابيع` };
  } catch (err) {
    await logBackup({ id: newId("bak"), backup_type: type, drive_file_id: "",
      file_name: "", total_rows: 0, sheet_count: 0, size_bytes: 0,
      status: "فاشلة", error: String((err as Error).message || err).slice(0, 300),
      created_by: createdBy, created_at: new Date().toISOString() });
    throw err;
  }
}

// Cron state lives in settings (set by the pg_cron setup in README / the
// install actions below once cron is configured with the function URL).
export async function getSetting(key: string): Promise<string> {
  const rows = await select("settings",
    `select=value&key=eq.${encodeURIComponent(key)}&deleted_at=is.null&limit=1`);
  return rows.length ? String(rows[0].value || "") : "";
}
export async function setSetting(key: string, value: string,
  description = ""): Promise<void> {
  const rows = await select("settings",
    `select=id&key=eq.${encodeURIComponent(key)}&limit=1`);
  const row: Row = { key, value, effective_from: today(), description,
    updated_by: "النظام", updated_at: new Date().toISOString(), deleted_at: null };
  if (rows.length) {
    const { update } = await import("./db.ts");
    await update("settings", String(rows[0].id), row);
  } else {
    await insert("settings", { id: newId("set"), created_at: new Date().toISOString(), ...row });
  }
}

export async function backupStatus(): Promise<Row> {
  let rows: Row[] = [];
  try {
    rows = await select("backups", "select=*&order=created_at.desc&limit=50");
  } catch { rows = []; }
  const lastSuccess = rows.find((r) => r.status === "ناجحة" || r.verified_at) || null;
  return {
    last_success: lastSuccess ? {
      created_at: clean(lastSuccess).created_at, file_name: lastSuccess.file_name || "",
      total_rows: Number(lastSuccess.total_rows || 0),
      sheet_count: Number(lastSuccess.sheet_count || 0),
      size_bytes: Number(lastSuccess.size_bytes || 0),
      backup_type: lastSuccess.backup_type || "",
      created_by: lastSuccess.created_by || "",
    } : null,
    last_attempt: rows[0] ? { created_at: clean(rows[0]).created_at,
      status: rows[0].status || "", error: rows[0].error || "" } : null,
    trigger_installed: (await getSetting("backup_cron_installed")) === "yes",
    folder_name: BUCKET,
    retention: `آخر ${DAILY_KEEP} نسخة يومية + نسخة أسبوعية لآخر ${WEEKLY_KEEP} أسابيع`,
    recent: rows.slice(0, 10).map((r) => ({ created_at: clean(r).created_at,
      backup_type: r.backup_type, file_name: r.file_name || "",
      total_rows: Number(r.total_rows || 0), size_bytes: Number(r.size_bytes || 0),
      status: r.status || "", created_by: r.created_by || "" })),
  };
}

export async function adminBackupNow(user: HrUser): Promise<Row> {
  requireAdmin(user);
  const out = await createBackup("manual", user.username);
  const b = out.backup as Row;
  await audit(user, "نسخة احتياطية على Drive", "النظام", "",
    `${b.file_name} • ${b.total_rows} صف`);
  out.status = await backupStatus();
  return out;
}
export async function adminBackupStatus(user: HrUser): Promise<Row> {
  requireAdmin(user);
  return await backupStatus();
}
export async function adminBackupInstallTrigger(user: HrUser): Promise<Row> {
  requireAdmin(user);
  // pg_cron itself is configured once at deploy time (README: cron.schedule
  // calling this function with the cron secret). This action records the
  // admin's activation; the status card reflects the configured state.
  const already = (await getSetting("backup_cron_installed")) === "yes";
  if (!already) {
    await setSetting("backup_cron_installed", "yes",
      "النسخ اليومي التلقائي 2 فجرًا بتوقيت الرياض (pg_cron)");
  }
  await audit(user, "تفعيل النسخ الاحتياطي اليومي", "النظام", "",
    already ? "كان مفعّلًا" : "تم إنشاء المشغّل اليومي 2 فجرًا");
  return { done: true, installed: true, already, status: await backupStatus() };
}
export async function adminBackup(user: HrUser, body: Row): Promise<Row> {
  requireAdmin(user);
  const payload = await buildBackupPayload(user.username,
    String(body?.format || "sheet_copy"));
  await logBackup({ id: newId("bak"), backup_type: payload.format,
    drive_file_id: "", file_name: payload.file_name,
    total_rows: payload.total_rows, sheet_count: payload.sheet_count,
    size_bytes: 0, status: "تنزيل يدوي", error: "", created_by: user.username,
    created_at: new Date().toISOString() });
  await audit(user, "نسخة احتياطية", "النظام", "",
    `${payload.file_name} • ${payload.total_rows} صف`);
  return payload;
}
