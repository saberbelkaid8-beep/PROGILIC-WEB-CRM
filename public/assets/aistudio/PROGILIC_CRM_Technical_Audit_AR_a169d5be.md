# التقرير التقني الشامل — PROGILIC CRM

**تاريخ المراجعة:** 13 ديسمبر 2026  
**المصدر الأساسي:** `progilic-web-crm (11).zip`  
**مصادر مساعدة:** مخطط GitDiagram، ملف `CRM AssistantWidget Service Architecture`، وملف الجرد النصي المرفق.  
**نوع المراجعة:** مراجعة ساكنة للكود والبنية والإعدادات والتوثيق، مع فحوص آلية غير مدمّرة.  
**حالة التعديلات:** لم تُعدّل ملفات المشروع الأصلي أثناء المراجعة.

---

## 1. الملخص التنفيذي

المشروع عبارة عن **Single Page Application (SPA)** لإدارة العملاء والعمليات الداخلية، مبني أساساً باستخدام JavaScript ES Modules وVite، مع Firebase Authentication وCloud Firestore، وخدمات Node.js/Cloudflare Pages Functions، إضافة إلى PWA وWeb Push ومساعد يعتمد على Gemini.

المشروع مقسّم إلى Presentation وBusiness Logic وState/Data وServer/Edge. هذا التقسيم يوفر أساساً معقولاً للتطوير، لكن توجد فجوات مؤثرة بين بعض الضوابط الموصوفة في التوثيق والتنفيذ الفعلي.

أهم النتائج التي تحتاج معالجة قبل التوسع:

1. قواعد Firestore تعتمد في مسارات حساسة على `isOwner(userId)` فقط، ولا تطبق صلاحيات الموظفين الداخلية أو دوال التحقق من Schema بالشكل الذي يوحي به التوثيق.
2. حساب `GERANT` الافتراضي مُعرّف بكلمة مرور ثابتة معروفة (`admin`) وHash/Salt ثابتين.
3. بعض وظائف التخزين المحلي للنسخ الاحتياطية هي No-Op، بينما مسارات الإنشاء اليدوي والسحابي والتلقائي لا تستخدم مصدراً موحداً؛ كما أن النسخ التي تتجاوز 250 عميلاً تُحوّل قائمة العملاء فيها إلى مصفوفة فارغة.
4. نقطة `/api/ai` لا تتحقق داخلها من Firebase Auth أو Staff Session ولا تظهر بها حدود استخدام أو حجم طلب.
5. واجهة المساعد تدمج حقولاً ديناميكية داخل HTML دون Sanitization ظاهر في مواضع محددة.
6. `X-Staff-Session` محفوظ في `localStorage` رغم أن وثائق الأمان تقول إنه في الذاكرة فقط.

**الحكم العام:** المشروع غني وظيفياً ومعماريته مفهومة، لكن لا ينبغي اعتبار الأمان أو استعادة البيانات أو جاهزية الإنتاج مثبتة قبل إصلاح النقاط الحرجة وإجراء اختبارات Emulator وProduction فعلية.

## 2. تعريف المشروع وتقنياته

### 2.1 نوع المشروع

- تطبيق CRM بنمط SPA.
- واجهة مبنية بـ JavaScript ES Modules وHTML Templates وCSS.
- طبقة عرض تستخدم DOM APIs و`innerHTML` وعمليات تحديث DOM.
- منطق الأعمال موزع على Services وActions.
- تخزين سحابي عبر Cloud Firestore.
- مصادقة المستأجر عبر Firebase Authentication، مع طبقة جلسة موظف خاصة بمسارات Push.
- Backend محلي/Node وCloudflare Pages Functions.
- PWA وService Worker وWeb Push.
- مساعد ذكي يستخدم Gemini API.

### 2.2 تقنيات وإصدارات معلنة في `package.json`

| التقنية / الحزمة | الإصدار المعلن | الاستخدام |
|---|---:|---|
| Vite | `^8.4.0` | Build وDev Server |
| Firebase | `^13.4.0` | Auth وFirestore |
| Express | `^5.3.0` | Node server |
| `tsx` | `^4.23.15` | تشغيل TypeScript server entry |
| `web-push` | `^4.0.0` | Web Push في بيئة Node |
| `@google/genai` | `^3.6.1` | اعتماد Google GenAI المعلن |
| MiniSearch | `^7.2.0` | البحث |
| Vitest | `^5.1.2` | Unit/Integration tests |
| Playwright | `^1.61.1` | Browser E2E |
| ESLint | `^10.16.0` | Lint |
| MSW | `^3.0.8` | Mock network في الاختبارات |

الإصدارات أعلاه مستخرجة من `package.json` وليست دليلاً على أن هذه الإصدارات ثُبّتت أو شُغّلت بنجاح في بيئة المراجعة.

