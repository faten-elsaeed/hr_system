// اختبارات متصفح حقيقي (E2E) لبوابة الجودة قبل أي نشر.
// الـ API وهمي معترض بالكامل: كل طلب لخادم Supabase يُجاب محليًا
// ببيانات تجريبية، وأي طلب خارجي آخر يُحجب، فلا يُلمس خادم العميل أبدًا.
import { test, expect } from "@playwright/test";

const ADMIN = {
  id: "u-e2e",
  username: "e2e-admin",
  display_name: "مدير الاختبار",
  role: "admin",
  status: "نشط",
  must_change_password: ""
};

const SEED_EMPLOYEE = {
  id: "emp-e2e-1",
  employee_no: "E2E-1",
  name_ar: "موظف تجريبي",
  department: "الاختبار",
  job: "مختبر",
  branch: "الفرع التجريبي",
  employment_status: "نشط",
  mobile: "0500000000"
};

// خادم وهمي في ذاكرة الاختبار: يحتفظ بالصفوف المحفوظة ليثبت الحفظ/الحذف.
function installMockApi(page, calls, opts = {}) {
  const store = { employees: [{ ...SEED_EMPLOYEE }, ...Array.from({ length: 29 }, (_, i) => ({ ...SEED_EMPLOYEE, id: "emp-e2e-" + (i + 2), employee_no: "E2E-" + (i + 2), name_ar: "موظف تجريبي " + (i + 2) }))] };
  return page.route("**://*.supabase.co/**", async route => {
    const body = JSON.parse(route.request().postData() || "{}");
    calls.push(body);
    const ok = data => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, data })
    });
    switch (body.action) {
      case "login":
        if (body.username !== ADMIN.username || body.password !== "e2e-pass") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: false, error: "بيانات الدخول غير صحيحة" })
          });
        }
        return ok({ token: "e2e-token", user: ADMIN, must_change_password: "" });
      case "collections": {
        // تأخير اختياري لاختبار اللودر أثناء الجلب.
        const delay = opts.delayCollections ? opts.delayCollections(body) : 0;
        if (delay) await new Promise(r => setTimeout(r, delay));
        // محاكاة عقد الاستعلام الخادمي: صفحة واحدة فقط في الرد.
        const data = {}, pagination = {};
        for (const key of body.collections || []) {
          let rows = store[key] || [];
          const q = body.queries?.[key];
          if (q) {
            if (q.search) rows = rows.filter(r => JSON.stringify(r).toLowerCase().includes(q.search.toLowerCase()));
            for (const [fk, fv] of Object.entries(q.filters || {})) rows = rows.filter(r => String(r[fk] ?? "") === String(fv));
            const total = rows.length;
            if (!q.export_all) rows = rows.slice(((q.page || 1) - 1) * (q.page_size || 25), (q.page || 1) * (q.page_size || 25));
            if (q.fields) rows = rows.map(r => Object.fromEntries(["id", ...q.fields].map(f => [f, r[f]])));
            pagination[key] = { page: q.page || 1, page_size: q.page_size || 25, total, pages: Math.max(1, Math.ceil(total / (q.page_size || 25))), facets: { status: ["نشط"] }, server_paged: true };
          }
          data[key] = rows;
        }
        const out = { data, pagination, counts: { employees: store.employees.length }, alert_count: 0 };
        if (body.summary) out.summary = { employees_active: store.employees.length, saudi_active: 0, departments: [["الاختبار", store.employees.length]], alerts_total: 0, alerts_nearest: [], iqamas_expiring_90: 0, leaves_pending: 0, payroll_net: 0, users_total: 1, admin_active: 1 };
        return ok(out);
      }
      case "bootstrapLite":
        if (opts.expiredSession) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: false, error: "انتهت الجلسة" }) });
        return ok({ user: ADMIN, settings: [], counts: { employees: store.employees.length }, alert_count: 0 });
      case "save": {
        const rows = store[body.collection] || (store[body.collection] = []);
        const i = rows.findIndex(r => String(r.id) === String(body.row.id));
        if (i >= 0) rows[i] = body.row;
        else rows.unshift(body.row);
        return ok(body.row);
      }
      case "delete": {
        const rows = store[body.collection] || [];
        store[body.collection] = rows.filter(r => String(r.id) !== String(body.id));
        return ok({});
      }
      case "adminErrorLog":
        return ok({
          rows: [{ id: "err-e2e", last_seen_at: "2026-12-31 10:00:00", source: "واجهة", severity: "عالية", message: "خطأ تجريبي للمراقبة", context: "api:save", username: "e2e-admin", role: "admin", count: 2, status: "جديد" }],
          total: 1, page: 1, pages: 1, page_size: body.page_size || 25,
          summary: { last24_groups: 1, last24_count: 2, last7d_groups: 1, last7d_count: 2, unreviewed: 1, total_groups: 1, alert_email: "", last_digest_at: "", digest_schedule_enabled: true, digest_schedule_time: "08:00", digest_schedule_timezone: "Asia/Riyadh" }
        });
      case "logClientError":
        return ok({ done: true, grouped: false });
      case "logout":
        return ok({});
      default:
        return ok({});
    }
  });
}

