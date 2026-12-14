# حزمة برومبتات إصلاح PROGILIC CRM

**مرتبطة بالتقرير:** `PROGILIC_CRM_Technical_Audit_AR.md`  
**تاريخ إعداد الحزمة:** 13 ديسمبر 2026  
**الغرض:** تحويل كل مشكلة في المراجعة إلى برومبت مستقل قابل للنسخ والاستخدام مع وكيل برمجي.

## تعليمات عامة للوكيل البرمجي

تُطبق هذه الشروط على كل برومبت أدناه:

1. اقرأ الملفات الفعلية ذات الصلة قبل اقتراح أو تنفيذ تغيير.
2. لا تعدل ملفات غير مرتبطة بالمشكلة.
3. لا تستخدم Firebase Production أو Cloudflare Production في الاختبار إلا بعد موافقة صريحة وخطة نشر/رجوع.
4. لا تعرض Secrets أو Tokens أو Password Hashes في Logs أو التقارير.
5. لا تعتبر الاختبار النصي الذي يبحث عن اسم دالة بديلاً عن اختبار السلوك الحقيقي.
6. أضف اختبارات Regression لكل إصلاح.
7. قدم ملخص الملفات المعدلة والسبب والأوامر ونتائج الاختبارات.
8. لا تدّع نجاح Build أو Tests أو Deployment إلا إذا شغّلت الأمر فعلياً وأظهرت نتيجته.

---

# P0-01 — Firestore Security & Staff RBAC

## البرومبت 1A — التشخيص وتصميم نموذج الصلاحيات (قراءة فقط)

```text
أنت مهندس أمن متخصص في Firebase Authentication وCloud Firestore RBAC.

نفّذ تشخيصاً كاملاً لنموذج الهوية والصلاحيات في PROGILIC CRM.

الملفات الأساسية:
- firestore.rules
- firebase.json
- firebase-applet-config.json
- src/firebase/config.js
- src/firebase/service.js
- src/state/store.js
- src/business/employeeService.js
- src/business/actions/staffActions.js
- server/staffSession.js
- server/pushCore.js
- docs/SECURITY_AND_AUTHORIZATION.md
- tests/unit/firestore-rules-audit.test.js
- tests/unit/permissions-enforcement.test.js

المشكلة المعروفة:
قواعد Firestore في بعض المسارات تعتمد على isOwner(userId)، بينما المشروع يصف مساحة عمل متعددة الموظفين داخل Firebase UID واحد للمستأجر. دوال Schema Validation موجودة لكنها غير مستدعاة في شروط السماح التي تمت مراجعتها.

المطلوب:
1. ارسم جميع مسارات القراءة والكتابة والحذف لكل Collection.
2. حدد العمليات التي ينفذها المتصفح مباشرة عبر Firestore SDK.
3. حدد كل مكان تعتمد فيه الحماية على hasPermission() داخل JavaScript فقط.
4. تحقق من الحقول الحساسة في Employee Documents ومن أين تُقرأ وتُكتب.
5. حدد هل يمكن لكل موظف قراءة وثائق موظفين آخرين تحت UID المستأجر الحالي.
6. قارن نموذجين:
   أ. Firebase Auth UID مستقل لكل موظف مع tenantId وcustom claims/صلاحيات موثوقة.
   ب. Backend-for-Frontend يتولى عمليات البيانات الداخلية بعد تحقق جلسة الموظف.
7. قارن تعقيد الهجرة والتوافق مع الكود الحالي ومخاطر الانقطاع.
8. أنشئ Permission Matrix تربط كل Collection بكل عمليات Read/Create/Update/Delete.
9. أنشئ Threat Model يشرح تجاوز الواجهة عبر طلب Firestore مباشر.
10. قدم قراراً معمارياً موصى به وخطة انتقال دون كسر بيانات الإنتاج.

القيود:
- قراءة فقط؛ لا تعدل أي ملف.
- لا تتصل بقاعدة الإنتاج ولا تنفذ أي Write/Delete.
- لا تفترض أن JavaScript UI Permission تمثل حد أمان.
- لا تعتبر تعريف دوال isValid* دليلاً على استدعائها.

معيار القبول:
يحتوي التقرير على كل مسار Firestore، وهوية كل نوع مستخدم، ومصدر الصلاحية الموثوق، وخطة هجرة قابلة للاختبار.
```

## البرومبت 1B — تنفيذ إعادة تصميم RBAC

