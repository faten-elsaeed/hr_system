// Error monitoring parity: fingerprint-grouped, sanitized, expected errors
// never logged, daily digest only when new unreviewed errors exist.
// Mail goes through Resend when RESEND_API_KEY + HR_MAIL_FROM are set;
// without them the digest reports "not configured" and logging still works.
import { insert, select, selectOne, update } from "./db.ts";
import { audit, requireUser } from "./auth.ts";
import { getSetting, setSetting } from "./backup.ts";
import { requireAdmin, type HrUser, type Row } from "./permissions.ts";
import { queryRows } from "./query.ts";
import { clean, newId, now, sha256Hex, today } from "./util.ts";
import { SERVER_VERSION } from "./collections.ts";

const MAX_NEW_GROUPS_PER_DAY = 200;
const ALERT_EMAIL_KEY = "error_alert_email";
const DIGEST_LAST_KEY = "error_digest_last_sent";

export function sanitizeErrorText(v: unknown, max = 300): string {
  return String(v ?? "").replace(/\s+/g, " ").trim()
    .replace(/https?:\/\/\S+/g, "[رابط]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[بريد]")
    .replace(/\b\d{9,}\b/g, "[رقم]")
    .replace(/(token|password|secret|pepper)\s*[:=]\s*\S+/gi, "$1=[محذوف]")
    .slice(0, max);
}
async function fingerprint(source: string, context: string, message: string): Promise<string> {
  const base = [source, context, sanitizeErrorText(message, 300)].join("|").toLowerCase();
  return "fp_" + (await sha256Hex(base)).slice(0, 20);
}

interface ErrorEntry { source: string; severity: string; message: unknown;
  context: string; username: string; role: string; app_version: unknown }

export async function recordError(entry: ErrorEntry): Promise<Row> {
  const fp = await fingerprint(entry.source, entry.context, String(entry.message ?? ""));
  const old = await selectOne("error_log",
    `select=*&fingerprint=eq.${fp}&deleted_at=is.null`);
  const stamp = new Date().toISOString();
  if (old) {
    const patch: Row = { count: Number(old.count || 1) + 1, last_seen_at: stamp,
      severity: entry.severity || old.severity, server_version: SERVER_VERSION,
      updated_at: stamp };
    if (entry.username) { patch.username = entry.username; patch.role = entry.role || old.role; }
    if (entry.app_version) patch.app_version = sanitizeErrorText(entry.app_version, 60);
    if (old.status === "تمت مراجعته") {
      patch.status = "جديد"; patch.reviewed_by = null; patch.reviewed_at = null;
    }
    await update("error_log", String(old.id), patch);
    return { id: old.id, fingerprint: fp, count: patch.count, grouped: true };
  }
  const todays = await select("error_log",
    `select=id&created_at=gte.${today()}T00:00:00Z&deleted_at=is.null`);
  if (todays.length >= MAX_NEW_GROUPS_PER_DAY) {
    return { id: "", fingerprint: fp, count: 0, grouped: false, capped: true };
  }
  const row: Row = { id: newId("err"), fingerprint: fp,
    source: entry.source || "واجهة", severity: entry.severity || "متوسطة",
    message: sanitizeErrorText(entry.message, 300),
    context: sanitizeErrorText(entry.context, 80),
    username: entry.username || "", role: entry.role || "",
    app_version: sanitizeErrorText(entry.app_version, 60),
    server_version: SERVER_VERSION, count: 1,
    first_seen_at: stamp, last_seen_at: stamp, status: "جديد",
    created_at: stamp, updated_at: stamp };
  await insert("error_log", row);
  return { id: row.id, fingerprint: fp, count: 1, grouped: false };
}

export async function logClientError(body: Row): Promise<Row> {
  let user: HrUser | null = null;
  if (body.token) { try { user = await requireUser(body.token); } catch { user = null; } }
  const severity = ["عالية","متوسطة","منخفضة"].includes(String(body.severity))
    ? String(body.severity) : "متوسطة";
  let context = sanitizeErrorText(body.context, 80);
  if (body.section) context = (context + " " + sanitizeErrorText(body.section, 40)).trim();
  const out = await recordError({ source: "واجهة", severity, message: body.message,
    context, username: user ? user.username : "", role: user ? user.role : "",
    app_version: body.app_version });
  return { done: true, grouped: !!out.grouped, capped: !!out.capped };
}