### 2.3 الطبقات الرئيسية

1. **Presentation:** `src/main.js`, `src/presentation/`, `src/utils/i18n.js`.
2. **Business Logic:** `src/business/`, بما فيه Actions وServices وAI.
3. **State & Data:** `src/state/store.js`, `src/firebase/`, `src/business/storage.js`.
4. **Server & Edge:** `server/`, `server.ts`, `functions/api/`.
5. **PWA:** `public/manifest.webmanifest`, `public/sw.js`.
6. **Tests:** `tests/unit/`, `tests/integration/`, `tests/e2e/`, `tests/performance/`.

---

## 3. سجل التغطية والمنهجية

### 3.1 الملفات والنطاق

الأرشيف يحتوي على 316 مدخلاً إجمالاً، ويتضمن أصولاً مولدة وصوراً وملفات `.aistudio` إلى جانب ملفات المصدر. بعد استبعاد المحتوى المولد/غير المصدر ضمن جرد الفحص، بلغ الجرد المستخدم 189 ملفاً، مع نحو 76,347 سطراً من المحتوى النصي والبرمجي.

### 3.2 فحوص آلية منفذة

| الفحص | النتيجة | الدلالة والحدود |
|---|---|---|
| `node --check` على ملفات JS/MJS | 144/144 دون أخطاء صياغة | لا يثبت صحة المنطق أو اكتمال الاستيرادات أو نجاح التشغيل |
| `node scripts/dependency-check.js` | نجح؛ 126 ملفاً في نطاق الأداة، دون Phantom Dependencies | لا يثبت خلو الحزم من CVEs |
| JSON/Webmanifest parsing | 9/10 صالحة؛ `src/utils/algeria-cities.json` غير صالح | الملف يحتوي النص `404: Not Found` |
| `npm run test` | لم يُنفذ بنجاح | `vitest: not found` |
| `npm run lint` | لم يُنفذ | الاعتماديات غير متاحة في بيئة الفحص |
| `npm run build` | لم يُنفذ | الاعتماديات غير متاحة في بيئة الفحص |
| Playwright E2E | غير متحقق | لم تُشغّل المتصفحات/الاختبارات |
| Firebase Emulator | غير متحقق | لم تُجهز بيئة Emulator |
| Firebase/Cloudflare Production | غير متحقق | لا توجد جلسة وصول للبيئات الحية |
| Push على أجهزة فعلية | غير متحقق | لم تتوفر أجهزة أو حسابات اختبار إنتاج |

ناتج الأمر:

```text
node scripts/dependency-check.js
Found 126 files to scan.
Dependency check completed successfully!
No phantom dependencies found!
```

محاولة الاختبارات:

```text
npm run test -- --help
> crm@1.0.0 test
> vitest run --help
sh: 1: vitest: not found
```

فحص JSON:

```text
src/utils/algeria-cities.json
404: Not Found
```

### 3.3 حدود التغطية

هذه مراجعة ساكنة مركزة على الوحدات ذات الأثر الأمني والتشغيلي المرتفع، مع جرد وفحص صياغة آلي لملفات JS/MJS. **لم أقرأ قراءة بشرية سطرًا بسطر كل 76,347 سطراً**؛ لذلك لا أدّعي اكتمال تدقيق دلالي لكل سطر أو كل فرع تنفيذي.

لم أعدّل الأرشيف الأصلي. وأي استنتاج بشأن إعدادات الإنتاج الفعلية أو بيانات Firebase الحية مصنف أدناه على أنه غير متحقق أو مرجح، ما لم يكن هناك دليل من الكود يثبت العكس.

---

## 4. سجل المشاكل مرتبة حسب الخطورة

> تصنيف الادعاءات: **[مؤكد]** تحقق مباشرة من الكود/الناتج؛ **[مرجّح]** أثر منطقي محتمل تدعمه بنية الكود لكنه لم يُختبر في الإنتاج؛ **[غير متحقق]** يحتاج وصولاً أو اختباراً خارج الأرشيف.

### P0-01 — قواعد Firestore لا تطبق صلاحيات الموظفين أو معظم Schema Validation

