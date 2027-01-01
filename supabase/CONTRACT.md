# عقد الـ API الحالي (جرد من Apps Script + الفرونت)

النقل إلى Supabase ينفذ نفس العقد حرفيًا: طلب POST واحد
`{action, token, ...}` ورد `{ok, data, error}`، ورسائل خطأ عربية كما هي،
حتى يتغير في الفرونت نقطة الاتصال فقط (`js/config.js`).

## بلا جلسة
| action | مدخلات | مخرجات / قواعد |
|---|---|---|
| `login` | username, password | `{token, user, must_change_password}`؛ دخول الموظف بالهوية/الجوال عند عدم الالتباس؛ قفل 15 دقيقة بعد 5 محاولات؛ جلسة 8 ساعات |
| `logClientError` | message, context, section, severity, app_version, token? | `{done, grouped, capped}`؛ تنقية + تجميع بالبصمة + سقف 200 مجموعة/يوم |
| `fingerprintToken` (mode=verify) | fingerprintToken, employee_id? | `{valid, scope, employee_id}` |
| `attendanceSync` | records[] + fingerprintToken أو جلسة (admin/hr/payroll/manager) | `{done, inserted, updated, skipped, errors, results, total}`؛ مطابقة بالمعرف/الرقم/الهوية/الجوال/البصمة، تحديث بنفس external_id أو موظف+تاريخ |
| GET | — | `{service, status, version, time}` داخل data |

## بجلسة (must_change يمنع الكل عدا changePassword/logout)
| action | مدخلات | قواعد |
|---|---|---|
| `logout` | token | إلغاء الجلسة |
| `bootstrap` | — | كل المجموعات المسموحة كاملة (توافق رجعي) |
| `bootstrapLite` | — | user + settings المفلترة + counts + alert_count + server_version |
| `collections` | collections[], queries/pagination{page,page_size≤200,search,filters{قيمة/ne/in},sort{field,dir},fields,export_all≤10000}, summary?, with_counts? | data + counts + pagination{page,pages,total,facets.status,server_paged} + unknown/denied + alert_count + summary اختياري. البحث/الفلتر/الفرز/الترقيم بعد الصلاحيات والنطاق |
| `save` | collection, row | allowlist حقول؛ internal fields محذوفة؛ deleted_at من العميل مرفوض؛ ملكية الموظف (طلباته/إجازاته/بريده/إقرار عهدته فقط)؛ اعتماد الإجازة/الطلب لا يملكه صاحبه وتغيير جوهري يعيد «قيد الإجراء»؛ نطاق فرع/قسم على الحفظ؛ منع تكرار موظف (هوية/جوال/رقم)؛ موظف: branch_id/manager_id موجودان إن أُرسلا، لا مدير لنفسه ولا دائرة هيكلية، ومزامنة branch/manager النصيين منهما؛ branches: اسم مطلوب، إحداثيات معًا وصحيحة، نطاق 10–5000م، مدير/مسؤول فرع موجودان؛ واتساب يشترط رقم إرسال سعودي؛ إعدادات حساسة مرفوضة؛ إحياء payroll المحذوف بنفس الفترة/الموظف فقط |
| `delete` | collection, id | حذف ناعم؛ الموظف لا يحذف؛ نطاق على الحذف |
| `changePassword` | currentPassword, newPassword | ≥6؛ يلغي بقية الجلسات؛ يرفع must_change |
| `saveUser/deleteUser/resetUserPassword` | row/id/password | admin فقط؛ لا إيقاف/حذف النفس أو آخر admin نشط؛ تغيير صلاحيات يلغي جلسات المستخدم |
| `generateEmployeeAccounts` (+مرادفات) | employee_ids?/employee_id?, include_inactive?, password? | admin/hr؛ PIN مؤقت يظهر مرة + must_change؛ تخطي من له حساب |
| `resetEmployeePin` (+مرادفات) | user_id/id/employee_id/username | admin/hr؛ PIN جديد + إلغاء جلسات |
| `fingerprintToken` | employee_id?, mode=status/revoke, device_name, fingerprint_id | admin/hr؛ الرمز يظهر مرة، يُحفظ مهشّمًا |
| `duplicateEmployees/mergeDuplicateEmployees` | ids[] | admin؛ تجميع بهوية/جوال/رقم، إبقاء الأكمل، نقل المرتبط، حذف ناعم للنسخ |
| `adminBackup` | format | admin؛ payload نسخة كاملة بلا أسرار (تنزيل) |
| `adminBackupNow/Status/InstallTrigger` | — | admin؛ نسخة فورية + حالة آخر نجاح/محاولة + تفعيل اليومي 2 فجرًا الرياض، احتفاظ 14+أسبوعي 8 |
| `adminErrorLog/Review` | page,page_size,search / id | admin؛ عدّادات 24س/7أيام + غير مراجعة + بريد التنبيه |
| `adminErrorDigestInstallTrigger/Now` | — | admin؛ ملخص 8 صباحًا عند أخطاء جديدة فقط، صفر = لا بريد |
| `mobilePunch` | kind=in/out, latitude?, longitude? | بصمة جوال للموظف المرتبط بالحساب لنفسه فقط؛ إن أُرسلت إحداثيات وفرع الموظف (branch_id) له إحداثيات: خارج geofence_radius_m = رفض فيه المسافة والنطاق + تسجيل في attendance_attempts، وداخله قبول مع حفظ الموقع/المسافة وlocation_status=داخل النطاق؛ بلا إحداثيات أو فرع بلا إحداثيات قبول بوسم «بدون تحقق موقع»؛ حضور/انصراف مكرر في اليوم مرفوض؛ التوقيت Asia/Riyadh |

