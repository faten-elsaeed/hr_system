# HR على Supabase — دليل النشر (الخطة المجانية أولًا)

الباك اند كامل محليًا وجاهز للنشر، بنفس عقد الـ API الحالي، فالفرونت لا
يتغير فيه إلا رابط الاتصال. لا أسرار في هذا المجلد إطلاقًا.

## البنية
- `migrations/20270101000000_hr_schema.sql` — 54 جدول Postgres مكتوب الأنواع
  (53 تاب شيت + fingerprint_tokens)، فهارس بحث/فلترة/فرز، RLS مفعّل بلا أي
  سياسة anon/authenticated (الوصول المباشر ممنوع)، وباكت نسخ خاص `hr-backups`.
- `migrations/20270101000100_hr_query_rpc.sql` — استعلام المجموعات داخل
  Postgres: نطاق + بحث + فلتر + فرز + ترقيم + facets + employee_name،
  وعدّادات المجموعات. التنفيذ لـ service_role فقط.
- `migrations/20270101000200_service_role_grants.sql` — منح service_role الصريح.
- `migrations/20270101000300_branches_geofence.sql` — المرحلة الأولى من إعادة
  الهيكلة: توسيع branches (كود/إحداثيات/نطاق بصمة/مدير فرع/مسؤول موارد بشرية/
  هاتف)، employees.branch_id + manager_id، أعمدة موقع attendance، وجدول
  attendance_attempts لمحاولات البصمة المرفوضة خارج النطاق.
- `migrations/20270101000400_requests_approvals.sql` — المرحلة الثالثة:
  توسيع employee_requests (رقم طلب فريد/فرع/حالة اعتماد/حمولة نوعية)،
  جداول approval_chains (سلاسل قابلة للضبط + بذرة افتراضية) و
  approval_steps وdelegations، إعداد المدير العام، ونطاق خطوات الاعتماد
  للموظف وفلترة نطاق التاريخ في استعلام المجموعات.
- `migrations/20270101000500_school_extras.sql` — المرحلة الرابعة والأخيرة:
  school_calendar وteacher_schedule وbonus_deductions (تدخل المسير مرة
  واحدة) وtasks (متأخرة محسوبة) وadmin_decisions وcirculars +
  circular_reads وleave_balance_adjustments، وسياسة annual_leave_days
  (افتراضي 21)، ونطاق تعاميم الموظف حسب الجمهور.
- `functions/hr-api/` — Edge Function واحدة (Deno/TypeScript، بلا تبعيات):
  `index.ts` موزع actions، و`_shared/` مقسمة auth/permissions/collections/
  admin/backup/errors/db/query/util/schema/geo/punch/approvals/school.
- `scripts/migrate-from-backup.mjs` — ترحيل من نسخة JSON الاحتياطية + تحقق عدّ.
- `scripts/create-admin.mjs` — إنشاء/إعادة تعيين المدير الأول.
- `tests/logic.test.mjs` — اختبارات منطق محلية: `node --test supabase/tests/logic.test.mjs`
- `CONTRACT.md` — جرد عقد الـ API المنقول.

## خطوات النشر (عند تجهيز الحساب)
1. إنشاء حساب على supabase.com ثم مشروع جديد باسم `hr-system`، خطة Free،
   وأقرب منطقة للسعودية متاحة وقت الإنشاء (تحقق من القائمة؛ الأقرب عادة
   منطقة أوروبية/آسيوية — سجل ما اخترته). احفظ كلمة مرور قاعدة البيانات
   في مكان آمن عندك، لا تُرسل في الشات.
2. تثبيت Supabase CLI وربط المشروع:
   `supabase link --project-ref <ref>` (الـ ref من رابط المشروع).
3. تشغيل الـ migrations: `supabase db push`
   (أو لصق الملفين بالترتيب في SQL Editor لو CLI غير متاح).
4. نشر الـ function: `supabase functions deploy hr-api --no-verify-jwt`
   (المصادقة بتوكن جلسة النظام نفسه كما في Apps Script).
