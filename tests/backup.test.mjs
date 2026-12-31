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

test("حالة النسخ: آخر نسخة ناجحة والمشغّل والاحتفاظ", () => {
  const text = backupStatusText({
    last_success: { created_at: "2026-12-31 02:00:00", total_rows: 3200, sheet_count: 52, size_bytes: 512000, backup_type: "daily" },
    trigger_installed: true,
    retention: "آخر 14 نسخة يومية + نسخة أسبوعية لآخر 8 أسابيع",
    last_attempt: { status: "ناجحة" }
  });
  assert.match(text, /آخر نسخة ناجحة: 2026-12-31 02:00:00 • 3200 صف • 52 ورقة • 500KB \(تلقائية\)/);
  assert.match(text, /مفعّل \(2 فجرًا/);
  assert.match(text, /الاحتفاظ: آخر 14/);
});

test("حالة النسخ: بلا نسخ وبلا مشغّل وفشل أخير", () => {
  const text = backupStatusText({ last_success: null, trigger_installed: false, last_attempt: { status: "فاشلة", error: "Drive ممتلئ" } });
  assert.match(text, /لا توجد نسخة ناجحة/);
  assert.match(text, /غير مفعّل بعد/);
  assert.match(text, /آخر محاولة فشلت: Drive ممتلئ/);
  assert.match(backupStatusText(null), /حدّث سكريبت الخادم/);
  assert.match(backupStatusText({ unavailable: true }), /حدّث سكريبت الخادم/);
  assert.match(backupStatusText({ load_error: true }), /تعذر تحميل حالة النسخ/);
  assert.doesNotMatch(backupStatusText({ load_error: true }), /حدّث سكريبت/);
});
