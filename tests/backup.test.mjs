// نص حالة النسخ الاحتياطي في بطاقة المديرين.
import test from "node:test";
import assert from "node:assert/strict";

// export-backup يستورد وحدات واجهة تلمس DOM عند التحميل في بعضها؛
// نستخرج الدالة نصيًا ونختبرها معزولة حتى لا نكسر بيئة Node.
import fs from "node:fs";
const src = fs.readFileSync(new URL("../js/features/export-backup.js", import.meta.url), "utf8");
const match = src.match(/export function backupStatusText\(status\)\{[\s\S]*?\n\}/);
assert.ok(match, "backupStatusText موجودة");
const backupStatusText = new Function(match[0].replace("export function", "return function"))();

test("حالة النسخ: آخر نسخة ناجحة والجدولة والموعد القادم والاحتفاظ", () => {
  const text = backupStatusText({
    last_success: { created_at: "2026-12-31 02:00:00", total_rows: 3200, table_count: 52, size_bytes: 512000, backup_type: "daily" },
    schedule_enabled: true, next_run_at: "2027-01-02 02:00",
    retention: "آخر 14 نسخة يومية + نسخة أسبوعية لآخر 8 أسابيع",
    last_attempt: { status: "ناجحة" }
  });
  assert.match(text, /آخر نسخة ناجحة: 2026-12-31 02:00:00 • 3200 صف • 52 جدول • 500KB \(تلقائية\)/);
  assert.match(text, /مجدول في خادم النظام \(2 فجرًا/);
  assert.match(text, /النسخة التلقائية القادمة: 2027-01-02 02:00 بتوقيت الرياض/);
  assert.match(text, /الاحتفاظ: آخر 14/);
});

test("حالة النسخ: بلا نسخ ناجحة بعد وفشل أخير", () => {
  const text = backupStatusText({ last_success: null, schedule_enabled: true, next_run_at: "2027-01-02 02:00", last_attempt: { status: "فاشلة", error: "تعذر الوصول للتخزين" } });
  assert.match(text, /لا توجد نسخة ناجحة/);
  assert.match(text, /مجدول في خادم النظام/);
  assert.match(text, /آخر محاولة فشلت: تعذر الوصول للتخزين/);
  assert.match(backupStatusText(null), /حدّث خادم النظام/);
  assert.match(backupStatusText({ unavailable: true }), /حدّث خادم النظام/);
  assert.match(backupStatusText({ load_error: true }), /تعذر تحميل حالة النسخ/);
  assert.doesNotMatch(backupStatusText({ load_error: true }), /حدّث خادم/);
});

test("لا بقايا Drive أو جهاز بصمة في واجهة النسخ والإدارة", () => {
  const usersAdmin = fs.readFileSync(new URL("../js/features/users-admin.js", import.meta.url), "utf8");
  const registry = fs.readFileSync(new URL("../js/domain/modules-registry.js", import.meta.url), "utf8");
  for (const text of [src, usersAdmin]) {
    assert.doesNotMatch(text, /Drive|ZKTeco|جهاز البصمة|fingerprintToken|attendanceSync|تفعيل النسخ اليومي/);
  }
  assert.doesNotMatch(registry, /device_user_id|رقم الموظف على جهاز/);
  assert.match(registry, /"source","المصدر","select",\["موقع","يدوي"\]/);
});