- **الخطورة:** حرجة
- **الحالة:** [مؤكد في القواعد] / [مرجّح في أثر الوصول العملي]
- **المواقع والأدلة:**
  - `firestore.rules:418-420`:
    ```js
    match /users/{userId}/clients/{clientId} {
      allow read, write: if isOwner(userId);
    }
    ```
  - `firestore.rules:428-430`: نفس نمط السماح على `employees`.
  - `firestore.rules:454-456`: نفس النمط على `credits`.
  - `firestore.rules:14-18`: `isOwner(userId)` يتحقق من تطابق Firebase UID مع `userId`.
  - `firestore.rules` يحتوي دوال تحقق مثل `isValidClient` و`isValidEmployee` و`isValidCredit`، لكن شروط السماح المذكورة لا تستدعي هذه الدوال.
  - `docs/SECURITY_AND_AUTHORIZATION.md:9-19` يذكر أن الموظفين يستخدمون مساحة مستأجر واحدة، وأن Firebase Auth يثبت UID المستأجر لا هوية الموظف الفردية.
  - `src/firebase/service.js:1110-1120` يعيد وثائق الموظفين كما هي عبر `getEmployeesForTenant()`.
  - `src/business/notificationService.js:53-65` يخزن رمز جلسة الموظف في LocalStorage؛ هذه جلسة خاصة بمسار Push ولا تحل تلقائياً صلاحيات Firestore SDK العامة.
- **الفكرة العامة والأثر:** [مؤكد] شروط السماح في المسارات المذكورة تعتمد على مالك المستأجر ولا تفحص صلاحيات الموظف الداخلية أو Schema. [مرجّح] إذا كان الموظفون يعملون فعلاً تحت Firebase UID مشترك كما تقول الوثائق، يمكن تجاوز قيود الواجهة بالوصول المباشر إلى Firestore، وقد تشمل القراءة وثائق الموظفين وحقول اعتمادهم. لا يوجد هنا اختبار اختراق حي يثبت أن حساباً محدداً استغل ذلك.
- **الإجراء:** إعادة تصميم نموذج الهوية والصلاحيات، ثم ربط كل مجموعة بقاعدة السماح الصحيحة واختبارها عبر Firestore Emulator.

### P0-02 — حساب Gérant الافتراضي بكلمة مرور ثابتة معروفة

- **الخطورة:** حرجة
- **الحالة:** [مؤكد]
- **المواقع والأدلة:**
  - `src/constants/index.js:438-456`:
    ```js
    // Default salted cryptographic hash for password 'admin'
    passwordHash: '4dc349bbbedc982acc537b311a18d4e17b97a766042561141561d3dcf8c0b9f4',
    passwordSalt: 'progilic_admin_salt_2026',
    permissions: ALL_PERMISSIONS.reduce((acc, p) => ({ ...acc, [p]: true }), {})
    ```
  - `src/constants/index.js:459-461`: `DEFAULT_STAFF_USERS` يحتوي `createDefaultGerant('default')`.
  - `src/business/storage.js:1451-1479`: عند عدم وجود وثائق موظفين في السحابة، ينشئ مسار المزامنة Gérant افتراضياً ويحفظه.
  - `src/utils/crypto.js:116-129`: التحقق يعتمد على SHA-256 لمرة واحدة، ويعيد مقارنة Hash نصية.
  - `src/utils/crypto.js:99-113`: `generateSalt()` يستخدم `Math.random()` كـfallback عند غياب `crypto.getRandomValues`.
- **الفكرة العامة والأثر:** [مؤكد] الكود يضم Hash/Salt ثابتين لكلمة المرور `admin` ويمنح الحساب جميع الصلاحيات. [مؤكد] مسار تهيئة الموظفين يستطيع إنشاء الحساب الافتراضي عند غياب الموظفين. [مرجّح] إذا بقي الحساب الافتراضي فعالاً ولم تُفرض إعادة تعيين كلمة المرور، فقد يصبح مدخلاً إلى صلاحيات Gérant داخل آلية دخول الموظفين.
- **الإجراء:** إزالة Default Credential، بناء First-Admin Enrollment آمن، وترقية تخزين كلمات المرور إلى Password KDF مناسب على الخادم مع Migration آمنة.

### P0-03 — نظام النسخ الاحتياطي لا يضمن التخزين والاسترجاع بصورة موحدة

- **الخطورة:** حرجة
- **الحالة:** [مؤكد في المسارات المحددة] / [مرجّح في فقد النسخ]
- **المواقع والأدلة:**
  - `src/business/idbStorage.js:1-21`: الملف يعرّف نفسه بأنه `No-Op Storage Layer`.
  - `src/business/idbStorage.js:16-18`:
    ```js
    export async function getBackups() { return []; }
    export async function saveBackup() { return true; }
    export async function deleteBackup() { return true; }
    ```
  - `src/business/backupService.js:79-110`: `createSnapshotBackup()` يستدعي `saveBackup()` ويطبع نجاح إنشاء Snapshot.
  - `src/business/actions/backupActions.js:26-35`: `loadBackupsList()` يقرأ `getBackups()` المحلية، التي تعيد دائماً `[]`.
  - `src/business/actions/backupActions.js:54-90`: النسخ اليدوي ينشئ Snapshot محلية ثم يحاول `mirrorBackupOrQueue()` لرفعها سحابياً؛ لذلك لا يصح القول إن كل النسخ اليدوية لا تصل إلى السحابة، لكن المصدر المحلي لا يحفظ النسخة فعلياً.
  - `src/business/actions/backupActions.js:135-156`: حذف النسخة يستدعي `deleteBackup()` الصوري ثم يعرض نجاحاً.
  - `src/firebase/service.js:1288-1316`: توجد دوال سحابية `getTenantBackups()` و`deleteTenantBackup()`، لكن واجهة القائمة التي تمت مراجعتها تستخدم `getBackups()` المحلية بدلاً منها.
  - `src/business/backupService.js:19-26`: `buildBackupMirrorPayload()` يستبدل `clients` بمصفوفة فارغة إذا تجاوز العدد 250.
  - `src/business/storage.js:2808-2809`: مسار Snapshot التلقائي بعد المزامنة يستدعي `createSnapshotBackup()` مباشرة، ولا يظهر في هذا المسار استدعاء `mirrorBackupOrQueue()`.
