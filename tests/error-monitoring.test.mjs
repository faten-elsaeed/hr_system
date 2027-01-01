// مراقبة الأخطاء: تنقية وبصمة وحدود إغراق وتصنيف ونص بطاقة المدير.
import test from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeErrorMessage, errorFingerprint, classifyClientError, createErrorReporter
} from "../js/core/error-reporter.js?v=53";
import { errorLogSummaryText, errorLogCardHtml } from "../js/features/error-log.js?v=53";

test("تنقية الرسالة تحذف الروابط والبريد والأرقام الطويلة والأسرار", () => {
  const out = sanitizeErrorMessage("فشل https://x.example/a?token=abc عند admin@school.edu رقم 1012345678 token=zzz");
  assert.doesNotMatch(out, /https|admin@|1012345678|zzz/);
  assert.match(out, /\[رابط\]/);
  assert.ok(sanitizeErrorMessage("x".repeat(500)).length <= 300);
});

test("البصمة ثابتة لنفس الخطأ ومختلفة لغيره", () => {
  assert.equal(errorFingerprint("واجهة", "api:save", "خطأ أ"), errorFingerprint("واجهة", "api:save", "خطأ أ"));
  assert.notEqual(errorFingerprint("واجهة", "api:save", "خطأ أ"), errorFingerprint("واجهة", "api:save", "خطأ ب"));
});

test("تصنيف: شبكة عابرة وجلسة تُتجاهل، مهلة منخفضة، خادم عالية", () => {
  assert.equal(classifyClientError("Failed to fetch", "network"), null);
  assert.equal(classifyClientError("انتهت الجلسة", "session"), null);
  assert.equal(classifyClientError("ResizeObserver loop limit exceeded"), null);
  assert.equal(classifyClientError("انتهت مهلة الاتصال", "timeout"), "منخفضة");
  assert.equal(classifyClientError("خطأ خادم", "server"), "عالية");
  assert.equal(classifyClientError("TypeError: x is not a function"), "متوسطة");
});

test("حدود الإغراق: تجميع دقيقة و5 في الدقيقة و20 في الجلسة", () => {
  const sent = [];
  let t = 1000000;
  const reporter = createErrorReporter({ send: p => sent.push(p), now: () => t });
  assert.equal(reporter.report({ message: "خطأ واحد", context: "a" }), true);
  assert.equal(reporter.report({ message: "خطأ واحد", context: "a" }), false); // نفس البصمة
  for (let i = 0; i < 4; i++) assert.equal(reporter.report({ message: "خطأ " + i, context: "b" }), true);
  assert.equal(reporter.report({ message: "خطأ زائد", context: "c" }), false); // 5/دقيقة
  t += 61000;
  assert.equal(reporter.report({ message: "خطأ واحد", context: "a" }), true); // بعد دقيقة
  assert.equal(sent.length, 6);
  assert.equal(sent[0].source, "واجهة");
  assert.ok(sent[0].fingerprint.startsWith("fp_"));
  assert.ok(sent[0].app_version);
});

test("نص ملخص بطاقة الأخطاء وحالة الخادم القديم", () => {
  assert.match(errorLogSummaryText(null), /حدّث خادم النظام/);
  const text = errorLogSummaryText({
    last24_groups: 2, last24_count: 5, last7d_groups: 3, last7d_count: 9,
    unreviewed: 2, digest_schedule_enabled: true, alert_email: "a@b.co", last_digest_at: "2026-12-31 08:00:00"
  });
  assert.match(text, /آخر 24 ساعة: 2 مجموعة خطأ \(5 مرة\)/);
  assert.match(text, /غير مراجعة: 2/);
  assert.match(text, /مجدول في خادم النظام \(8 صباحًا/);
});

test("بطاقة الأخطاء تعرض الصفوف وزر المراجعة وبريد التنبيه", () => {
  const html = errorLogCardHtml({
    rows: [{ id: "err_1", last_seen_at: "2026-12-31 10:00:00", source: "واجهة", severity: "عالية", message: "خطأ تجريبي", context: "api:save", username: "admin", role: "admin", count: 3, status: "جديد" }],
    total: 1,
    summary: { last24_groups: 1, last24_count: 3, last7d_groups: 1, last7d_count: 3, unreviewed: 1, digest_schedule_enabled: true, alert_email: "a@b.co", last_digest_at: "" }
  });
  assert.match(html, /مراقبة الأخطاء والتنبيه/);
  assert.match(html, /خطأ تجريبي/);
  assert.match(html, /data-error-review="err_1"/);
  assert.match(html, /value="a@b.co"/);
  assert.match(errorLogCardHtml(null), /تعذر تحميل سجل الأخطاء/);
});