```text
نفّذ الإصلاح الأمني لنموذج هوية الموظفين وقواعد Firestore في PROGILIC CRM بناءً على قرار التصميم المعتمد في تقرير التشخيص.

الملفات الأساسية:
- firestore.rules
- firebase.json
- src/firebase/config.js
- src/firebase/service.js
- src/state/store.js
- src/business/employeeService.js
- src/business/actions/staffActions.js
- server/
- functions/api/
- docs/SECURITY_AND_AUTHORIZATION.md

النتيجة المطلوبة:
1. منع أي موظف من تجاوز صلاحياته باستخدام Firestore SDK مباشرة.
2. ربط كل عملية بيانات بهوية موظف موثوقة.
3. حماية وثائق الموظفين وحقول passwordHash/passwordSalt.
4. فصل Read/Create/Update/Delete لكل Collection ولكل صلاحية.
5. تطبيق Schema Validation وField Allowlisting فعلياً داخل Rules أو Backend حسب النموذج المعتمد.
6. جعل Activities غير قابلة للتعديل غير المصرح به بعد تسجيلها.
7. عدم الثقة في actorStaffId أو role أو permissions أو tenantId إذا أرسلها المتصفح دون تحقق خادمي.
8. منع الموظف من رفع صلاحياته أو تغيير tenantId أو role مباشرة.
9. تحديث الوثائق لتطابق التنفيذ.

القيود:
- لا تفقد صلاحيات الموظفين الحالية.
- لا تسمح للمدير العام بفقدان الوصول أثناء الهجرة.
- لا تضع سرّاً أو كلمة مرور داخل Frontend.
- لا تنشر Rules إلى Production ضمن هذا الإصلاح.
- لا تغير Schema أو معرفات العملاء دون Migration منفصلة.
- لا تعدل وحدات غير مرتبطة بالمشكلة.

معيار القبول:
- الموظف بلا clients.view لا يستطيع قراءة العملاء مباشرة عبر SDK.
- الموظف بلا credits.view لا يستطيع قراءة المستحقات مباشرة.
- الموظف لا يستطيع قراءة Password Hash/Salt لموظفين آخرين.
- الموظف لا يستطيع منح نفسه GERANT.
- الطلب غير المصرح به يرفضه مصدر الحماية الحقيقي وليس الواجهة فقط.
- لا توجد قاعدة سماح واسعة تتجاوز القيود الدقيقة.
```

## البرومبت 1C — اختبارات Security Rules وRBAC

```text
أنشئ اختبارات أمنية سلوكية فعلية لنموذج Firestore RBAC الجديد.

استخدم Firebase Emulator و@firebase/rules-unit-testing، أو اختبارات Backend حقيقية إذا تم اعتماد Backend-for-Frontend.

اختبر على الأقل:
1. Unauthenticated access.
2. Cross-tenant reads/writes.
3. موظف لديه Read فقط يحاول Update/Delete.
4. موظف بلا credits.view يحاول قراءة credits.
5. موظف يحاول قراءة passwordHash/passwordSalt.
6. موظف يحاول رفع نفسه إلى GERANT.
7. تزوير actorStaffId أو role أو permissions.
8. تعديل Activity قديم.
9. إدخال حقول غير موجودة في Schema.
10. تجاوز قيود الواجهة بطلب Firestore SDK مباشر.
11. محاولة الوصول إلى وثائق Push Device لموظف آخر.
12. محاولات الوصول إلى Notifications وPushOutbox خارج صلاحياتها.

القيود:
- لا تستخدم اختبارات نصية فقط لفحص وجود أسماء الدوال.
- لا تستخدم بيانات الإنتاج.
- لا تختبر واجهة JavaScript بدلاً من Firestore Rules الفعلية.

معيار القبول:
كل محاولة غير مصرح بها تفشل من المصدر الأمني الحقيقي، وتوجد اختبارات Regression لكل مسار حساس.
شغّل الاختبارات وسجل الأوامر والناتج الفعلي.
```

---

# P0-02 — إزالة Default Gérant Credential وترقية Password Hashing

## البرومبت 2A — التشخيص

```text
راجع دورة تأسيس أول حساب GERANT وتخزين كلمات المرور في PROGILIC CRM.

الملفات:
- src/constants/index.js
- src/business/storage.js
- src/business/actions/staffActions.js
- src/business/employeeService.js
- src/utils/crypto.js
- src/firebase/service.js
- server/staffSession.js
- الاختبارات المرتبطة بالموظفين والمصادقة.

المشكلة المعروفة:
createDefaultGerant() يضم Hash/Salt ثابتين لكلمة المرور 'admin' ويمنح الحساب ALL_PERMISSIONS. مسار مزامنة الموظفين ينشئ Gérant افتراضياً عند عدم وجود وثائق موظفين. كما أن Password Hashing يستخدم SHA-256 مرة واحدة وgenerateSalt() لديه fallback يعتمد Math.random().

المطلوب:
1. تتبع كل مسارات إنشاء GERANT وتسجيل دخوله وتغيير كلمة مروره.
2. تحديد هل تُفرض إعادة تعيين كلمة المرور الافتراضية في أول دخول.
3. تحديد مسارات Migration القديمة.
4. تقييم مخاطر Hashing الحالي وSalt fallback.
5. اقتراح First-Admin Enrollment آمن ومتوافق مع نموذج الهوية المعتمد.

القيود:
- قراءة فقط.
- لا تعدل أو تعطل حسابات موجودة.
- لا تطبع Password Hash أو Salt حقيقي من قاعدة إنتاج.

معيار القبول:
خطة تنفيذ موثقة لا تسمح ببقاء Default Credential وتوضح طريقة انتقال الحسابات الحالية دون فقدان الوصول.
```

## البرومبت 2B — الإصلاح