test.beforeEach(async ({ page }) => {
  // حجب أي طلب خارجي غير الـ API الوهمي: عزل كامل عن الشبكة الحقيقية.
  await page.route("**://**", route => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" || url.hostname.endsWith(".supabase.co")) return route.continue();
    return route.abort();
  });
});

test("تحميل الدخول بلا أخطاء كونسول وحارس الإقلاع جاهز بلا إرسال GET", async ({ page }) => {
  const consoleErrors = [];
  page.on("console", msg => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", err => consoleErrors.push(String(err)));
  const calls = [];
  await installMockApi(page, calls);

  await page.goto("/index.html");
  await expect(page.locator("#loginForm")).toBeVisible();
  // جاهزية التطبيق: حارس الإقلاع استلم إشارة الربط من وحدة التطبيق.
  await page.waitForFunction(() => window.__hrAppReady === true);

  // إرسال مبكر/خاطئ لا يحوّل الرابط إلى GET بـ ? ولا يعيد تحميل الصفحة.
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "wrong-pass");
  await page.click('#loginForm button[type="submit"]');
  await expect(page.locator("#loginError")).toContainText("غير صحيحة");
  expect(page.url()).not.toContain("?");
  expect(consoleErrors).toEqual([]);
});

test("دخول وهمي وأقسام وأكورديون أحادي وحفظ وحذف وخروج", async ({ page }) => {
  const consoleErrors = [];
  page.on("console", msg => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", err => consoleErrors.push(String(err)));
  const calls = [];
  await installMockApi(page, calls);

  await page.goto("/index.html");
  await page.waitForFunction(() => window.__hrAppReady === true);
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');

  // الدخول نجح ولوحة المعلومات ظهرت.
  await expect(page.locator("#appView")).toBeVisible();
  await expect(page.locator("#pageTitle")).toContainText("لوحة المعلومات");
  expect(calls.map(c => c.action)).toContain("login");
  expect(calls.map(c => c.action)).toContain("collections");

  // أكورديون أحادي: فتح مجموعة يقفل أي مجموعة أخرى مفتوحة.
  const heads = page.locator("#sideNav .nav-group-head");
  expect(await heads.count()).toBeGreaterThan(1);
  await heads.nth(1).click();
  await expect(page.locator("#sideNav .nav-group.open")).toHaveCount(1);
  await heads.nth(2).click();
  await expect(page.locator("#sideNav .nav-group.open")).toHaveCount(1);
  await expect(heads.nth(2)).toHaveAttribute("aria-expanded", "true");
  await expect(heads.nth(1)).toHaveAttribute("aria-expanded", "false");

  // فتح قسم ملفات العاملين من مجموعته (المجموعة المفتوحة أعلاه هي «العاملون» بعد الرئيسية ومنصة الموظف).
  await expect(heads.nth(2)).toContainText("العاملون");
  const employeesItem = page.locator('#sideNav [data-module="employees"]');
  await expect(employeesItem).toBeVisible(); // بعد اكتمال أنيميشن الفتح
  await employeesItem.click();
  await expect(page.locator("#pageTitle")).toContainText("ملفات العاملين");
  await expect(page.locator("#content")).toContainText("موظف تجريبي");

  // pagination خادمي: طلب صفحة واحدة (25) لا المجموعة كاملة.
  const empQuery = calls.filter(c => c.action === "collections" && c.queries?.employees).at(-1);
  expect(empQuery.queries.employees.page_size).toBe(25);
  expect(empQuery.collections).toEqual(["employees"]);
  // 30 موظفًا على صفحتين (25 + 5)، والبحث الخادمي يعيد للصفحة الأولى.
  await expect(page.locator(".pager-range")).toContainText("عرض 1–25 من 30");
  await page.click('[data-pager-key="employees"][data-pager-page="2"]');
  await expect(page.locator(".pager-range")).toContainText("عرض 26–30 من 30");
  await expect(page.locator("#content")).toContainText("موظف تجريبي 30");
  await page.fill("#searchInput", "موظف تجريبي 30");
  await expect(page.locator(".pager-range")).toContainText("عرض 1–1 من 1");
  await page.fill("#searchInput", "");
  await expect(page.locator(".pager-range")).toContainText("عرض 1–25 من 30");

  // حفظ سجل تجريبي جديد عبر النموذج.
  await page.click("#addBtn");
  await expect(page.locator("#crudForm")).toBeVisible();
  await page.fill('#crudForm [name="employee_no"]', "E2E-NEW");
  await page.fill('#crudForm [name="name_ar"]', "موظف محفوظ بالاختبار");
  await page.click('#crudForm button[type="submit"]');
  await expect(page.locator("#content")).toContainText("31 سجل");
  await page.fill("#searchInput", "موظف محفوظ بالاختبار");
  await expect(page.locator("#content")).toContainText("موظف محفوظ بالاختبار");
  expect(calls.map(c => c.action)).toContain("save");

  // حذف السجل نفسه بعد التأكيد.
  const row = page.locator("#content tr", { hasText: "موظف محفوظ بالاختبار" });
  await row.locator("[data-delete]").click();
  await page.click("#confirmYes");
  await expect(page.locator("#content")).not.toContainText("موظف محفوظ بالاختبار");
  expect(calls.map(c => c.action)).toContain("delete");

  // الخروج يعيد لشاشة الدخول.
  await page.click("#logoutBtn");
  await expect(page.locator("#loginView")).toBeVisible();
  await expect(page.locator("#appView")).toBeHidden();
  expect(calls.map(c => c.action)).toContain("logout");
  expect(consoleErrors).toEqual([]);
});

test("مراقبة الأخطاء: خطأ نافذة يُسجَّل وبطاقة المدير تعرضه", async ({ page }) => {
  const calls = [];
  await installMockApi(page, calls);
  await page.goto("/index.html");
  await page.waitForFunction(() => window.__hrAppReady === true);
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');
  await expect(page.locator("#appView")).toBeVisible();

  // خطأ واجهة مضبوط: يجب أن يصل logClientError منقّى بلا كسر التجربة.
  await page.evaluate(() => {
    window.dispatchEvent(new window.ErrorEvent("error", { message: "خطأ تجريبي مضبوط token=سر", error: new Error("خطأ تجريبي مضبوط token=سر") }));
  });
  await expect.poll(() => calls.filter(c => c.action === "logClientError").length).toBe(1);
  const logged = calls.find(c => c.action === "logClientError");
  expect(logged.message).not.toContain("سر");
  expect(logged.fingerprint).toContain("fp_");
  expect(logged.app_version).toContain("v54");

  // بطاقة مراقبة الأخطاء في قسم مديري النظام والصلاحيات.
  await page.locator("#sideNav .nav-group-head", { hasText: "إدارة النظام" }).first().click();
  const usersItem = page.locator('#sideNav [data-module="users"]');
  await usersItem.click();
  await expect(page.locator("#content")).toContainText("مراقبة الأخطاء والتنبيه");
  await expect(page.locator("#content")).toContainText("خطأ تجريبي للمراقبة");
  await expect(page.locator("#errorLogSummary")).toContainText("آخر 24 ساعة: 1 مجموعة");
  await expect(page.locator("#errorAlertEmail")).toBeVisible();
  await expect(page.locator("#content")).toContainText("التخزين السحابي الخاص بالنظام");
  await expect(page.locator("#content")).not.toContainText("Drive");
  await expect(page.locator("#content")).not.toContainText("جهاز البصمة");
  await expect(page.locator("#content")).not.toContainText("تفعيل النسخ اليومي");
  expect(calls.map(c => c.action)).toContain("adminErrorLog");
});

test("UI: لودر وشريط علوي ودارك مود ولغة وطباعة المعروض وتظليل واحد", async ({ page }) => {
  const calls = [];
  await installMockApi(page, calls);
  await page.goto("/index.html");
  await page.waitForFunction(() => window.__hrAppReady === true);
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');
  await expect(page.locator("#appView")).toBeVisible();
  await expect(page.locator("#content")).not.toContainText("صناعة التميز");
  await expect(page.locator(".side-brand")).not.toContainText("صناعة التميز");

  // شريط علوي: لغة وإشعارات وثيم وتواصل وطباعة.
  for (const id of ["#langBtn", "#alertsBtn", "#themeBtn", "#contactBtn", "#printBtn"]) {
    await expect(page.locator(id)).toBeVisible();
  }
  await page.click("#contactBtn");
  await expect(page.locator("#modal")).toBeVisible();
  await page.click("#modalClose");

  // دارك مود فعلي ومحفوظ.
  await page.click("#themeBtn");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => localStorage.getItem("hr_theme"))).toBe("dark");
  await page.click("#themeBtn");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  // قسم قائمة: زر طباعة المعروض يملأ منطقة طباعة نظيفة بالصفوف الظاهرة.
  await page.evaluate(() => { window.print = () => { window.__printed = true; }; });
  const bgImage = loc => loc.evaluate(el => window.getComputedStyle(el).backgroundImage);
  await page.locator("#sideNav .nav-group-head", { hasText: "العاملون" }).click();
  await expect(page.locator('#sideNav [data-module="employees"]')).toBeVisible();
  // المفتوحة بنية بالتدرج حتى لو الصفحة النشطة خارجها (لوحة المعلومات).
  const openHead = page.locator("#sideNav .nav-group-head.open-head");
  await expect(openHead).toHaveCount(1);
  expect(await bgImage(openHead)).toContain("linear-gradient");
  // والصفحة النشطة السابقة خارج المجموعة ما زالت بنية قبل اختيار فرعي.
  expect(await bgImage(page.locator('#sideNav [data-module="dashboard"].active'))).toContain("linear-gradient");
  await page.locator('#sideNav [data-module="employees"]').click();
  await expect(page.locator("#printListBtn")).toBeVisible();
  // الفرعي النشط بني بالتدرج هو ورأسه المفتوح معًا.
  expect(await bgImage(page.locator('#sideNav [data-module="employees"].active'))).toContain("linear-gradient");
  expect(await bgImage(page.locator("#sideNav .nav-group-head.open-head"))).toContain("linear-gradient");
  // والنشطة السابقة خارج المجموعة لم تعد بنية: البني للفرعي ورأسه فقط.
  await expect(page.locator('#sideNav [data-module="dashboard"].active')).toHaveCount(0);
  expect(await bgImage(page.locator('#sideNav [data-module="dashboard"]'))).not.toContain("linear-gradient");
  await page.click("#printListBtn");
  await expect(page.locator("#printArea")).toContainText("موظف تجريبي");
  await expect(page.locator("#printArea")).toContainText("المعروض في الصفحة الحالية");
  expect(await page.evaluate(() => window.__printed)).toBe(true);

  // لغة إنجليزية: اتجاه LTR وعناوين مترجمة ومحفوظة.
  await page.click("#langBtn");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator("#pageTitle")).toContainText("Employee Files");
  await expect(page.locator("#sideNav")).toContainText("Dashboard");
  expect(await page.evaluate(() => localStorage.getItem("hr_lang"))).toBe("en");
  await page.click("#langBtn");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("لغة إنجليزية عميقة: لوحة ومديرون ونموذج، وقيم الخيارات ثابتة، والرجوع للعربية يستعيد", async ({ page }) => {
  const calls = [];
  await installMockApi(page, calls);
  await page.goto("/index.html");
  await page.waitForFunction(() => window.__hrAppReady === true);
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');
  await expect(page.locator("#appView")).toBeVisible();

  await page.click("#langBtn");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  // لوحة المعلومات عميقة بالإنجليزية.
  await expect(page.locator("#content")).toContainText("Nearest alerts");
  await expect(page.locator("#content")).not.toContainText("أقرب التنبيهات");

  // مديرو النظام: بطاقتا النسخ الاحتياطي ومراقبة الأخطاء بالإنجليزية.
  await page.locator("#sideNav .nav-group-head", { hasText: "System Administration" }).first().click();
  await page.locator('#sideNav [data-module="users"]').click();
  await expect(page.locator("#content")).toContainText("Backup");
  await expect(page.locator("#content")).toContainText("Error");
  await expect(page.locator("#content")).not.toContainText("النسخة الاحتياطية");

  // نموذج إضافة موظف: تسميات وخيارات مترجمة للعرض وقيمتها العربية ثابتة.
  await page.evaluate(() => document.querySelector('#sideNav [data-module="employees"]').click());
  await expect(page.locator("#addBtn")).toBeVisible();
  await page.click("#addBtn");
  await expect(page.locator("#modal")).toBeVisible();
  await expect(page.locator("#modalBody")).toContainText("Save");
  const statusOption = page.locator('#modalBody select[name="employment_status"] option', { hasText: "Active" }).first();
  await expect(statusOption).toHaveAttribute("value", "نشط");
  await page.click("#cancelForm");

  // الرجوع للعربية يستعيد النصوص الأصلية بلا انكسار.
  await page.click("#langBtn");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("#pageTitle")).toContainText("ملفات العاملين");
});

