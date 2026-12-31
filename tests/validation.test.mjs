import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeSaudiMobile, normalizeEmployeeKey, normalizeLoginId, sameId, httpsUrl,
  mustChangeFlag, validateRow, findDuplicateEmployee
} from "../js/core/validation.js?v=27";
import { MODULES } from "../js/domain/modules-registry.js?v=27";
import { esc, fmtMoney } from "../js/ui/dom.js?v=27";
import { state } from "../js/core/state.js?v=27";
import { getSetting, getSettingRaw } from "../js/domain/settings.js?v=27";

// توصيف تطبيع الجوال: كل صيغة كانت مقبولة في أي موضع سابق تظل مقبولة.
test("normalizeSaudiMobile يقبل كل الصيغ السابقة", () => {
  const accepted = [
    "0512345678", "512345678", "966512345678", "+966512345678", "00966512345678",
    "05 1234 5678", "05-1234-5678", "(05)12345678", "+966 51 234 5678",
    "٠٥١٢٣٤٥٦٧٨", "۰۵۱۲۳۴۵۶۷۸"
  ];
  for (const v of accepted) {
    const m = normalizeSaudiMobile(v);
    assert.ok(m, v);
    assert.equal(m.local, "0512345678", v);
    assert.equal(m.intl, "+966512345678", v);
    assert.equal(m.digits966, "966512345678", v);
  }
});

test("normalizeSaudiMobile يرفض غير السعودي/الناقص", () => {
  for (const v of ["", null, undefined, "12345", "0412345678", "051234567", "05123456789", "+201012345678", "abcdefghij"]) {
    assert.equal(normalizeSaudiMobile(v), null, String(v));
  }
});

test("normalizeEmployeeKey يحفظ سلوك كشف التكرار السابق", () => {
  assert.equal(normalizeEmployeeKey("mobile", "+966512345678"), "0512345678");
  assert.equal(normalizeEmployeeKey("mobile", "00966512345678"), "0512345678");
  assert.equal(normalizeEmployeeKey("mobile", "512345678"), "0512345678");
  assert.equal(normalizeEmployeeKey("mobile", "٠٥١٢٣٤٥٦٧٨"), "0512345678");
  assert.equal(normalizeEmployeeKey("mobile", "01012345678"), "01012345678"); // غير سعودي يبقى كما هو
  assert.equal(normalizeEmployeeKey("national_id", " 24-1234 5678 "), "2412345678");
  assert.equal(normalizeEmployeeKey("employee_no", "E-1001"), "e1001");
  assert.equal(normalizeEmployeeKey("mobile", ""), "");
});

test("normalizeLoginId كما كان في الدخول التجريبي", () => {
  assert.equal(normalizeLoginId("+966512345678"), "0512345678");
  assert.equal(normalizeLoginId("00966512345678"), "0512345678");
  assert.equal(normalizeLoginId("٠٥١٢٣٤٥٦٧٨"), "0512345678");
  assert.equal(normalizeLoginId("admin"), "admin");
});

test("sameId يوحد النوع", () => {
  assert.ok(sameId(5, "5"));
  assert.ok(sameId("emp1", "emp1"));
  assert.ok(!sameId("emp1", "emp2"));
  assert.ok(!sameId("", "emp1"));
});