```text
أصلح نظام تأسيس أول حساب Gérant وتخزين كلمات المرور في PROGILIC CRM.

الملفات:
- src/constants/index.js
- src/business/storage.js
- src/business/actions/staffActions.js
- src/business/employeeService.js
- src/utils/crypto.js
- server/staffSession.js
- src/firebase/service.js

المطلوب:
1. إزالة أي كلمة مرور افتراضية ثابتة أو Hash/Salt معروف لحساب GERANT.
2. بناء First-Admin Enrollment آمن.
3. عدم إنشاء حساب كامل الصلاحيات يمكن الدخول إليه بكلمة مرور عامة.
4. فرض إعداد كلمة مرور أولية موثوقة قبل تفعيل الحساب.
5. اعتماد Password KDF مناسب مثل Argon2id أو scrypt أو PBKDF2 بإعدادات قوية على الخادم.
6. استخدام CSPRNG فقط لإنشاء Salt، والفشل الآمن إذا لم يتوفر.
7. إضافة Migration آمنة لحسابات SHA-256 القديمة، أو إجبارها على Reset Password.
8. عدم إتاحة Hashes/Salt للموظفين غير المخولين.
9. إضافة حماية من محاولات التخمين المتكررة.

القيود:
- لا تفقد حسابات الموظفين وصلاحياتهم.
- لا تخزن كلمات المرور النصية.
- لا تستخدم Math.random لأي قيمة أمنية.
- لا تنفذ Migration على الإنتاج مباشرة.
- لا تكسر جلسات الموظفين دون خطة انتقال واضحة.

معيار القبول:
- 'admin' لا تسمح بالدخول إلى أي حساب جديد.
- لا يوجد Default Credential ثابت في الكود.
- لا يستخدم تخزين كلمات المرور SHA-256 أحادي التمريرة.
- الحسابات القديمة تُرحّل أو تجبر على Reset بطريقة موثقة.
- اختبارات تغطي Enrollment/Login/Reset/Migration/Lockout.
```

## البرومبت 2C — تدقيق الحسابات الحالية دون تعديل

```text
أنشئ تقريراً آمناً للحسابات الموجودة حالياً في PROGILIC CRM لتحديد من يستخدم:
- Default Credential.
- Known Hash/Salt.
- SHA-256 legacy password hash.
- Salt ثابت أو غير صالح.
- Password Hash أو Salt مفقود.

لا تعدل قاعدة البيانات ولا تعطّل الحسابات.

المطلوب:
1. إنشاء تقرير يحدد الحسابات المتأثرة دون طباعة Hash/Salt.
2. تحديد الإجراء المقترح لكل حساب: Migration أو Reset أو مراجعة يدوية.
3. التأكد من عدم إعادة إنشاء Gérant افتراضي عند إعادة تشغيل التطبيق.
4. تقديم خطة Rollback آمنة.

معيار القبول:
لا تكشف أي كلمة مرور أو Hash أو Salt في التقرير أو Logs، ولا يحدث أي Write إلى البيانات.
```

---

# P0-03 — إصلاح Backup & Restore

## البرومبت 3A — تشخيص كامل لدورة النسخ

```text
أنت مهندس متخصص في Backup/Restore وFirestore Data Recovery.

نفّذ تشخيصاً كاملاً لدورة النسخ الاحتياطي في PROGILIC CRM.

الملفات:
- src/business/idbStorage.js
- src/business/backupService.js
- src/business/actions/backupActions.js
- src/business/storage.js
- src/business/purgeService.js
- src/business/timelineService.js
- src/firebase/service.js
- firestore.rules
- firebase-blueprint.json

المطلوب:
1. تتبع كل إنشاء Backup: يدوي، تلقائي، وما قبل العمليات الخطيرة.
2. تحديد ما يُحفظ محلياً وما يُحفظ سحابياً.
3. تحديد مسارات القراءة والاسترجاع والحذف والتنزيل.
4. تحديد كل دالة تعيد success دون تخزين فعلي.
5. فحص تعامل `loadBackupsList()` مع getBackups وgetTenantBackups.
6. تحليل أثر شرط 250 عميلاً على محتوى النسخة.
7. حساب حجم Backup ومقارنته بحد وثيقة Firestore.
8. تحديد ماذا يحدث عند فشل جزء من Backup/Restore.
9. تحديد ما إذا كانت النسخ التلقائية تُرفع للسحابة في كل مساراتها.
10. تصميم نموذج موحد للنسخ الكبيرة باستخدام Chunks أو Object Storage مع Manifest وChecksum.

القيود:
- قراءة فقط؛ لا تعدل ملفات أو بيانات.
- لا تحذف أو تغير سجلات.
- لا تعتبر console.log أو return true دليلاً على التخزين.
- لا تعتبر نسخة Backup ناجحة قبل اختبار Restore كامل.

معيار القبول:
تقرير يوضح كل مسار ونتيجته الفعلية ومصدر التخزين وخطة إصلاح قابلة للاختبار.
```

## البرومبت 3B — تنفيذ النظام الموحد

