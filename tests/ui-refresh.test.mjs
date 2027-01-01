import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loaderHtml, pageLoaderHtml } from "../js/ui/loader.js?v=43";
import { setLang, t, moduleTitle, groupName, fieldLabel } from "../js/core/i18n.js?v=43";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = p => readFileSync(join(root, p), "utf8");

test("loader: دائرة دوّارة واحدة بإتاحة، بلا نص تحميل قديم في الواجهة", () => {
  const html = loaderHtml();
  assert.match(html, /hr-spinner/);
  assert.match(html, /role="status"/);
  assert.match(pageLoaderHtml(), /hr-page-loader/);
  const router = read("js/app/router.js");
  assert.match(router, /showPageLoader/);
  assert.doesNotMatch(router, /جارٍ تحميل بيانات/);
  assert.doesNotMatch(read("index.html"), /صناعة التميز/);
});

test("i18n: تبديل لغة يترجم الشل والأقسام والمجموعات والحقول", () => {
  setLang("en");
  assert.equal(t("alerts"), "Alerts");
  assert.equal(moduleTitle("employees", "ملفات العاملين"), "Employee Files");
  assert.equal(groupName("العاملون"), "Employees");
  assert.equal(fieldLabel({ key: "employee_no", label: "الرقم الوظيفي" }), "Employee No.");
  assert.equal(fieldLabel({ key: "contract_type", label: "نوع العقد" }), "Contract Type");
  setLang("ar");
  assert.equal(t("alerts"), "التنبيهات");
  assert.equal(moduleTitle("employees", "ملفات العاملين"), "ملفات العاملين");
});

test("القائمة: المفتوحة بنية بالتدرج دائمًا والفرعي النشط بني مع رأسه", () => {
  const nav = read("js/ui/nav.js");
  assert.match(nav, /open-head/);
  assert.doesNotMatch(nav, /nav-group-head \$\{open \? "active"/);
  const css = read("css/ui-refresh.css");
  assert.match(css, /\.nav-group-head\.open-head\{background:var\(--primary-gradient\);color:#fff/);
  assert.match(css, /\.nav-item\.active\{background:var\(--primary-gradient\);color:#fff/);
  assert.match(css, /\[data-theme="dark"\] \.nav-group-head\.open-head\{background:var\(--primary-gradient\)/);
  assert.match(css, /\[data-theme="dark"\] \.nav-item\.active\{background:var\(--primary-gradient\)/);
});

test("شريط علوي ودارك مود وطباعة معروض موجودة", () => {
  const index = read("index.html");
  for (const id of ["langBtn", "alertsBtn", "themeBtn", "contactBtn", "printBtn", "printArea"]) {
    assert.match(index, new RegExp(`id="${id}"`));
  }
  assert.match(index, /notif-badge/);
  const css = read("css/ui-refresh.css");
  assert.match(css, /\[data-theme="dark"\]/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /body\.printing-list #printArea/);
  const list = read("js/ui/list-engine.js");
  assert.match(list, /printListBtn/);
  assert.match(list, /export function printDisplayed/);
});

test("دارك مود شامل: أسطح الجدول والقائمة والترقيم لا ترجع بيضاء", () => {
  const css = read("css/ui-refresh.css");
  for (const sel of [".table-wrap", "tr:hover td", ".side-search", ".side-foot",
    ".perm-item", ".wa-bulk", ".mapping-wrap", ".badge.gray", ".demo-box",
    ".pager-num.active", ".nav-card.active", ".topbar h2"]) {
    assert.match(css, new RegExp(`\\[data-theme="dark"\\][^{]*${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), sel);
  }
  assert.match(css, /\[data-theme="dark"\] \.pager-num\.active\{background:var\(--primary-gradient\);color:#fff/);
  assert.match(css, /color-scheme:dark/);
});

test("لوجو الدارك وشارات الحالات سطر واحد", () => {
  const logo = read("css/logo.css");
  assert.match(logo, /\[data-theme="dark"\] \.school-logo\{background-color:transparent;border-color:transparent;background-image:url\("\.\.\/assets\/school-logo-dark\.svg/);
  assert.match(logo, /@media print\{.*\[data-theme="dark"\] \.school-logo\{background-color:#fff;border-color:var\(--line\);background-image:url\("\.\.\/assets\/school-logo\.svg/);
  const base = read("css/base.css");
  assert.match(base, /\.badge\{[^}]*white-space:nowrap/);
  assert.match(base, /\.badge\{[^}]*font-size:\.76rem/);
});