- **الفكرة العامة والأثر:** [مؤكد] الطبقة المحلية لا تحفظ النسخ ولا تعرضها ولا تحذفها فعلياً، بينما القائمة تعتمد عليها. [مؤكد] المسار التلقائي المذكور لا يرفع النسخة إلى السحابة عبر مسار المرآة، والنسخة التي تتجاوز 250 عميلاً تُخزن ببيانات عملاء فارغة إذا استُخدم مسار المرآة الحالي. [مرجّح] قد يعتقد المستخدم أن النسخة محفوظة بينما النسخة غير دائمة أو ناقصة.
- **الإجراء:** توحيد Backup/Restore حول مخزن دائم، تخزين النسخ الكبيرة على أجزاء أو Object Storage، والتحقق من Integrity قبل تأكيد النجاح.

### P1-04 — ربط Firebase CLI بقاعدة Firestore المسماة غير واضح

- **الخطورة:** عالية
- **الحالة:** [مؤكد في الإعداد المحلي] / [مرجّح في هدف النشر]
- **المواقع والأدلة:**
  - `firebase-applet-config.json:2-7` يحدد `firestoreDatabaseId` باسم `ai-studio-a76fe77b-fa2a-40a8-80e2-11da4bb068c7`.
  - `src/firebase/config.js:73-76` يهيئ Firestore باستخدام `firebaseConfig.firestoreDatabaseId`.
  - `firebase.json:1-5` يعرّف `firestore.rules` دون تحديد `database`.
  - `docs/CLOUDFLARE_DEPLOYMENT.md:45-47` يطلب نشر القواعد إلى قاعدة البيانات المسماة، ويذكر `firebase deploy --only firestore:rules`.
- **الفكرة العامة والأثر:** [مؤكد] التطبيق يستخدم Database ID مسمى، بينما `firebase.json` لا يربط ملف القواعد صراحةً بهذا المعرف. [مرجّح] قد يستهدف النشر قاعدة `(default)` ما لم توجد إعدادات خارجية أو إعدادات CLI إضافية. [غير متحقق] لا يمكن تأكيد القاعدة التي نُشرت إليها القواعد فعلياً دون سجل نشر أو Firebase Console.
- **الإجراء:** تعريف كل قاعدة بيانات في `firebase.json` وربط ملف Rules بقاعدة `ai-studio-...`، ثم التحقق من هدف النشر قبل أي Deployment.

### P1-05 — `/api/ai` لا يتحقق من هوية المستأجر والموظف ولا يحد الاستهلاك

- **الخطورة:** عالية
- **الحالة:** [مؤكد في الكود] / [غير متحقق خارجياً]
- **المواقع والأدلة:**
  - `functions/api/ai.js:14-33`: يقرأ Body ويستخدم `GEMINI_API_KEY` ويبني Prompt، دون تحقق ظاهر من Firebase ID Token أو Staff Session أو صلاحية `ai.execute_actions`.
  - `src/business/ai/aiGateway.js:14-18`: يستدعي `/api/ai` مع `Content-Type` وبيانات الرسالة والسياق فقط.
- **الفكرة العامة والأثر:** [مؤكد] Endpoint نفسه لا يفرض المصادقة أو صلاحيات الموظف في الكود الذي راجعته، ولا يظهر فيه Rate Limit أو حد حجم. [مرجّح] إذا لم توجد حماية خارجية مثل Cloudflare Access/WAF، يمكن إساءة استهلاك Gemini API Key وموارد الحساب. [غير متحقق] لم أراجع إعدادات Cloudflare الخارجية.
- **الإجراء:** مصادقة خادمية، صلاحيات، Tenant Isolation، Rate Limits، Quotas وحدود Body/History.

### P1-06 — إدراج مخرجات AI ديناميكياً في HTML دون Sanitization ظاهر