test("لودر واحد بس: التنقّل داخلي فقط، وpagination overlay فوق الصفحة", async ({ page }) => {
  const calls = [];
  let delay = 800;
  await installMockApi(page, calls, { delayCollections: () => delay });
  await page.goto("/index.html");
  await page.waitForFunction(() => window.__hrAppReady === true);
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');

  // أثناء تحميل لوحة المعلومات: لودر داخلي واحد فقط، بلا overlay صفحة.
  await expect(page.locator("#content .hr-page-loader .hr-loader")).toBeVisible();
  await expect(page.locator("#pageLoader")).toBeHidden();
  expect(await page.locator(".hr-loader:visible").count()).toBe(1);
  await expect(page.locator("#pageTitle")).toContainText("لوحة المعلومات");
  await expect(page.locator(".hr-loader:visible")).toHaveCount(0);

  // تنقّل لقسم: داخلي فقط أيضًا.
  const employeesItem = page.locator('#sideNav [data-module="employees"]');
  await page.locator("#sideNav .nav-group-head", { hasText: "العاملون" }).first().click();
  await expect(employeesItem).toBeVisible();
  await employeesItem.click();
  await expect(page.locator("#content .hr-page-loader .hr-loader")).toBeVisible();
  await expect(page.locator("#pageLoader")).toBeHidden();
  expect(await page.locator(".hr-loader:visible").count()).toBe(1);
  await expect(page.locator(".pager-range")).toContainText("عرض 1–25 من 30");

  // pagination: overlay فوق الصفحة أثناء الجلب، بلا لودر داخلي، ويختفي بعده.
  await page.click('[data-pager-key="employees"][data-pager-page="2"]');
  await expect(page.locator("#pageLoader")).toBeVisible();
  await expect(page.locator("#content .hr-loader")).toHaveCount(0);
  expect(await page.locator(".hr-loader:visible").count()).toBe(1);
  await expect(page.locator(".pager-range")).toContainText("عرض 26–30 من 30");
  await expect(page.locator("#pageLoader")).toBeHidden();
  delay = 0;
});