test("httpsUrl يقبل https فقط", () => {
  assert.equal(httpsUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(httpsUrl("http://example.com"), "");
  assert.equal(httpsUrl("javascript:alert(1)"), "");
  assert.equal(httpsUrl("data:text/html,x"), "");
  assert.equal(httpsUrl("ليس رابطًا"), "");
  assert.equal(httpsUrl(""), "");
});

test("mustChangeFlag", () => {
  for (const v of [true, "نعم", "true", "TRUE", "1", "yes", " نعم "]) assert.ok(mustChangeFlag(v), String(v));
  for (const v of [false, "", null, undefined, "لا", "0", "no"]) assert.ok(!mustChangeFlag(v), String(v));
});

test("esc يهرب HTML", () => {
  assert.equal(esc(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(esc(null), "");
  assert.equal(esc(0), "0");
});

test("getSetting يحفظ سلوك setting السابق", () => {
  state.data.settings = [
    { key: "rate", value: "9.75" },
    { key: "empty", value: "" },
    { key: "zero", value: "0" }
  ];
  assert.equal(getSetting("rate", 1), 9.75);
  assert.equal(getSetting("empty", 7), 0); // موجود وفارغ = 0 كما كان
  assert.equal(getSetting("zero", 7), 0);
  assert.equal(getSetting("missing", 7), 7);
  assert.equal(getSettingRaw("rate"), "9.75");
  assert.equal(getSettingRaw("missing", "بديل"), "بديل");
  state.data.settings = [];
});

test("validateRow: مطلوب وأرقام وتواريخ وفترة وآيبان", () => {
  const empFields = MODULES.employees.fields;
  assert.throws(() => validateRow("employees", { name_ar: "  " }, empFields), /مطلوب/);
  assert.throws(() => validateRow("employees", { name_ar: "أحمد", basic_salary: -5 }, empFields), /سالبة/);
  assert.throws(() => validateRow("employees", { name_ar: "أحمد", iban_last4: "123456" }, empFields), /آخر 4/);
  validateRow("employees", { name_ar: "أحمد", basic_salary: 100, iban_last4: "1234" }, empFields);

  const leaveFields = MODULES.leaves.fields;
  assert.throws(() => validateRow("leaves", { employee_id: "", start_date: "2026-01-01", end_date: "2026-01-02" }, leaveFields), /مطلوب/);
  assert.throws(() => validateRow("leaves", { employee_id: "e1", start_date: "2026-01-10", end_date: "2026-01-02" }, leaveFields), /قبل/);
  validateRow("leaves", { employee_id: "e1", start_date: "2026-01-02", end_date: "2026-01-10" }, leaveFields);

  const payFields = MODULES.payroll.fields;
  assert.throws(() => validateRow("payroll", { period: "2026-13", employee_id: "e1" }, payFields), /YYYY-MM/);
  assert.throws(() => validateRow("payroll", { period: "", employee_id: "e1" }, payFields), /مطلوب/);
  validateRow("payroll", { period: "2026-12", employee_id: "e1" }, payFields);

  // تقييمات: الفترة سنة فقط في البيانات القائمة فلا تُفرض عليها صيغة الشهر
  validateRow("evaluations", { employee_id: "e1", period: "2026", score: 90 }, MODULES.evaluations.fields);
  assert.throws(() => validateRow("evaluations", { employee_id: "e1", score: -1 }, MODULES.evaluations.fields), /سالبة/);
});

test("validateRow: بريد بمرفق https ومستلم محدد", () => {
  const f = MODULES.mailbox.fields;
  assert.throws(() => validateRow("mailbox", { subject: "س", body: "ن", recipient_type: "employee", employee_id: "" }, f), /المستلم/);
  assert.throws(() => validateRow("mailbox", { subject: "س", body: "ن", recipient_type: "all", attachment_url: "javascript:alert(1)" }, f), /https/);
  validateRow("mailbox", { subject: "س", body: "ن", recipient_type: "all", attachment_url: "https://example.com/f.pdf" }, f);
});

test("findDuplicateEmployee بالجوال بصيغ مختلفة", () => {
  const pool = [{ id: "e1", name_ar: "أحمد", employee_no: "E1", national_id: "2411111111", mobile: "0512345678" }];
  assert.equal(findDuplicateEmployee({ id: "e2", mobile: "+966512345678" }, pool)?.field, "mobile");
  assert.equal(findDuplicateEmployee({ id: "e1", mobile: "0512345678" }, pool), null); // نفسه
  assert.equal(findDuplicateEmployee({ id: "e2", mobile: "0599999999" }, pool), null);
});

test("fmtMoney", () => {
  assert.match(fmtMoney(1000), /ر\.س/);
});