- **الخطورة:** عالية
- **الحالة:** [مؤكد في الكود] / [مرجّح في قابلية الاستغلال]
- **المواقع والأدلة:**
  - `src/presentation/ai/assistantWidget.js:308`: إدراج `result.summary` داخل HTML Template.
  - `src/presentation/ai/assistantWidget.js:316`: إدراج عناصر `result.plan` داخل `<li>`.
  - `src/presentation/ai/assistantWidget.js:322`: إدراج `execution.message` داخل HTML.
- **الفكرة العامة والأثر:** [مؤكد] قيم ديناميكية تدمج مباشرة في HTML عبر Template Strings. [مرجّح] إذا استطاع مستخدم أو مصدر خارجي التأثير في هذه القيم، فقد يتحول المحتوى إلى DOM XSS. وجود `data-user-content="true"` لا يعقم HTML.
- **الإجراء:** استخدام DOM APIs و`textContent` للنصوص، أو Sanitizer موثوق عند الحاجة إلى HTML/Markdown، وإضافة اختبارات XSS Regression.

### P1-07 — رمز Staff Session محفوظ في LocalStorage خلافاً للتوثيق

- **الخطورة:** عالية
- **الحالة:** [مؤكد]
- **المواقع والأدلة:**
  - `src/business/notificationService.js:53-65`: `persistStaffSession()` يحفظ `token` في `localStorage`.
  - `src/business/notificationService.js:69-81`: `readPersistedStaffSession()` يسترجع الرمز من LocalStorage.
  - `docs/SECURITY_AND_AUTHORIZATION.md:16-19`: ينص على أن الرمز محفوظ في JavaScript memory فقط ولا يُخزن في LocalStorage/SessionStorage.
- **الفكرة العامة والأثر:** [مؤكد] يوجد تناقض مباشر بين التوثيق والتنفيذ. [مرجّح] أي DOM XSS في أصل التطبيق يمكنه قراءة رمز الجلسة المحفوظ وسرقته.
- **الإجراء:** إزالة التخزين القابل للقراءة من JavaScript، أو إعادة تصميم استمرار الجلسة باستخدام Cookie من نوع HttpOnly/Secure/SameSite مع CSRF controls عند ملاءمة البنية.

### P2-08 — عقد AI Intents لا يطابق Dispatcher وبعض عمليات AI قد تستهدف العميل الخطأ

- **الخطورة:** متوسطة
- **الحالة:** [مؤكد]
- **المواقع والأدلة:**
  - `src/business/ai/prompts.js:33-42`: يعرف نوايا مثل `RESOLVE_ISSUE` و`ADD_LICENSE` و`GENERATE_REPORT`.
  - `src/business/ai/actionDispatcher.js:331-339`: يصل أي Intent غير معالج إلى `default` ويرجع عدم وجود إجراء مناسب.
  - `src/business/ai/actionDispatcher.js:216`, `258`, `296`: يستخدم `S.selId || extractedData.clientId` في عمليات UPDATE_CLIENT وADD_ISSUE وDELETE_CLIENT.
  - `src/business/ai/prompts.js:20` وقواعد `firestore.rules` لحالات العميل لا تستخدم قائمة متطابقة تماماً.
- **الفكرة العامة والأثر:** [مؤكد] بعض النوايا المعلنة لا تقابلها حالات تنفيذ في Dispatcher. [مؤكد] `S.selId` يتقدم على `extractedData.clientId` في مواضع محددة، ما قد يجعل عملية على العميل المحدد حالياً بدلاً من العميل المذكور صراحةً. اختلاف قوائم الحالات قد ينتج رفضاً أو تصنيفاً غير متناسق.
- **الإجراء:** Canonical Action Registry واحد، Entity Resolver موحد، وتأكيد/استيضاح عندما يكون الهدف ملتبساً.

### P2-09 — استدعاء `logActivity()` من AI Dispatcher يمرر الوسيط الخامس بالموضع الخطأ

- **الخطورة:** متوسطة
- **الحالة:** [مؤكد]
- **المواقع والأدلة:**
  - `src/business/ai/actionDispatcher.js:30-36`: الوسيط الخامس هو كائن `{ source, confidence, prompt }`.
  - `src/business/timelineService.js:890`: توقيع الدالة هو `logActivity(clientId, type, title, description, source = 'local', meta = {})`.
- **الفكرة العامة والأثر:** [مؤكد] الكائن يُمرر في موضع `source` الذي يفترض أن يكون نصاً، بينما لا تُمرر بيانات `meta` في الوسيط السادس. [مرجّح] قد ينتج مصدر غير صحيح مثل `[object Object]` وتفقد metadata المطلوبة لأغراض التتبع.
- **الإجراء:** تصحيح ترتيب الوسائط وإضافة اختبار يتحقق من `source` و`meta` بعد الحفظ.