test("تحديث بجلسة صالحة بلا وميض دخول، وبلا جلسة دخول مباشرة، ومنتهية دخول بعد التحقق", async ({ page }) => {
  const calls = [];
  await installMockApi(page, calls);
  // مراقب DOM من قبل أي سكريبت صفحة: يسجل أي لحظة تظهر فيها شاشة الدخول.
  await page.addInitScript(() => {
    window.__loginSeen = false;
    const check = () => {
      const el = document.getElementById("loginView");
      if (el && !el.classList.contains("hidden") && el.getClientRects().length) window.__loginSeen = true;
    };
    new window.MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    window.setInterval(check, 5);
  });
  // بلا جلسة: الدخول مباشرة.
  await page.goto("/index.html");
  await expect(page.locator("#loginView")).toBeVisible();
  await expect(page.locator("#bootView")).toBeHidden();
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');
  await expect(page.locator("#appView")).toBeVisible();
  // تحديث بجلسة صالحة: لا ظهور للدخول في أي لحظة.
  await page.reload();
  await expect(page.locator("#appView")).toBeVisible();
  await expect(page.locator("#pageTitle")).toContainText("لوحة المعلومات");
  expect(await page.evaluate(() => window.__loginSeen)).toBe(false);
  await expect(page.locator("#bootView")).toBeHidden();
});

