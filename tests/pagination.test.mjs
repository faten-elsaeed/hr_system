// اختبار مكوّن pagination الموحّد لكل قوائم النظام.
import test from "node:test";
import assert from "node:assert/strict";
import { state } from "../js/core/state.js?v=29";
import { paginate, pagerHtml, pageNumbers, pageCount, setPage, resetPage, setPageSize, pageSize } from "../js/ui/pagination.js?v=29";

const rows = n => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));

test("تقسيم الصفحات: حجم افتراضي وحدود وعدد نتائج", () => {
  state.pages = {};
  const first = paginate("t1", rows(60));
  assert.equal(first.rows.length, 25);
  assert.equal(first.pages, 3);
  assert.deepEqual([first.from, first.to, first.total], [1, 25, 60]);
  setPage("t1", 3);
  const last = paginate("t1", rows(60));
  assert.equal(last.rows.length, 10);
  assert.deepEqual([last.from, last.to], [51, 60]);
  // صفحة محفوظة تتجاوز النتائج بعد فلترة: تُقصّ لآخر صفحة لا تنكسر.
  const shrunk = paginate("t1", rows(5));
  assert.equal(shrunk.page, 1);
  assert.equal(shrunk.rows.length, 5);
  // حالة فارغة سليمة بلا شريط صفحات.
  assert.equal(paginate("t1", []).rows.length, 0);
  assert.equal(pagerHtml("t1", 0), "");
  assert.equal(pageCount(0), 1);
});

test("حفظ الصفحة لكل قائمة وإعادتها للأولى عند البحث", () => {
  state.pages = {};
  setPage("employees", 2);
  setPage("mailbox-inbox", 4);
  assert.equal(paginate("employees", rows(100)).page, 2);
  assert.equal(paginate("mailbox-inbox", rows(100)).page, 4);
  resetPage("employees");
  assert.equal(paginate("employees", rows(100)).page, 1);
  assert.equal(paginate("mailbox-inbox", rows(100)).page, 4);
});

test("حجم صفحة قابل للضبط من القيم المسموحة فقط", () => {
  assert.equal(setPageSize(50), 50);
  assert.equal(pageSize(), 50);
  assert.equal(paginate("t2", rows(60)).rows.length, 50);
  assert.equal(setPageSize(999), 25);
  assert.equal(pageSize(), 25);
  state.pages = {};
});

test("أرقام الصفحات: نافذة حول الحالية مع فواصل", () => {
  assert.deepEqual(pageNumbers(1, 3), [1, 2, 3]);
  assert.deepEqual(pageNumbers(10, 20), [1, "…", 9, 10, 11, "…", 20]);
  assert.deepEqual(pageNumbers(1, 20), [1, 2, "…", 20]);
  assert.deepEqual(pageNumbers(20, 20), [1, "…", 19, 20]);
});

test("شريط الصفحات: سابق/التالي وأرقام ومدى وحجم صفحة", () => {
  state.pages = {};
  setPage("t3", 2);
  const html = pagerHtml("t3", 60);
  assert.match(html, /عرض 26–50 من 60/);
  assert.match(html, /السابق/);
  assert.match(html, /التالي/);
  assert.match(html, /data-pager-page="3"/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, /data-pager-size="t3"/);
  state.pages = {};
});