```text
أصلح نظام النسخ الاحتياطي والاسترجاع في PROGILIC CRM وفق تقرير التشخيص المعتمد.

الملفات الأساسية:
- src/business/idbStorage.js
- src/business/backupService.js
- src/business/actions/backupActions.js
- src/business/storage.js
- src/business/purgeService.js
- src/firebase/service.js
- firebase-blueprint.json
- firestore.rules

المطلوب:
1. اعتماد مصدر تخزين دائم وواضح للنسخ.
2. ربط النسخ اليدوية والتلقائية ونسخ ما قبل العمليات الخطيرة بنفس مسار الحفظ.
3. إصلاح loadBackupsList() لقراءة النسخ من المصدر المعتمد.
4. إصلاح restoreFromBackup() لاسترجاع النسخة الكاملة من مصدرها الفعلي.
5. إصلاح حذف النسخ بحيث يحذف النسخة الحقيقية.
6. إزالة No-Op أو استبداله بتخزين حقيقي، مع نتيجة صريحة عند الفشل.
7. عدم إسقاط بيانات العملاء عند تجاوز 250 عميلاً.
8. تقسيم النسخ الكبيرة إلى Chunks أو Object Storage مع Manifest.
9. إضافة Checksum وSchema Version وعدد السجلات وحجم البيانات.
10. جعل الاسترجاع قابلاً للاستئناف والتحقق.
11. عدم تسجيل BACKUP_CREATED إلا بعد اكتمال الحفظ والتحقق.
12. عدم حذف النسخة القديمة قبل نجاح النسخة الجديدة والتحقق منها.

القيود:
- لا تضع Snapshot كبيرة داخل وثيقة Firestore واحدة تتجاوز 1 MiB.
- لا تغير معرفات العملاء أو البرامج أو التذاكر.
- لا تحذف النسخ القديمة ضمن Migration تلقائية.
- لا تعدل وحدات CRM غير المرتبطة بالنسخ.

معيار القبول:
- النسخ اليدوية والتلقائية محفوظة فعلياً.
- القائمة تعرض النسخ الصحيحة.
- يمكن استرجاع نسخة تحتوي أكثر من 250 عميلاً.
- فشل أي Chunk يظهر كفشل حقيقي.
- النسخة القديمة تبقى سليمة عند فشل إنشاء الجديدة.
```

## البرومبت 3C — اختبارات Backup/Restore

```text
أنشئ اختبارات Backup/Restore متكاملة للمشروع باستخدام Firebase Emulator أو Mock دقيق ومحدود.

اختبر:
- 5 عملاء.
- 250 عميلاً.
- 251 عميلاً.
- 500 عميل.
- Backup بحجم يتطلب عدة Chunks.
- فشل رفع Chunk واحد.
- فشل قراءة Chunk واحد.
- انقطاع الاتصال أثناء Restore.
- إعادة تشغيل التطبيق أثناء Restore.
- حذف Backup موجود.
- استرجاع Schema Version قديم.
- إعادة المحاولة دون تكرار السجلات.

تحقق من:
1. عدد العملاء.
2. البرامج والتذاكر والمتطلبات والاتصالات.
3. الإحصائيات.
4. nid/ID sequence.
5. Checksum.
6. عدم تكرار الوثائق.
7. عدم حذف البيانات الأصلية عند فشل Restore.

القيود:
- لا تستخدم بيانات الإنتاج.
- لا تعتبر وجود ملف Backup اختبار نجاح.

معيار القبول:
تنجح دورة Backup → Read → Restore → Integrity Check في كل الحالات، وتفشل بوضوح عند تلف أي جزء.
```

---

# P1-04 — ربط Firebase CLI بقاعدة Firestore المسماة

```text
راجع وصحح ربط Firebase CLI بقاعدة Firestore التي يستخدمها PROGILIC CRM.

الملفات:
- firebase.json
- firebase-applet-config.json
- src/firebase/config.js
- docs/CLOUDFLARE_DEPLOYMENT.md

قاعدة البيانات المعلنة في التطبيق:
ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7

المشكلة:
src/firebase/config.js يهيئ Firestore باستخدام databaseId محدد، بينما firebase.json لا يربط firestore.rules صراحةً بقاعدة البيانات المسماة.

المطلوب:
1. تحديد ما إذا كانت هناك قاعدة افتراضية وقاعدة مسماة في المشروع.
2. إعداد firebase.json بصيغة قواعد بيانات متعددة عند الحاجة.
3. ربط firestore.rules بقاعدة البيانات الصحيحة.
4. تحديث تعليمات النشر.
5. إضافة خطوة تحقق من Database ID قبل النشر.
6. توضيح الأمر الصحيح لنشر قواعد قاعدة واحدة دون نشر غير مقصود إلى قواعد أخرى.

القيود:
- لا تنشر Rules على الإنتاج أثناء هذا الإصلاح.
- لا تستبدل databaseId داخل التطبيق دون سبب.
- لا تحذف أي قاعدة بيانات.
- لا تغير محتوى قواعد Firestore في هذا البرومبت؛ عالج ربطها فقط.

معيار القبول:
يتطابق Database ID بين التطبيق وfirebase.json ودليل النشر، ويظهر اختبار/أمر تحقق قاعدة النشر المستهدفة بوضوح.
```