test("جلسة منتهية: لودر إقلاع ثم دخول بعد رفض الخادم", async ({ page }) => {
  const calls = [];
  await installMockApi(page, calls, { expiredSession: true });
  await page.addInitScript(user => {
    localStorage.setItem("hr_token", "expired-token");
    localStorage.setItem("hr_user", JSON.stringify(user));
  }, ADMIN);
  await page.goto("/index.html");
  await expect(page.locator("#loginView")).toBeVisible();
  await expect(page.locator("#bootView")).toBeHidden();
  await expect(page.locator("#appView")).toBeHidden();
});

test("إلغاء فعلي: قسم بطيء ثم تنقّل سريع يلغي الطلب القديم في الشبكة", async ({ page }) => {
  const calls = [];
  let slowEmployees = false;
  await installMockApi(page, calls, {
    delayCollections: body => (slowEmployees && body.queries?.employees ? 5000 : 0)
  });
  const failed = [];
  page.on("requestfailed", req => failed.push(req.failure()?.errorText || ""));
  await page.goto("/index.html");
  await page.waitForFunction(() => window.__hrAppReady === true);
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');
  await expect(page.locator("#pageTitle")).toContainText("لوحة المعلومات");
  await expect(page.locator(".hr-loader:visible")).toHaveCount(0);

  // قسم بطيء: طلب العاملين معلّق في الشبكة.
  slowEmployees = true;
  await page.locator("#sideNav .nav-group-head", { hasText: "العاملون" }).first().click();
  const employeesItem = page.locator('#sideNav [data-module="employees"]');
  await expect(employeesItem).toBeVisible();
  await employeesItem.click();
  await expect(page.locator("#content .hr-loader")).toBeVisible();
  await expect.poll(() => calls.some(c => c.queries?.employees)).toBe(true);

  // تنقّل سريع لقسم آخر: الطلب القديم يُلغى فعليًا والقسم الجديد يعرض.
  await page.locator("#sideNav .nav-group-head", { hasText: "الحضور والوقت" }).first().click();
  const leavesItem = page.locator('#sideNav [data-module="leaves"]');
  await expect(leavesItem).toBeVisible();
  await leavesItem.click();
  await expect(page.locator("#pageTitle")).toContainText("الإجازات");
  await expect(page.locator("#content")).toContainText("سجل");
  await expect.poll(() => failed.some(t => /ABORTED/i.test(t))).toBe(true);
  // لا toast خطأ ولا بطاقة خطأ من الطلب الملغي، والمحتوى يبقى للإجازات.
  await expect(page.locator("#toast")).toBeHidden();
  await page.waitForTimeout(300);
  await expect(page.locator("#pageTitle")).toContainText("الإجازات");
  slowEmployees = false;
});