const EXPECTED_RE = /انتهت الجلسة|بيانات الدخول|يجب تغيير كلمة المرور|الحساب مقفل|المستخدم غير نشط|ليس لديك صلاحية|للمدير فقط|للعرض فقط|لا يمكنك|لا يمكن|مطلوب|غير موجود|غير صحيحة|موجود من قبل|خارج نطاق|ليست موجهة|لا يُعدل|لا تُحفظ|6 حروف|بصيغة|اختر |دور غير صحيح|سجل غير صالح|هذا السجل محذوف|إجراء غير معروف|قسم غير معروف|العامل غير موجود|الموظف غير|ليست عندك|يجب أن يكون|لا تكون سالبة|أكبر من|قبل بداي|قبل إصدار|قبل تسليم|متداخلة|تتجاوز|تعارض في الجدول|بالفعل|سالبًا|موجبًا|غير سالب/;
export async function logServerError(err: unknown, action: string,
  actor: HrUser | null): Promise<void> {
  const msg = String((err as Error)?.message || err || "");
  if (!msg || action === "logClientError" || EXPECTED_RE.test(msg)) return;
  try {
    await recordError({ source: "خادم", severity: "عالية", message: msg,
      context: "action:" + (action || ""),
      username: actor ? actor.username : "", role: actor ? actor.role : "",
      app_version: "" });
  } catch { /* never mask the original error */ }
}

async function errorRows(): Promise<Row[]> {
  return (await select("error_log",
    "select=*&deleted_at=is.null&order=last_seen_at.desc&limit=1000")).map(clean);
}
export async function errorSummary(): Promise<Row> {
  const rows = await errorRows();
  const inWindow = (ms: number) => {
    const cutoff = Date.now() - ms;
    let groups = 0, count = 0;
    rows.forEach((r) => {
      const d = new Date(String(r.last_seen_at || "").replace(" ", "T"));
      if (!isNaN(d.getTime()) && d.getTime() >= cutoff) {
        groups++; count += Number(r.count || 1);
      }
    });
    return { groups, count };
  };
  const w24 = inWindow(24 * 3600000), w7 = inWindow(7 * 24 * 3600000);
  return { last24_groups: w24.groups, last24_count: w24.count,
    last7d_groups: w7.groups, last7d_count: w7.count,
    unreviewed: rows.filter((r) => r.status !== "تمت مراجعته").length,
    total_groups: rows.length,
    alert_email: await getSetting(ALERT_EMAIL_KEY),
    last_digest_at: await getSetting(DIGEST_LAST_KEY),
    // pg_cron is configured in Supabase at deploy time; the old field is
    // retained only as a compatibility alias for cached clients.
    digest_schedule_enabled: true,
    digest_trigger_installed: true,
    digest_schedule_time: "08:00",
    digest_schedule_timezone: "Asia/Riyadh" };
}
export async function adminErrorLog(user: HrUser, body: Row): Promise<Row> {
  requireAdmin(user);
  const rows = await errorRows();
  const q = queryRows(rows, { page: Number(body?.page) || undefined,
    page_size: Number(body?.page_size) || undefined,
    search: String(body?.search || "") });
  return { rows: q.rows, total: q.total, page: q.page, pages: q.pages,
    page_size: q.page_size, summary: await errorSummary() };
}
export async function adminErrorReview(user: HrUser, body: Row): Promise<Row> {
  requireAdmin(user);
  const row = await selectOne("error_log",
    `select=*&id=eq.${encodeURIComponent(String(body?.id || ""))}&deleted_at=is.null`);
  if (!row) throw new Error("السجل غير موجود");
  await update("error_log", String(row.id), { status: "تمت مراجعته",
    reviewed_by: user.username, reviewed_at: new Date().toISOString(),
    updated_at: new Date().toISOString() });
  await audit(user, "مراجعة خطأ مسجل", "مراقبة الأخطاء", String(row.id),
    sanitizeErrorText(row.message, 120));
  return { done: true, id: row.id };
}