### P2-10 — حذف العميل يجمع كل الوثائق الفرعية في WriteBatch واحدة

- **الخطورة:** متوسطة
- **الحالة:** [مؤكد]
- **المواقع والأدلة:**
  - `src/firebase/service.js:647-669`: يجمع حذف `programs`, `issues`, `requirements`, `contacts` في `writeBatch` واحدة.
  - توثيق Firebase JavaScript API يحدد الحد الأقصى لعمليات الكتابة في WriteBatch بـ500: https://firebase.google.com/docs/reference/js/firestore#writeBatch
- **الفكرة العامة والأثر:** [مؤكد] عدد عمليات الحذف غير محدود داخل الدفعة الواحدة. عند تجاوز 500 كتابة تفشل الدفعة. [مرجّح] حذف العميل على مراحل قد يترك بيانات جزئية إذا لم تُصمم العملية لتكون قابلة للاستئناف.
- **الإجراء:** تقسيم الحذف إلى دفعات محدودة، مع سجل تقدم/Manifest وIdempotency، وعدم حذف الوثيقة الرئيسية قبل اكتمال حذف السجلات الفرعية.

### P2-11 — اشتراك العملاء اللحظي غير محدود رغم وجود Pagination

- **الخطورة:** متوسطة
- **الحالة:** [مؤكد]
- **المواقع والأدلة:**
  - `src/business/storage.js:1313-1314`: `onSnapshot(clientsCollRef, ...)` على مجموعة العملاء دون `limit()`.
  - `src/firebase/service.js:229-249`: توجد `getClientsPage(userId, limitVal = 100, lastDoc = null)` لكنها لا تظهر مستخدمة في مسار الاشتراك الرئيسي الذي راجعته.
- **الفكرة العامة والأثر:** [مؤكد] الاشتراك الرئيسي غير محدود، بينما وظيفة Pagination موجودة. [مرجّح] عند نمو قاعدة العملاء تزداد القراءة الأولية والذاكرة وحركة البيانات والتكلفة.
- **الإجراء:** Pagination cursor-based للقوائم، واستماعات لحظية محدودة بالصفحة/السجل المطلوب، مع إحصائيات مجمعة.

### P2-12 — معرفات نماذج Gemini في إعداد AI قديمة وتحتاج ترقية موثقة

- **الخطورة:** متوسطة
- **الحالة:** [مؤكد لوجود المعرفات] / [مرجّح لتأثر التشغيل] / [غير متحقق باختبار API حي]
- **المواقع والأدلة:**
  - `functions/api/ai.js:68`: `modelsToTry = ['gemini-2.5-flash', 'gemini-2.0-flash']`.
  - الطلب يستخدم Gemini Developer API مباشرة عبر `generativelanguage.googleapis.com/v1beta/models/...:generateContent` في `functions/api/ai.js:73-75`.
  - إعلانات دورة حياة النماذج في Google AI Developers Forum تشير إلى إيقاف `gemini-2.0-flash` في 31 مارس 2026 وإيقاف `gemini-2.5-flash` في 17 يونيو 2026: https://discuss.ai.google.dev/t/extend-eol-for-gemini-flash-cost-effective-models/121751
  - مناقشة Google AI Developers بتاريخ ديسمبر 2026 تشير إلى تحديثات توجيه/تقاعد إضافية: https://discuss.ai.google.dev/t/does-existing-gemini-2-5-flash-access-survive-a-billing-account-change/201155
- **الفكرة العامة والأثر:** [مؤكد] الكود يرسل إلى معرفين من الجيل 2.x. [مرجّح] قد يفشل Fallback القديم، وقد يكون النموذج الأساسي متوقفاً أو موجهاً تلقائياً وفق حالة Google الحالية. [غير متحقق] لم أنفذ طلب GenerateContent فعلياً باستخدام مفتاح المشروع.
- **الإجراء:** التحقق من قائمة النماذج المتاحة حالياً للمشروع وAPI المحدد، ثم اختيار نموذج أساسي واحتياطي مدعومين واختبار Structured Output.

### P2-13 — إعداد Vite Dev/Preview يفتح كل Host ويستمع على جميع الواجهات

- **الخطورة:** متوسطة
- **الحالة:** [مؤكد في الإعداد] / [مرجّح حسب بيئة التشغيل]
- **المواقع والأدلة:**
  - `vite.config.js:44-50`: `host: '0.0.0.0'` و`allowedHosts: true` في `server`.
  - `vite.config.js:52-56`: الإعداد نفسه في `preview`.
  - توثيق Vite يحذر من `allowedHosts: true` بسبب DNS Rebinding وإمكانية قراءة محتوى المصدر: https://vite.dev/config/server-options