---

# P1-05 — تأمين `/api/ai`

## البرومبت 5A — تشخيص Threat Model

```text
راجع endpoint functions/api/ai.js مع:
- src/business/ai/aiGateway.js
- src/business/ai/actionDispatcher.js
- server/staffSession.js
- server/pushCore.js
- docs/SECURITY_AND_AUTHORIZATION.md

حدد نموذج مصادقة وحدود استخدام مناسباً لطلبات Gemini من واجهة CRM.

تحقق من:
- Firebase ID Token.
- Staff Session.
- صلاحية ai.execute_actions.
- Tenant Isolation.
- Body Size وPrompt Size.
- Conversation History Size.
- Rate Limiting.
- Quota per Staff/Tenant.
- API Key Exposure.
- Error Handling.
- External Cloudflare Access/WAF assumptions.

لا تعدل الملفات أو الإعدادات.

معيار القبول:
Threat Model يوضح كل حد ثقة ومصدر إثبات الهوية وقيود الاستهلاك المطلوبة، ويفصل حماية الكود عن إعدادات Cloudflare الخارجية غير المتحققة.
```

## البرومبت 5B — تنفيذ الحماية

```text
أمّن functions/api/ai.js باعتباره endpoint مدفوعاً يستهلك Gemini API.

الملفات:
- functions/api/ai.js
- src/business/ai/aiGateway.js
- server/staffSession.js
- server/pushCore.js
- وثائق AI والأمان

المطلوب:
1. رفض الطلبات غير المصادق عليها.
2. التحقق من هوية المستأجر والموظف من مصدر موثوق.
3. التحقق من الصلاحية المطلوبة قبل تشغيل المساعد أو أي قدرات تنفيذ.
4. إضافة Rate Limit لكل موظف ومستأجر.
5. إضافة Quota/Usage Accounting.
6. تحديد أقصى Body Size وMessage Size وHistory Size وContext Size.
7. منع استهلاك API Key من طرف غير مصرح به.
8. إرجاع أخطاء موحدة لا تكشف API Key أو تفاصيل داخلية حساسة.
9. تسجيل الاستهلاك بطريقة لا تسجل بيانات العملاء الحساسة.
10. حماية endpoint من الطلبات المتكررة والمسيئة.

القيود:
- لا تضع GEMINI_API_KEY في Frontend.
- لا تعتمد على actorStaffId أو permissions يرسلها العميل.
- لا تغير منطق Dispatcher غير المرتبط بالحماية.
- لا تسجل Prompt كامل إذا كان يحتوي على بيانات عملاء حساسة.

معيار القبول:
الطلب غير المصادق عليه مرفوض؛ الموظف بلا الصلاحية مرفوض؛ الطلب المتجاوز للحجم يعاد له 413؛ الطلب المتجاوز للمعدل/الحصة يعاد له 429؛ والطلب المصرح يصل إلى Gemini بنجاح.
```

---

# P1-06 — منع DOM XSS في AI Assistant Widget

```text
نفّذ Security Fix لمشكلة DOM XSS في AI Assistant Widget.

الملفات:
- src/presentation/ai/assistantWidget.js
- src/business/ai/aiGateway.js
- src/business/ai/actionDispatcher.js
- src/business/ai/prompts.js

المواضع المعروفة:
- result.summary
- result.plan[]
- execution.message

المطلوب:
1. حصر جميع القيم الديناميكية التي تدخل HTML Templates أو innerHTML.
2. منع إدراج نص غير موثوق مباشرة عبر innerHTML.
3. استخدام textContent أو DOM APIs آمنة للنصوص.
4. استخدام Sanitizer موثوق فقط عندما تكون هناك حاجة فعلية لعرض HTML/Markdown.
5. مراجعة أسماء العملاء ورسائل الأخطاء والحقول الديناميكية الأخرى.
6. مراجعة قيم CSS/Style الديناميكية وعدم السماح بحقنها من قيم غير موثوقة.
7. الحفاظ على مظهر ووظائف المساعد الحالية.
8. إضافة XSS Regression Tests.

اختبر على الأقل:
<img src=x onerror=alert(1)>
<script>alert(1)</script>
<svg onload=alert(1)>
</strong><img src=x onerror=alert(1)>

القيود:
- لا تزيل وظائف Markdown أو التنسيق إن كانت مطلوبة؛ نفذها بطريقة آمنة.
- لا تستخدم Regex باعتباره HTML Sanitizer عاماً.
- لا تغير منطق CRM غير المرتبط بالمشكلة.

معيار القبول:
تظهر كل النصوص الخارجية كنصوص آمنة، ولا ينفذ JavaScript بسبب محتوى المستخدم أو AI.
```

---

# P1-07 — حماية Staff Session من LocalStorage