| `approveRequest/rejectRequest` | request_id, comment? | الخطوة الحالية فقط ممن هي عنده (حسابه مرتبط بموظفها)؛ تعليق اختياري للاعتماد ومطلوب معنويًا للرفض؛ تقدّم الحالة وإشعار بريد داخلي لصاحب الطلب والمعتمد التالي؛ الاعتماد النهائي لإجازة ينشئ leave_requests ولسلفة ينشئ loans مرة واحدة (applied_record_id يمنع التكرار) |
| `myApprovals` | — | خطوات بانتظار اعتمادي مع بيانات طلباتها وأصحابها |
| `leaveBalance` | employee_id?, year? | رصيد محسوب: سياسة annual_leave_days (افتراضي 21) + تعديلات موثقة - إجازة سنوية معتمدة تبدأ في السنة؛ المعلّق منفصل. الموظف لنفسه، وadmin/hr/payroll لأي موظف |
| `markCircularRead` | circular_id | تأكيد قراءة مرة واحدة للموظف المرتبط، بشرط أن التعميم موجه له (الكل/فرعه/قسمه) |
| `markBonusInPayroll` | payroll_id, ids[] | admin/hr/payroll: ربط مكافآت/خصومات معتمدة دخلت مسيرًا فعليًا (نفس الموظف والشهر) وتحويلها «دخل المسير» حتى لا تدخل ثانية |

إنشاء `employee_requests` (save) يولّد خطوات اعتماده من سلسلة نوعه في
`approval_chains` (افتراضيًا: إجازة=مدير مباشر←موارد بشرية، إذن/فقدان
بصمة=مدير مباشر، سلفة=مدير مباشر←مدير عام، استقالة=مدير مباشر←موارد
بشرية، الباقي=موارد بشرية): بلا مدير مباشر لموارد الفرع، لا اعتماد للنفس
(يتصعد للأعلى)، التفويض الساري من `delegations` يحوّل الخطوة للبديل،
والخطوة غير القابلة للحل تتخطى بسبب مسجل؛ بلا خطوات منتظرة يُعتمد
تلقائيًا. المدير العام من إعداد `general_manager_employee_id` وإلا أعلى
شجرة صاحب الطلب. `request_no/approval_status/current_step/submitted_at`
يضبطها الخادم فقط. `approval_chains/delegations` collections بصلاحية
admin/hr فقط، و`approval_steps` للعرض (الموظف: خطوات طلباته والمنتظرة
اعتماده) ولا تُكتب إلا بإجراءات الاعتماد.

## الصلاحيات والنطاق
- أدوار: admin (الكل edit) / hr / payroll / manager / viewer (view) / employee
  (ثابتة خادميًا). صلاحيات مخصصة JSON تستبدل الافتراضي، و`users` لا تُمنح
  لغير admin أبدًا، و`reports/my_account` قسما واجهة يُحفظان.
- نطاق فرع/قسم: يرى/يعدل/يحذف سجلات موظفي نطاقه فقط (سجل بلا employee_id
  يمر كما في الأصل). الموظف: سجلاته فقط + بريد موجه له/للكل/لقسمه +
  إعدادات عامة مفلترة.
- settings: مفاتيح حساسة (token/secret/password/pepper) لا تخرج ولا تُحفظ؛
  غير admin يرى المفاتيح العامة فقط.
- audit: آخر 500، شكل `{id,created_at,username,action,entity,entity_id,details}`، لا يُعدل.
- كل كتابة تُدقق في audit_log (قبل/بعد مختصر 1000 حرف).
- أخطاء متوقعة (جلسة/دخول/صلاحية/تحقق) لا تدخل سجل الأخطاء؛ غير المتوقعة
  تُسجل مجمعة بالبصمة منقاة.

collections المرحلة الرابعة: `school_calendar/admin_decisions/circulars`
عرض لكل الأدوار وتعديل admin/hr فقط (الموظف: التعاميم الموجهة لجمهوره
فقط بنطاق SQL)؛ `teacher_schedule` تعديل admin/hr/manager وعرض
payroll/الموظف (جدوله)؛ `bonus_deductions` admin/hr/payroll والموظف
يعرض ما يخصه ولا تُعدل/تُحذف بعد دخول المسير؛ `tasks` تعديل
admin/hr/manager، والموظف يحدث حالة مهمته فقط وحالة «متأخرة» محسوبة من
الاستحقاق؛ `leave_balance_adjustments` admin/hr والموظف يعرض تعديلاته؛
`circular_reads` عرض فقط ولا تُكتب إلا بـ markCircularRead.

- `employeeDirectory`: دليل موظفين آمن (الاسم/القسم/الفرع) لاختيار مستلم البريد الداخلي؛ `mail_unread_count` يأتي مع bootstrapLite/with_counts؛ الإرسال للكل (`recipient_type=all`) للإدارة/شؤون العاملين أو صلاحية بريد صريحة فقط، والخادم يرفضه من الموظف العادي.
- `getRolePermissions`/`saveRolePermissions` (admin فقط): مصفوفة صلاحيات كل دور (عرض/إضافة/تعديل/حذف لكل قسم + صلاحيات خاصة mail_broadcast/approve_requests/generate_payroll) محفوظة في جدول `role_permissions` وتسري فورًا؛ دور admin مقفل كاملًا. صلاحيات مستخدم مخصصة (`users.permissions`) تتجاوز دوره. `bootstrapLite` يرجع `effective_permissions`. يحتاج migration `20270101000600_role_permissions.sql` وإعادة نشر function.
- قاعدة دائمة: أي ميزة جديدة تُضاف لقائمة الصلاحيات (مصفوفة CRUD أو صلاحية خاصة)، وإن كانت لدور افتراضيًا يُعدَّل بذر الدور في الخادم والواجهة معًا.