- **الفكرة العامة والأثر:** [مؤكد] Dev وPreview يستمعان على كل واجهات الشبكة ويسمحان بأي Host. [مرجّح] عند التشغيل على شبكة غير موثوقة يمكن أن ينكشف Dev Server أو محتوى المصدر عبر DNS Rebinding. هذا الإعداد لا يعني أن Cloudflare Production يستخدم Vite Dev Server.
- **الإجراء:** localhost افتراضياً، وHosts محددة صراحة، وخيار LAN منفصل ومقصود.

### P3-14 — التوثيق غير متسق مع المنتج وملف JSON غير صالح

- **الخطورة:** منخفضة
- **الحالة:** [مؤكد]
- **المواقع والأدلة:**
  - `README.md:5-20`: ما زال يحمل قالباً عاماً بعنوان `Run and deploy your AI Studio app` وتعليمات عامة لا تعكس كامل معمارية CRM الحالية.
  - `docs/CLOUDFLARE_DEPLOYMENT.md:32`: يصف `GEMINI_API_KEY` بأنه اختياري عند استخدام AI quick actions على Node Server فقط، بينما `functions/api/ai.js:24-26` يشترط وجود المفتاح لطلب Gemini، و`src/business/ai/aiGateway.js:14-18` يستدعي `/api/ai`.
  - `src/utils/algeria-cities.json:1`: يحتوي `404: Not Found` بدلاً من JSON صالح.
- **الفكرة العامة والأثر:** [مؤكد] README وبعض إعدادات AI لا تعكس بدقة مسار التنفيذ الحالي، كما يوجد ملف JSON غير صالح. [غير متحقق] لم يثبت أن ملف المدن مستخدم في مسار تشغيل؛ لا أصنفه كعطل إنتاج مؤكد.
- **الإجراء:** توحيد README وdocs و.env.example مع الكود، وتحديد مصير ملف JSON بعد فحص استخداماته.

---

## 5. تقييم مختصر للأجزاء السليمة

- **[مؤكد] التقسيم المعماري:** فصل Presentation وBusiness وFirebase وState وServer واضح نسبياً.
- **[مؤكد] وحدات العمليات:** توجد وحدات مستقلة للعملاء والمهام والتذاكر والمستحقات والموظفين.
- **[مؤكد] Web Push:** توجد مكونات فعلية لـPWA وService Worker وPush API وOutbox وIdempotency، وليست مجرد واجهة جرس.
- **[مؤكد] اختبارات متعددة المستويات:** المشروع يحتوي ملفات Unit وIntegration وE2E وPerformance، لكن لم أتمكن من تشغيل المجموعة.
- **[مؤكد] فحص صياغة JS/MJS:** الملفات الـ144 اجتازت `node --check`.
- **[مؤكد] Dependency Integrity:** الفحص الداخلي اكتمل دون Phantom Dependencies ضمن نطاقه، لكنه ليس بديلاً عن `npm audit` أو SBOM/Vulnerability Scan.

---

## 6. المقارنة مع المراجعة السابقة المتاحة في المحادثة

كانت هناك مراجعة سابقة في المحادثة نفسها. مقارنة بالأرشيف الحالي:

| النتيجة السابقة | وضعها في الأرشيف الحالي |
|---|---|
| ضعف تطبيق Firestore RBAC | ما زال موجوداً في القواعد التي راجعتها |
| No-Op Backup Storage | ما زال موجوداً؛ التحليل الحالي يوضح الفرق بين المسار اليدوي والسحابي والتلقائي |
| Gemini API دون مصادقة داخل endpoint | ما زال ظاهراً في `functions/api/ai.js` |
| إدراج نتائج AI في HTML | ما زال ظاهراً في المواضع المحددة |
| Staff Session في LocalStorage | ما زال موجوداً رغم تعارض التوثيق |
| AI Dispatcher يفضل `S.selId` | ما زال موجوداً في العمليات المحددة |
| إعداد Firestore named database | أضيف كتدقيق أكثر تحديداً لإعداد `firebase.json` وDeployment |
| Default Gérant Credential | تم توثيق Hash/Salt الافتراضي ومسار provision بصورة أكثر تحديداً |
| WriteBatch غير مقسمة في حذف العميل | أضيف كاستنتاج مدعوم بموقع الكود وحد API |
| `logActivity()` بوسيط خامس غير صحيح | أضيف كخطأ محدد في توقيع الدالة والاستدعاء |
| Vite `allowedHosts: true` | أضيف مع توثيق Vite الرسمي |

لم أجد دليلاً في الأرشيف الحالي يثبت إصلاح أي من المشكلات الحرجة. هذا لا يثبت عدم وجود إصلاح في إصدار مختلف غير مرفق.

---