```text
أصلح تخزين X-Staff-Session في PROGILIC CRM.

الملفات:
- src/business/notificationService.js
- server/staffSession.js
- server/pushCore.js
- functions/api/push/[route].js
- docs/SECURITY_AND_AUTHORIZATION.md

المشكلة:
notificationService.js يحفظ رمز الجلسة في localStorage ويسترجعه، بينما التوثيق يقول إن الرمز يبقى في ذاكرة JavaScript فقط.

المطلوب:
1. تحديد هل استمرار جلسة الموظف بعد Reload مطلوب وظيفياً.
2. إزالة token من localStorage وsessionStorage إذا لم يكن الاستمرار مطلوباً.
3. إذا كان الاستمرار مطلوباً، تصميم HttpOnly Secure SameSite Cookie مع CSRF controls، أو آلية مكافئة لا يمكن لJavaScript قراءة سر الجلسة منها.
4. الحفاظ على sessionVersion وRevocation.
5. تنظيف الجلسة عند Logout وStaff Switch وTenant Sign-out.
6. تحديث التوثيق ليتطابق مع التنفيذ.
7. مراجعة أثر هذا التغيير على Web Push وBackground Recovery.

القيود:
- لا تخزن Session Token قابلاً للقراءة من JavaScript.
- لا تجعل الجلسة دائمة بلا انتهاء أو إلغاء.
- لا تكسر تبديل الموظفين على الجهاز المشترك.
- لا تقلل التحقق الخادمي.

معيار القبول:
- لا يمكن قراءة Staff Session Token من JavaScript.
- Logout ينهي الجلسة.
- Switch Staff لا يترك الجلسة السابقة فعالة على الجهاز.
- تغيير كلمة المرور أو الدور أو الصلاحية يبطل الجلسات السابقة.
- اختبارات Refresh/Logout/Switch/Revocation ناجحة.
```

---

# P2-08 — توحيد AI Intents وDispatcher وحل الكيانات

```text
وحّد عقد AI Assistant مع الإجراءات الفعلية في PROGILIC CRM.

الملفات:
- src/business/ai/prompts.js
- src/business/ai/actionDispatcher.js
- src/business/ai/localIntentParser.js
- src/business/ai/entityResolver.js
- src/presentation/ai/assistantWidget.js
- src/constants/index.js
- firestore.rules
- firebase-blueprint.json

المطلوب:
1. إنشاء Canonical Action Registry واحد.
2. التأكد أن كل Intent يعلنه SYSTEM_PROMPT له Dispatcher فعلي.
3. تعطيل أو إزالة النوايا غير المدعومة حتى تنفيذها.
4. توحيد حالات العملاء والأولويات والقيم المرجعية مع Schema المعتمد.
5. جعل العميل المحدد صراحة في الطلب يتقدم على S.selId.
6. استخدام Entity Resolver عند ذكر اسم العميل.
7. طلب توضيح عند وجود أكثر من نتيجة محتملة.
8. تأكيد صريح قبل العمليات الحساسة مثل الحذف.
9. توحيد Online AI وLocal Intent Parser دون إعطاء قدرات وهمية للوضع المحلي.
10. اختبار جميع الـIntents المعلنة وغير المدعومة.

القيود:
- لا تخترع إجراءات لمجرد أن النموذج أرجع Intent.
- لا تسمح للنموذج بتنفيذ Action غير موجود في Registry.
- لا تحذف قدرات CRM الحالية.
- لا تغير حالات العملاء في قاعدة البيانات دون Migration.

معيار القبول:
لكل Intent حالة تنفيذ أو رفض واضحة؛ وعند تحديد العميل A وطلب عملية على B يجب أن يستهدف B؛ والحالة غير المدعومة لا تتجاوز Dispatcher.
```

---

# P2-09 — إصلاح ترتيب وسائط `logActivity()` من AI Dispatcher

```text
أصلح استدعاء logActivity من AI Action Dispatcher.

الملفات:
- src/business/ai/actionDispatcher.js
- src/business/timelineService.js
- src/firebase/service.js

المشكلة:
actionDispatcher.js يمرر كائن { source, confidence, prompt } كوسيط خامس إلى logActivity، بينما توقيع الدالة هو:
logActivity(clientId, type, title, description, source = 'local', meta = {})

المطلوب:
1. تصحيح ترتيب الوسائط.
2. استخدام source نصي صالح ومتوافق مع Activity Source values.
3. تمرير confidence وprompt وorigin داخل meta في الوسيط السادس.
4. التأكد من وصول metadata إلى Firestore.
5. التأكد من عدم ظهور '[object Object]' كمصدر للنشاط.
6. إضافة Regression Test للاستدعاء والحفظ.

القيود:
- لا تغير توقيع logActivity لجميع المستهلكين دون Migration مدروسة.
- لا تغير ActivityType.
- لا تغير مسارات الأنشطة الأخرى.

معيار القبول:
سجل نشاط AI يحتوي source نصياً صالحاً وmeta تشمل origin/confidence/prompt، ويثبت الاختبار شكل الوثيقة المخزنة.
```

---

# P2-10 — حذف العميل على دفعات آمنة