export async function sendErrorDigest(force: boolean): Promise<Row> {
  const email = (await getSetting(ALERT_EMAIL_KEY)).trim();
  if (!email) return { sent: false, reason: "بريد تنبيه الأخطاء غير مضبوط بعد من بطاقة مراقبة الأخطاء." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { sent: false, reason: "بريد تنبيه الأخطاء غير صحيح: " + email };
  }
  const last = await getSetting(DIGEST_LAST_KEY);
  let since = last ? new Date(last.replace(" ", "T")) : new Date(Date.now() - 24 * 3600000);
  if (isNaN(since.getTime())) since = new Date(Date.now() - 24 * 3600000);
  const rows = (await errorRows()).filter((r) => {
    if (r.status === "تمت مراجعته") return false;
    const d = new Date(String(r.last_seen_at || "").replace(" ", "T"));
    return !isNaN(d.getTime()) && d > since;
  });
  if (!rows.length && !force) {
    return { sent: false, reason: "لا أخطاء جديدة منذ آخر ملخص.", groups: 0 };
  }
  const apiKey = Deno.env.get("RESEND_API_KEY") || "";
  const from = Deno.env.get("HR_MAIL_FROM") || "";
  if (!apiKey || !from) {
    return { sent: false,
      reason: "خدمة البريد غير مضبوطة بعد في الخادم (RESEND_API_KEY / HR_MAIL_FROM)." };
  }
  const totalCount = rows.reduce((a, r) => a + Number(r.count || 1), 0);
  const lines = rows.slice(0, 30).map((r) =>
    `- [${r.source || ""}/${r.severity || ""}] ${sanitizeErrorText(r.message, 160)}` +
    ` | السياق: ${r.context || "—"} | مرات: ${r.count || 1}` +
    ` | آخر ظهور: ${r.last_seen_at || ""}${r.username ? " | المستخدم: " + r.username : ""}`);
  const subject = `نظام شؤون العاملين: ملخص أخطاء ${today()} (${rows.length} مجموعة، ${totalCount} مرة)`;
  const text = `أخطاء جديدة أو متكررة في نظام شؤون العاملين منذ ${last || "آخر 24 ساعة"}:\n\n` +
    (lines.length ? lines.join("\n") : "لا أخطاء جديدة (رسالة تجريبية).") +
    (rows.length > 30 ? `\n… و${rows.length - 30} مجموعة أخرى في النظام.` : "") +
    "\n\nالتفاصيل والمراجعة: النظام ← مديرو النظام والصلاحيات ← مراقبة الأخطاء والتنبيه.";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [email], subject, text }),
  });
  if (!res.ok) throw new Error(`فشل إرسال ملخص الأخطاء: ${(await res.text()).slice(0, 200)}`);
  const stamp = now();
  for (const r of rows) {
    await update("error_log", String(r.id),
      { notified_at: new Date().toISOString() });
  }
  await setSetting(DIGEST_LAST_KEY, stamp, "آخر ملخص أخطاء يومي أُرسل بالبريد");
  return { sent: true, to: email, groups: rows.length, count: totalCount };
}
export async function adminErrorDigestInstallTrigger(user: HrUser): Promise<Row> {
  requireAdmin(user);
  // Legacy action retained for older cached clients only. Scheduling is
  // pg_cron in Supabase, configured at deploy time; nothing to activate
  // from the UI and no settings row is written here.
  return { done: true, installed: true, already: true,
    summary: await errorSummary() };
}
export async function adminErrorDigestNow(user: HrUser): Promise<Row> {
  requireAdmin(user);
  const out = await sendErrorDigest(true);
  await audit(user, "إرسال ملخص أخطاء فوري", "مراقبة الأخطاء", "",
    out.sent ? `أُرسل إلى ${out.to} • ${out.groups} مجموعة` : String(out.reason || "لم يُرسل"));
  out.summary = await errorSummary();
  return out;
}