## 7. ترتيب التنفيذ والتبعيات

### المرحلة 0 — حماية البيانات قبل الهجرة

1. إنشاء نسخة مستقلة موثوقة من قاعدة الإنتاج بواسطة آلية موثوقة، لا بواسطة No-Op backup path.
2. التحقق من حجم النسخة ومحتواها واستعادتها في بيئة اختبار.
3. منع أي تعديل على Firestore Rules في الإنتاج قبل اختبارها على Emulator وخطة Rollback.

### المرحلة 1 — الهوية والصلاحيات (P0-01، P0-02، P1-04، P1-07)

1. اختيار نموذج هوية موظفين: Firebase Auth مستقل لكل موظف، أو Backend-for-Frontend موثوق لجميع عمليات البيانات.
2. إزالة Default Gérant Credential وبناء Enrollment آمن.
3. ربط Rules بقاعدة Firestore المسماة الصحيحة.
4. حماية Staff Session بما يتوافق مع نموذج الهوية الجديد.
5. تشغيل اختبارات RBAC على Emulator قبل النشر.

**التبعية:** لا تنفذ P1-07 منفرداً قبل تحديد نموذج المصادقة واستمرار الجلسة.

### المرحلة 2 — سلامة البيانات (P0-03، P2-10)

1. توحيد Backup/Restore ومخزن البيانات.
2. معالجة حدود حجم وثيقة Firestore عبر chunking/Object Storage.
3. بناء استرجاع قابل للاستئناف والتحقق من Checksum.
4. تقسيم حذف الوثائق الفرعية إلى دفعات أقل من حد WriteBatch.

### المرحلة 3 — AI Security & Correctness (P1-05، P1-06، P2-08، P2-09، P2-12)

1. مصادقة AI endpoint وفرض الحصص.
2. حماية مخرجات HTML.
3. توحيد Intents/Dispatcher وEntity Resolution.
4. تصحيح Activity Logging.
5. تحديث النماذج بعد اختبار Gemini API فعلي.

### المرحلة 4 — الأداء والنشر والتوثيق (P2-11، P2-13، P3-14)

1. Pagination/listener design.
2. تقييد Vite Hosts.
3. تحديث التوثيق والملفات غير الصالحة.
4. تشغيل `npm run verify` وE2E وEmulator في بيئة كاملة.
5. إجراء Production Smoke Tests على بيئة منفصلة أو وفق نافذة نشر مضبوطة.

---

## 8. الخلاصة الرقمية

| الخطورة | العدد |
|---|---:|
| حرجة | 3 |
| عالية | 4 |
| متوسطة | 6 |
| منخفضة | 1 |
| **الإجمالي** | **14** |

### أهم ثلاث أولويات

1. **Firestore Security & Staff Identity:** لأن فشل الفصل بين هوية المستأجر وهوية الموظف يضعف جميع قيود الواجهة.
2. **Backup & Restore:** لأن النظام يحتاج ضماناً فعلياً لاستعادة بيانات الشركة، وليس مجرد رسائل نجاح.
3. **Default Gérant Credential:** لأن كلمة مرور إدارية معروفة وموجودة في الكود لا ينبغي أن تبقى ضمن مسار تأسيس الحساب.

### ما لم يُتحقق منه

- قواعد Firestore المنشورة حالياً فعلياً وأي إعدادات Console خارج الأرشيف.
- إعدادات Cloudflare Access/WAF/Ratelimits الفعلية.
- ما إذا تم تغيير كلمة مرور Gérant الافتراضية في قاعدة الإنتاج.
- اكتمال النسخ الاحتياطية الموجودة في Firestore واستعادتها.
- عمل Gemini API باستخدام مفتاح المشروع والنماذج الحالية.
- وصول إشعارات حقيقية إلى أجهزة موظفين مختلفة.
- نتائج `npm audit` و`npm run lint` و`npm run build` وVitest وPlaywright وFirebase Emulator.
- استخدام `src/utils/algeria-cities.json` في إصدار منشور أو مسار لم يُراجع.

---

## 9. مراجع خارجية داعمة للحدود التقنية

- Firebase Firestore Rules: https://firebase.google.com/docs/firestore/security/get-started
- Firebase CLI / قواعد قواعد بيانات Firestore متعددة: https://firebase.google.com/docs/cli
- Firebase Rules Emulator: https://firebase.google.com/docs/rules/manage-deploy
- Firestore WriteBatch API: https://firebase.google.com/docs/reference/js/firestore#writeBatch
- Firestore Quotas: https://firebase.google.com/docs/firestore/quotas
- Vite Server Options / `allowedHosts`: https://vite.dev/config/server-options
- Gemini model lifecycle discussion: https://discuss.ai.google.dev/t/extend-eol-for-gemini-flash-cost-effective-models/121751