```text
أصلح deleteClientTransaction() لدعم العملاء ذوي عدد كبير من السجلات الفرعية.

الملف الأساسي:
src/firebase/service.js

المشكلة:
يتم جمع جميع وثائق programs/issues/requirements/contacts داخل WriteBatch واحدة دون تقسيم. حد Firebase JavaScript WriteBatch هو 500 عملية كتابة.

المطلوب:
1. تقسيم عمليات الحذف إلى دفعات أصغر من الحد الأقصى مع هامش أمان.
2. إضافة Deletion State أو Manifest لتتبع التقدم.
3. جعل العملية Idempotent وقابلة للاستئناف.
4. عدم حذف الوثيقة الرئيسية قبل التأكد من اكتمال حذف الوثائق الفرعية.
5. تحديث الإحصائيات بعد اكتمال العملية فقط.
6. تسجيل فشل كل دفعة دون إخفائه.
7. تحديد سلوك واضح عند انقطاع الاتصال أو إعادة تشغيل التطبيق.

القيود:
- لا تدّع Atomicity كاملة عبر عدة Batches.
- لا تحذف سجلات خارج العميل المستهدف.
- لا تغير معرفات الوثائق الفرعية.
- لا تنفذ الحذف على قاعدة الإنتاج أثناء الاختبارات.

معيار القبول:
اختبارات حذف عميل لديه 501 و1000 و2000 سجل فرعي تنجح؛ ويمكن استئناف العملية بعد فشل دفعة دون تكرار ضار أو فساد الإحصائيات.
```

---

# P2-11 — Pagination وReal-time Listeners للعملاء

```text
حسّن تحميل العملاء والمزامنة اللحظية في PROGILIC CRM دون كسر وظائف CRM.

الملفات:
- src/business/storage.js
- src/firebase/service.js
- src/state/store.js
- src/presentation/render-core.js
- src/presentation/render-views.js
- src/business/searchIndex.js
- اختبارات العملاء والمزامنة

المشكلة:
مسار onSnapshot الرئيسي يستمع إلى مجموعة clients كاملة دون limit، رغم وجود getClientsPage() باستخدام cursor pagination.

المطلوب:
1. تحديد الشاشات التي تحتاج كل العملاء والشاشات التي تحتاج صفحة واحدة فقط.
2. اعتماد cursor-based pagination للقوائم الكبيرة.
3. استخدام Real-time listeners محدودة للصفحة أو العميل المفتوح.
4. المحافظة على البحث والتصفية والترتيب.
5. تصميم تحديث الإحصائيات دون تحميل كل الوثائق.
6. تحديث Search Index مع الصفحات المحملة.
7. معالجة Pending Writes وLocal Cache دون فقد تغييرات المستخدم.
8. إضافة قياسات عدد الوثائق المقروءة والذاكرة ووقت تحميل الصفحة.

القيود:
- لا تحذف البحث أو التصفية.
- لا تستخدم offset pagination إذا أمكن cursor pagination.
- لا تجعل تغيير الصفحة يفقد الكتابات غير المتزامنة.

معيار القبول:
تحميل الصفحة الأولى لا يقرأ كل العملاء؛ التنقل بين الصفحات صحيح؛ التغييرات تظهر للمستخدمين المناسبين؛ اختبارات الأداء تقارن 100 و1000 و5000 عميل.
```

---

# P2-12 — تحديث نماذج Gemini

```text
حدّث إعدادات Gemini في PROGILIC CRM إلى نماذج مدعومة حالياً عبر Gemini Developer API.

الملفات:
- functions/api/ai.js
- src/business/ai/aiGateway.js
- src/business/ai/prompts.js
- docs/CLOUDFLARE_DEPLOYMENT.md
- اختبارات AI

المشكلة:
modelsToTry يحتوي على gemini-2.5-flash وgemini-2.0-flash، وهما معرفان قديمان وفق دورة حياة النماذج المنشورة.

المطلوب:
1. التحقق من النماذج المتاحة حالياً لهذا المشروع وعلى Gemini Developer API تحديداً.
2. عدم الاعتماد على نموذج متوقف كـFallback.
3. اختيار نموذج أساسي واحتياطي يدعمان الوظائف المطلوبة.
4. اختبار responseMimeType وresponseSchema مع النماذج المختارة.
5. اختبار Structured Output وJSON Parsing وIntent Extraction.
6. اختبار Rate Limits وUnavailable وInvalid Model وQuota errors.
7. توثيق طريقة تحديث معرف النموذج دون تغيير Dispatcher.
8. تنفيذ Smoke Test فعلي باستخدام Secret من بيئة آمنة، دون طباعته.

القيود:
- لا تستبدل أسماء النماذج عشوائياً.
- لا تفترض أن Gemini API وFirebase AI Logic لهما نفس التوجيه أو دورة الدعم.
- لا تعرض API Key.
- لا تنفذ طلبات مكلفة متكررة في الاختبار.

معيار القبول:
استجابة فعلية ناجحة من النموذج الأساسي والاحتياطي عبر endpoint المستخدم، ومخرجات Structured Output متوافقة مع Dispatcher.
```

---

# P2-13 — تأمين Vite Dev Server وPreview

