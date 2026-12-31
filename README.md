# نظام شؤون العاملين

نظام ويب لإدارة شؤون العاملين: ملفات الموظفين والعقود والإقامات والحضور والإجازات والرواتب والتنبيهات، مع بوابة خدمة ذاتية للموظف وصلاحيات حسب الدور.

النسخة منشورة عبر GitHub Pages. الواجهة ES modules أصلية بلا أي خطوة بناء:
`index.html` يحمّل `js/main.js` فقط، وكل شاشة تجلب بياناتها عند فتحها (تحميل عند الطلب).

## البنية

```
index.html                  هيكل الصفحة + CSP (script-src 'self')
assets/                     الشعار والأيقونة (school-logo.svg / favicon.svg)
css/                        ملفات منطقية بترتيب cascade ثابت في index.html
js/
  main.js                   نقطة الدخول: دخول/خروج/استعادة جلسة
  core/
    config.js               إعدادات: رابط الخادم والشركة ووضع التجربة (عدّلي هنا)
    state.js                حالة التطبيق وتخزين محلي آمن
    api-client.js           عميل API واحد: مهلة/فحص رد/إعادة محاولة للقراءة
    errors.js               تصنيف الأخطاء ورسائلها العربية
    validation.js           تحقق وتطبيع نقي (جوال/تواريخ/فترة/روابط)
    permissions.js          أدوار وصلاحيات وحراس
    data-store.js           كاش المجموعات والتحميل عند الطلب والتوافق الرجعي
    repository.js           حفظ/حذف مع حراس وتحديث كاش محلي
  domain/
    modules-registry.js     تعريف الأقسام وحقولها والأدوار
    alerts.js               التنبيهات المحسوبة وحزمة تبعياتها
    settings.js             قراءة إعدادات النظام
    demo-data.js            بيانات تجريبية — تُحمَّل كسولًا في الوضع التجريبي فقط
  ui/
    dom.js  toast.js  modal.js  list-engine.js  nav.js
    icons.js                سجل الأيقونات الوحيد: أسماء دلالية ← SVG (Lucide, ISC)
  features/
    dashboard.js  reports.js  users-admin.js  whatsapp.js  my-account.js
    mailbox.js  about.js  employees.js  employee-accounts.js
    employee-import.js  export-backup.js  payroll.js
  app/
    router.js               سجل الشاشات وتبعيات كل شاشة وحالات التحميل/الخطأ
tests/                      اختبارات Node محلية (منطق نقي + دخان DOM/API + عقود خادم بمحاكاة Apps Script)
docs/architecture.md        شرح معماري قصير
```

الخادم Google Apps Script (`Code.gs`) محلي فقط ولا يُرفع إلى GitHub أبدًا؛
خطوات نشره في مجلد backend المحلي (`LAZY_LOADING_DEPLOY.md`).

## التشغيل والاختبار محليًا

- أي خادم ملفات ثابت: `python3 -m http.server` ثم افتح `index.html`.
- الاختبارات: `npm test` (Node فقط).
- فحص صياغة كل الملفات: `npm run check`، و`npm run lint` (ESLint).
- اختبارات متصفح حقيقي: `npm ci && npx playwright install chromium`
  مرة واحدة، ثم `npm run test:e2e`. الـ API وهمي معترض بالكامل ببيانات
  تجريبية، فلا يُلمس خادم العميل الحقيقي أبدًا.
- بوابة الجودة كاملة محليًا: `npm run quality`
  (صياغة + lint + اختبارات Node + متصفح حقيقي).

## بوابة الجودة قبل النشر

`.github/workflows/quality.yml` يعمل على كل push إلى `main` وكل PR:
فحص صياغة، lint، كل اختبارات Node بما فيها سلامة سلسلة الوحدات
(`tests/module-graph.test.mjs`)، ثم Playwright headless على خادم محلي
بـ API وهمي: تحميل الدخول بلا أخطاء كونسول، جاهزية حارس الإقلاع ومنع
إرسال GET، دخول وهمي، فتح أقسام والأكورديون الأحادي، حفظ وحذف سجل
تجريبي، وخروج. فشل أي خطوة يُفشل البوابة.

حدّ ربط Pages: النشر الحالي من فرع `main` مباشرة، فلا تستطيع البوابة
منعه تقنيًا بعد. لتفعيل الاعتماد الكامل مرة واحدة من إعدادات الريبو:
Settings ← Pages ← Build and deployment ← Source: **GitHub Actions**،
ثم تشغيل workflow يدويًا (workflow_dispatch) فينشر job ‏`deploy-pages`
بعد نجاح البوابة فقط. حتى ذلك الحين: لا يُدفع إلى `main` إلا بعد نجاح
`npm run quality` محليًا ونجاح البوابة على GitHub، وبعد النشر يُتحقق من
محتوى الملفات المنشورة نفسها لا وجودها فقط.

## كيف تضيف قسمًا جديدًا

1. **عرّفه** في `js/domain/modules-registry.js`: أضف مدخلًا في `MODULES`
   (عنوان/`icon` اسم دلالي من `js/ui/icons.js`/مجموعة/`fields` عبر `F(key,label,type,options)`)،
   وأضف مفتاحه لأدوار `ROLE_MODULES` المناسبة. بهذا وحده يعمل كشاشة قائمة
   كاملة (بحث/فلترة/إضافة/تعديل/حذف/استيراد/تصدير) عبر `ui/list-engine.js`،
   ويُجلب عند الطلب مع `employees` تلقائيًا إن كان فيه حقل نوعه `employee`.
2. **الخادم**: أضف المجموعة في `COLLECTIONS` وورقة الشيت وأدوار `ROLE_COLLECTIONS`
   في `Code.gs` المحلي، ثم الصق وانشر إصدارًا جديدًا بنفس رابط `/exec`.
3. **شاشة مخصصة** (اختياري): أنشئ `js/features/<name>.js` بدالة `render<Name>()`،
   وسجّلها في `SCREENS` وتبعياتها في `SCREEN_DEPS` داخل `js/app/router.js`.
4. **تحقق**: `npm test` و`npm run check`، وجرّب القسم بدور مدير وبدور عرض فقط.

ملحوظة كاش: رقم إصدار موحد `?v=26` على كل الاستيرادات الداخلية والديناميكية
ووسم `js/main.js` وملفات CSS والأصول في `index.html` و`css/logo.css`، حتى لا
يختلط كاش قديم بجديد وتبقى الوحدات singleton واحدة. عند أي إصدار جديد استبدل
`v=26` بالرقم التالي في كل ملفات `js/` و`tests/` و`index.html` و`css/logo.css`
دفعة واحدة؛ اختبار في `tests/review-fixes.test.mjs` يفشل إن اختلف رقم واحد.


## الأيقونات

كل أيقونات الواجهة SVG خطية من سجل واحد `js/ui/icons.js` (مسارات بأسلوب
Lucide، رخصة ISC، مضمّنة محليًا بلا CDN): `icon("dashboard", 20)` في القوالب،
و`data-icon="alerts"` في الصفحات الثابتة. لا إيموجي أيقونات ولا SVG مبعثرة؛
إضافة أيقونة = مدخل واحد في `ICONS`، واختبار `tests/icons.test.mjs` يحرسها.