test("دارك مود شامل: لا أسطح بيضاء وتباين مقروء وصفحة ترقيم حالية مميزة", async ({ page }) => {
  const calls = [];
  await installMockApi(page, calls);
  await page.addInitScript(() => localStorage.setItem("hr_theme", "dark"));
  await page.goto("/index.html");
  await page.waitForFunction(() => window.__hrAppReady === true);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  const probe = () => page.evaluate(() => {
    const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const lum = s => {
      const [r, g, b] = rgb(s).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = sel => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = window.getComputedStyle(el);
      // الخلفية الفعلية: تركيب الشفافيات فوق أسلاف العنصر حتى سطح معتم.
      let eff = [0, 0, 0], alphaLeft = 1;
      for (let node = el; node && alphaLeft > 0; node = node.parentElement) {
        const parts = (window.getComputedStyle(node).backgroundColor.match(/[\d.]+/g) || []).map(Number);
        const a = parts.length > 3 ? parts[3] : 1;
        if (a > 0) { eff = eff.map((v, i) => v + alphaLeft * a * (parts[i] || 0)); alphaLeft *= (1 - a); }
      }
      const effCss = `rgb(${eff.map(Math.round).join(",")})`;
      return { bg: cs.backgroundColor, image: cs.backgroundImage, color: cs.color, bgLum: lum(effCss), colorLum: lum(cs.color) };
    };
    const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const out = {};
    for (const [name, sel] of Object.entries({
      loginCard: ".login-card", loginTitle: ".login-card h1", demoBox: ".demo-box",
      sideSearch: ".side-search", sideFoot: ".side-foot", sideFootBtn: ".side-foot .btn.ghost",
      topbar: ".topbar", topbarTitle: ".topbar h2", tableWrap: ".table-wrap",
      tableHead: "#content th", tableCell: "#content tbody td", tableCellEven: "#content tbody tr:nth-child(2) td",
      pagerActive: ".pager-num.active", pagerIdle: ".pager-num:not(.active)",
      navActive: "#sideNav .nav-item.active", card: "#content .card",
      permItem: ".perm-item", waBulk: ".wa-bulk", tabActive: ".tab.active", tabIdle: ".tab:not(.active)",
      badgeGray: ".badge.gray", detail: ".detail", alertItem: ".alert-item",
      calcResult: ".calc-result", mappingWrap: ".mapping-wrap", modalCard: ".modal-card",
      input: "#searchInput", select: ".toolbar select"
    })) {
      const s = style(sel);
      if (s) out[name] = { ...s, contrast: contrast(s.bgLum, s.colorLum) };
    }
    return out;
  });

  // شاشة الدخول في الدارك: بطاقة وعنوان بلا سطح أبيض.
  let seen = await probe();
  // لوجو الدارك مستخدم فعلًا: أصل شفاف (نص أورانج) بلا خلفية تظهر ككتلة رصاصية.
  const darkLogo = await page.evaluate(() => {
    const cs = window.getComputedStyle(document.querySelector(".login-logo"));
    return { image: cs.backgroundImage, bg: cs.backgroundColor };
  });
  expect(darkLogo.image).toContain("school-logo-dark.svg");
  expect(darkLogo.bg).toBe("rgba(0, 0, 0, 0)");
  expect(seen.loginCard.bgLum).toBeLessThan(0.05);
  expect(seen.loginTitle.contrast).toBeGreaterThan(4.5);

  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');
  await expect(page.locator("#appView")).toBeVisible();
  await page.locator("#sideNav .nav-group-head", { hasText: "العاملون" }).click();
  await page.locator('#sideNav [data-module="employees"]').click();
  await expect(page.locator("#content tbody td").first()).toBeVisible();
  await expect(page.locator(".pager-num.active")).toBeVisible();

  // عناصر ممثلة لباقي الأسطح (صلاحيات/واتساب/تبويبات/شارات/نافذة) داخل المحتوى.
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.innerHTML = `<div class="perm-item">صلاحية</div><div class="wa-bulk">واتساب</div>
      <div class="tabs"><button class="tab active">نشط</button><button class="tab">آخر</button></div>
      <span class="badge gray">رمادي</span><div class="detail"><span>حقل</span><b>قيمة</b></div>
      <div class="alert-item"><span class="dot"></span><b>تنبيه</b></div>
      <div class="calc-result">نتيجة <b>100</b></div>
      <div class="mapping-wrap"><table><tr><td>مطابقة</td></tr></table></div>`;
    document.querySelector("#content").appendChild(host);
  });

  seen = await probe();
  for (const name of ["sideSearch", "sideFoot", "sideFootBtn", "topbar", "tableWrap", "tableHead",
    "tableCell", "tableCellEven", "card", "permItem", "waBulk", "tabIdle", "badgeGray",
    "detail", "alertItem", "calcResult", "mappingWrap", "input", "select"]) {
    expect(seen[name], name).toBeTruthy();
    expect(seen[name].bgLum, `${name} bg ${seen[name].bg}`).toBeLessThan(0.08);
    expect(seen[name].contrast, `${name} contrast`).toBeGreaterThan(4.5);
  }
  expect(seen.topbarTitle.contrast).toBeGreaterThan(4.5);
  // الصفحة الحالية وكل selection: تدرج بني ونص أبيض، مختلفة بوضوح عن غير المختارة.
  for (const name of ["pagerActive", "tabActive", "navActive"]) {
    expect(seen[name].image, name).toContain("linear-gradient");
    expect(seen[name].color).toBe("rgb(255, 255, 255)");
  }
  expect(seen.pagerIdle.image).not.toContain("linear-gradient");
  // شارة حالة طويلة («منتهية خدمته») سطر واحد دائمًا وبخط أصغر، حتى في عمود ضيق.
  const badgeProbe = await page.evaluate(() => {
    const td = document.querySelector("#content tbody td");
    td.style.width = "70px"; td.style.maxWidth = "70px";
    td.innerHTML = '<span class="badge blue">منتهية خدمته</span>';
    const badge = td.querySelector(".badge");
    const range = document.createRange();
    range.selectNodeContents(badge);
    const cs = window.getComputedStyle(badge);
    return { lines: range.getClientRects().length, whiteSpace: cs.whiteSpace, fontSize: parseFloat(cs.fontSize) };
  });
  expect(badgeProbe.whiteSpace).toBe("nowrap");
  expect(badgeProbe.lines).toBe(1);
  expect(badgeProbe.fontSize).toBeLessThan(12.5);
  expect(seen.pagerActive.bg + seen.pagerActive.image).not.toBe(seen.pagerIdle.bg + seen.pagerIdle.image);

  // الرجوع للفاتح: الأسطح الفاتحة كما كانت (جدول أبيض).
  await page.click("#themeBtn");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  seen = await probe();
  // الفاتح باللوجو الأصلي على أبيض كامل.
  const lightLogo = await page.evaluate(() => {
    const cs = window.getComputedStyle(document.querySelector(".side-logo"));
    return { image: cs.backgroundImage, bg: cs.backgroundColor };
  });
  expect(lightLogo.image).toContain("school-logo.svg");
  expect(lightLogo.image).not.toContain("school-logo-dark");
  expect(lightLogo.bg).toBe("rgb(255, 255, 255)");
  expect(seen.tableWrap.bgLum).toBeGreaterThan(0.8);
  expect(seen.sideSearch.bgLum).toBeGreaterThan(0.8);
});