```text
أمّن إعداد Vite Development وPreview في PROGILIC CRM.

الملف:
vite.config.js

المشكلة:
server وpreview يستخدمان host: '0.0.0.0' وallowedHosts: true.

المطلوب:
1. جعل localhost هو الإعداد الافتراضي.
2. حصر allowedHosts في أسماء موثوقة وصريحة.
3. إضافة متغير بيئة منفصل لتفعيل LAN عند الحاجة.
4. عدم السماح بأي Host عشوائي.
5. فصل إعداد Dev عن Preview عند الحاجة.
6. المحافظة على المنفذ 3000 إذا كان ذلك مطلوباً لبقية النظام.
7. توثيق طريقة LAN الآمنة.

القيود:
- لا تغير إعدادات Build غير المرتبطة.
- لا تعطل Cloudflare Pages.
- لا تستخدم allowedHosts: true كحل دائم.

معيار القبول:
يعمل Dev محلياً؛ يُرفض Host غير مسموح؛ لا يُفتح LAN إلا عند تفعيله صراحةً وبقائمة Hosts محددة.
```

---

# P3-14 — توحيد التوثيق والإعدادات والملفات غير الصالحة

```text
نفّذ Documentation and Configuration Consistency Audit لمشروع PROGILIC CRM.

الملفات:
- README.md
- package.json
- bun.lock
- .env.example
- build-summary.json
- firebase.json
- firebase-applet-config.json
- docs/CLOUDFLARE_DEPLOYMENT.md
- docs/SECURITY_AND_AUTHORIZATION.md
- docs/NOTIFICATION_ARCHITECTURE.md
- docs/RELEASE_AND_VERIFICATION_REPORT.md
- report.md
- walkthrough.md
- security_spec.md
- src/utils/algeria-cities.json

المطلوب:
1. تحديث README من قالب AI Studio العام إلى توثيق PROGILIC CRM.
2. توثيق التقنيات وبنية المجلدات الفعلية.
3. توثيق متطلبات التشغيل المحلي.
4. توثيق Cloudflare Pages وFunctions.
5. توثيق جميع متغيرات البيئة المطلوبة والاختيارية لكل مسار.
6. توحيد استراتيجية npm/Bun وLockfile معتمد واحد أو توضيح الاستخدام الرسمي.
7. توثيق أوامر Vitest وPlaywright وFirebase Emulator.
8. تحديث وثائق الأمن لتطابق التنفيذ الفعلي بعد الإصلاحات.
9. تحديث معرفات نماذج Gemini بعد التحقق منها.
10. تحديد هل src/utils/algeria-cities.json يجب استعادته أو حذفه بعد إثبات عدم استخدامه.
11. تمييز تقارير الاختبارات القديمة عن نتائج الإصدار الحالي.
12. عدم اختلاق أرقام اختبارات أو ادعاءات نجاح.

القيود:
- لا تغير منطق التطبيق.
- لا تعدل إعدادات Firebase الحية.
- لا تحذف ملفات مستخدمة دون إثبات عدم استخدامها.
- لا تسجل Secrets في الوثائق.

معيار القبول:
كل أمر توثيقي يعمل مع package.json/Lockfile المعتمد؛ كل متغير بيئة موصوف بدقة؛ لا توجد ادعاءات أمان أو اختبار لا يدعمها كود أو سجل تشغيل حديث.
```

---

## ترتيب تنفيذ البرومبتات

| الترتيب | البرومبتات | التبعية |
|---:|---|---|
| 0 | Backup مستقل لبيانات الإنتاج والتحقق من Restore | قبل أي Migration أو تعديل Rules |
| 1 | 1A → 1B → 1C | تشخيص نموذج الهوية قبل التنفيذ؛ اختبارات قبل النشر |
| 2 | 2A → 2B → 2C | يعتمد على قرار الهوية والصلاحيات في P0-01 |
| 3 | 4 — ربط قاعدة Firestore | بعد تجهيز القواعد، وقبل نشرها |
| 4 | 3A → 3B → 3C | يجب تأمين Backup صالح قبل تغيير البيانات |
| 5 | 5A → 5B | مصادقة الموظف تعتمد على نموذج الهوية المعتمد |
| 6 | 6 و7 | معالجة XSS وجلسات الموظفين؛ الأفضل إتمامهما قبل اعتماد AI في الإنتاج |
| 7 | 8 → 9 → 12 | توحيد عقد AI ثم Activity Logging ثم اختبار النموذج |
| 8 | 10 → 11 → 13 | تحسين العمليات والأداء وبيئة التطوير |
| 9 | 14 | تحديث التوثيق بعد استقرار الإصلاحات |

## معيار الإغلاق النهائي

لا تعتبر أي مشكلة مغلقة لمجرد أن الكود تغير. يجب أن يرفق المطور لكل مشكلة:

1. Commit أو Diff واضح.
2. قائمة الملفات المعدلة.
3. اختبارات Regression مرتبطة بالمشكلة.
4. ناتج الاختبارات الفعلي.
5. نتيجة Build وLint إن كانا متاحين.
6. خطة نشر وRollback عند تأثر Firebase أو Cloudflare.
7. تحديث التوثيق بما يطابق السلوك الجديد.

