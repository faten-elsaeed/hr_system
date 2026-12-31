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
- الاختبارات: `npm test` (Node فقط، بلا تثبيت حزم).
- فحص صياغة كل الملفات: `npm run check`.
- ESLint/Prettier إعدادات اختيارية (`eslint.config.js` / `.prettierrc.json`) ولا تُفرض على النشر.

## كيف تضيف قسمًا جديدًا

1. **عرّفه** في `js/domain/modules-registry.js`: أضف مدخلًا في `MODULES`
   (عنوان/أيقونة/مجموعة/`fields` عبر `F(key,label,type,options)`)،
   وأضف مفتاحه لأدوار `ROLE_MODULES` المناسبة. بهذا وحده يعمل كشاشة قائمة
   كاملة (بحث/فلترة/إضافة/تعديل/حذف/استيراد/تصدير) عبر `ui/list-engine.js`،
   ويُجلب عند الطلب مع `employees` تلقائيًا إن كان فيه حقل نوعه `employee`.
2. **الخادم**: أضف المجموعة في `COLLECTIONS` وورقة الشيت وأدوار `ROLE_COLLECTIONS`
   في `Code.gs` المحلي، ثم الصق وانشر إصدارًا جديدًا بنفس رابط `/exec`.
3. **شاشة مخصصة** (اختياري): أنشئ `js/features/<name>.js` بدالة `render<Name>()`،
   وسجّلها في `SCREENS` وتبعياتها في `SCREEN_DEPS` داخل `js/app/router.js`.
4. **تحقق**: `npm test` و`npm run check`، وجرّب القسم بدور مدير وبدور عرض فقط.

ملحوظة كاش: رقم إصدار موحد `?v=18` على كل الاستيرادات الداخلية والديناميكية
ووسم `js/main.js` وملفات CSS والأصول في `index.html` و`css/logo.css`، حتى لا
يختلط كاش قديم بجديد وتبقى الوحدات singleton واحدة. عند أي إصدار جديد استبدل
`v=18` بالرقم التالي في كل ملفات `js/` و`tests/` و`index.html` و`css/logo.css`
دفعة واحدة؛ اختبار في `tests/review-fixes.test.mjs` يفشل إن اختلف رقم واحد.