test("توجيه بالهاش: تحديث يبقى في القسم، رابط مباشر، رجوع وأمام", async ({ page }) => {
  const calls = [];
  await installMockApi(page, calls);
  await page.goto("/index.html");
  await page.fill("#loginUser", "e2e-admin");
  await page.fill("#loginPass", "e2e-pass");
  await page.click('#loginForm button[type="submit"]');
  await expect(page.locator("#pageTitle")).toContainText("لوحة المعلومات");

  await page.locator("#sideNav .nav-group-head", { hasText: "العاملون" }).first().click();
  await page.locator('#sideNav [data-module="employees"]').click();
  await expect(page.locator("#pageTitle")).toContainText("ملفات العاملين");
  expect(new URL(page.url()).hash).toBe("#/employees");

  // التحديث يبقى في نفس القسم لا يرجع للوحة.
  await page.reload();
  await expect(page.locator("#appView")).toBeVisible();
  await expect(page.locator("#pageTitle")).toContainText("ملفات العاملين");

  // رابط مباشر لقسم آخر.
  await page.goto("/index.html#/leaves");
  await expect(page.locator("#pageTitle")).toContainText("الإجازات");

  // رجوع وأمام المتصفح بين الأقسام.
  await page.goBack();
  await expect(page.locator("#pageTitle")).toContainText("ملفات العاملين");
  await page.goForward();
  await expect(page.locator("#pageTitle")).toContainText("الإجازات");

  // قسم غير صالح يرجع للوحة بأمان ويصحح الرابط.
  await page.goto("/index.html#/nope");
  await expect(page.locator("#pageTitle")).toContainText("لوحة المعلومات");
  expect(new URL(page.url()).hash).toBe("#/dashboard");
});