5. الأسرار (من إعدادات المشروع ← Edge Functions ← Secrets، أو CLI):
   - `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY`: يُحقنان تلقائيًا عادة.
   - `HR_CRON_SECRET`: قيمة عشوائية طويلة تولدها أنت (للمهام المجدولة).
   - اختياري للبريد: `RESEND_API_KEY` + `HR_MAIL_FROM` (ملخص الأخطاء).
   - اختياري فقط لو استوردت جدول users بهاشات Apps Script مباشرة:
     `HR_LEGACY_PEPPER` (تُرقّى الهاشات لـ PBKDF2 عند أول دخول).
6. ترحيل البيانات من أحدث نسخة احتياطية JSON:
   ```
   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<key> \
   node supabase/scripts/migrate-from-backup.mjs HR-backup-....json
   ```
   السكريبت idempotent ويطبع تقرير عدّ لكل جدول. كلمات المرور لا تترحل
   (النسخة بلا أسرار بالتصميم): أنشئ المدير بـ `scripts/create-admin.mjs`
   ثم ولّد/أعد تعيين حسابات الموظفين من النظام نفسه.
7. الجدولة (pg_cron + pg_net من SQL Editor، بعد تفعيل الإضافتين):
   ```sql
   select cron.schedule('hr-daily-backup', '0 23 * * *', $$  -- 02:00 الرياض = 23:00 UTC
     select net.http_post(
       url := 'https://<ref>.supabase.co/functions/v1/hr-api',
       headers := jsonb_build_object('Content-Type','application/json',
         'x-hr-cron-secret','<HR_CRON_SECRET>'),
       body := '{"action":"__cronDailyBackup"}'::jsonb) $$);
   select cron.schedule('hr-error-digest', '0 5 * * *', $$   -- 08:00 الرياض = 05:00 UTC
     select net.http_post(
       url := 'https://<ref>.supabase.co/functions/v1/hr-api',
       headers := jsonb_build_object('Content-Type','application/json',
         'x-hr-cron-secret','<HR_CRON_SECRET>'),
       body := '{"action":"__cronErrorDigest"}'::jsonb) $$);
   ```
   ثم فعّل من بطاقتي النسخ/الأخطاء في النظام (تسجل حالة التفعيل).
8. تجربة قبل التحويل: وجّه نسخة محلية من الفرونت لرابط الـ function
   `https://<ref>.supabase.co/functions/v1/hr-api` في `js/config.js`،
   وسجل دخول وجرّب الأقسام، وقس زمن الريكويستات قبل/بعد على الداتا
   التجريبية (1000 موظف).
9. التحويل: غيّر رابط الاتصال في الفرونت المنشور وارفعه عبر بوابة الجودة.
   الشيت وApps Script يبقيان كما هما للرجوع الفوري (إعادة الرابط القديم).

## الخطة المجانية — حدود تهم العميل
- قاعدة 500MB (تكفي مدرسة 300 موظف بسهولة)، بلا نسخ احتياطي تلقائي من
  Supabase (نسخنا اليومية على Storage تعوض)، والمشروع يوقف بعد أسبوع
  قلة نشاط — خطر في الإجازات الطويلة. Pro ‏(25$/شهر) يلغي الإيقاف ويضيف
  نسخًا تلقائيًا، والترقية على نفس المشروع بلا نقل.
- ملخص الأخطاء البريدي يحتاج مزود بريد (Resend) بمفتاح من عندك؛ بدونه
  التسجيل والبطاقة يعملان والملخص يبلغ «غير مضبوط».

## خطة الرجوع
أي مشكلة بعد التحويل: أعد رابط `js/config.js` لرابط Apps Script القديم
وارفع. البيانات المدخلة على Supabase بعد التحويل لا ترجع تلقائيًا للشيت،
فالتحويل النهائي يكون بعد فترة تشغيل متوازٍ وتجربة كاملة.
