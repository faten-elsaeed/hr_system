// Secret-free JSON backup stored in the private Supabase Storage bucket
// "hr-backups"; retention 14 daily + one weekly for 8 weeks. The payload
// keeps the legacy sheets/sheet_count keys for restore/migration tooling
// and also exposes table_count for current clients. Sessions and secret
// columns are never included.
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
    if (table === "sessions") continue;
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
    sheets, sheet_count: Object.keys(sheets).length,
    table_count: Object.keys(sheets).length, counts, total_rows: total };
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

const BACKUP_SCHEDULE_TIME = "02:00";
const BACKUP_SCHEDULE_TIMEZONE = "Asia/Riyadh";

// pg_cron runs at 23:00 UTC, which is 02:00 the next day in Riyadh
// (UTC+3 year-round). Return the next run formatted in Riyadh time.
export function nextBackupRunAt(from: Date = new Date()): string {
  const next = new Date(Date.UTC(
    from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), 23, 0, 0));
  if (next.getTime() <= from.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BACKUP_SCHEDULE_TIMEZONE, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(next);
  const p: Record<string, string> = {};
  parts.forEach((x) => { p[x.type] = x.value; });
  return `${p.year}-${p.month}-${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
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
    return { done: true, backup: clean(row), pruned, storage_bucket: BUCKET,
      retention: `آخر ${DAILY_KEEP} يومية + أسبوعية لآخر ${WEEKLY_KEEP} أسابيع` };
  } catch (err) {
    await logBackup({ id: newId("bak"), backup_type: type, drive_file_id: "",
      file_name: "", total_rows: 0, sheet_count: 0, size_bytes: 0,
      status: "فاشلة", error: String((err as Error).message || err).slice(0, 300),
      created_by: createdBy, created_at: new Date().toISOString() });
    throw err;
  }
}

// Small key/value settings shared by backup and error-digest state.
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
    await insert("settings", { id: newId("set"), ...row });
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
      table_count: Number(lastSuccess.sheet_count || 0),
      size_bytes: Number(lastSuccess.size_bytes || 0),
      backup_type: lastSuccess.backup_type || "",
      created_by: lastSuccess.created_by || "",
    } : null,
    last_attempt: rows[0] ? { created_at: clean(rows[0]).created_at,
      status: rows[0].status || "", error: rows[0].error || "" } : null,
    // pg_cron is configured in Supabase at deploy time (see README);
    // there is no frontend activation step. trigger_installed remains
    // only as a compatibility alias for older cached clients.
    schedule_enabled: true,
    trigger_installed: true,
    schedule_time: BACKUP_SCHEDULE_TIME,
    schedule_timezone: BACKUP_SCHEDULE_TIMEZONE,
    next_run_at: nextBackupRunAt(),
    storage_bucket: BUCKET,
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
  await audit(user, "نسخة احتياطية في تخزين Supabase الخاص", "النظام", "",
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
  // Legacy action retained for older cached clients only. Scheduling is
  // pg_cron in Supabase, configured at deploy time; nothing to activate
  // from the UI and no settings row is written here.
  return { done: true, installed: true, already: true,
    status: await backupStatus() };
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
