import locationData from '../data/algeria-locations.json';

export const SCHEMA_VERSION = 3;

export const WILAYAS = locationData.map(wilaya => wilaya.name_ar);

export const BUSINESS_TYPES = [
  "تجارة جملة", "تجارة تجزئة", "منتوجات التجميل والكوسميتيك", "شركة خدمات", "صناعة / تصنيع", "مطاعم وفنادق", "صحة وصيدلة", "تعليم وتكوين", "بناء وعقارات", "نقل ولوجستيك", "زراعة وأغذية", "تقنية ومعلوماتية", "مالية وتأمين", "أخرى"
];

export const ACTIVITY_TYPES = {
  "منتوجات التجميل والكوسميتيك": [
    "محل مستحضرات تجميل وكوسميتيك",
    "عطور وكوسميتيك بالجملة",
    "توزيع منتجات العناية والتجميل",
    "صالون حلاقة وتجميل",
    "شبه صيدلاني وكوسميتيك",
    "أخرى (كوسميتيك وتجميل)"
  ],
  "تجارة جملة": ["مواد غذائية بالجملة", "مواد التغليف والتعليب والحلويات بالجملة", "منتوجات التجميل والكوسميتيك بالجملة", "إلكترونيات بالجملة", "ملابس وأقمشة بالجملة", "مواد بناء بالجملة", "أدوية وشبه صيدلاني بالجملة", "أخرى (جملة)"],
  "تجارة تجزئة": ["سوبرماركت / بقالة", "مواد التغليف والتعليب والحلويات بالتجزئة", "منتوجات التجميل والكوسميتيك بالتجزئة", "محل ملابس وأزياء", "عطور وتجميل", "خردوات ومواد بناء", "أثاث ومفروشات", "قطع غيار سيارات", "إلكترونيات وكهرومنزلية", "أخرى (تجزئة)"],
  "شركة خدمات": ["وكالة سياحة وأسفار", "وكالة إعلانات واتصال", "خدمات تنظيف وصيانة", "خدمات استشارية", "كراء السيارات", "أخرى (خدمات)"],
  "صناعة / تصنيع": ["صناعة غذائية", "صناعة بلاستيك", "صناعة نسيج", "صناعة معدنية", "أخرى (صناعة)"],
  "مطاعم وفنادق": ["مطعم تقليدي", "وجبات سريعة", "مقهى / قاعة شاي", "فندق / نزل", "قاعة حفلات", "أخرى (إطعام)"],
  "صحة وصيدلة": ["صيدلية / شبه صيدلي", "عيادة طبية", "مخبر تحاليل", "عيادة أسنان", "أخرى (صحة)"],
  "تعليم وتكوين": ["مدرسة خاصة", "معهد تكوين", "مدرسة لغات", "أخرى (تعليم)"],
  "بناء وعقارات": ["ترقية عقارية", "مقاولات بناء", "مكتب دراسات", "أخرى (بناء)"],
  "نقل ولوجستيك": ["نقل بضائع", "نقل مسافرين", "خدمات توصيل", "أخرى (نقل)"],
  "زراعة وأغذية": ["إنتاج زراعي", "تربية مواشي ودواجن", "أخرى (زراعة)"],
  "تقنية ومعلوماتية": ["برمجيات وتطوير", "بيع وصيانة حواسيب", "أخرى (تقنية)"],
  "مالية وتأمين": ["وكالة تأمين", "مكتب محاسبة", "أخرى (مالية)"],
  "أخرى": ["نشاط غير مصنف"]
};

export const PLATFORMS = ["Desktop", "Mobile", "Web"];
export const PLATFORM_PROGRAM_TYPES = {
  "Desktop": [
    "تجاري (Commercial)",
    "إنتاجي (Production)",
    "توزيع (Distribution)"
  ],
  "Mobile": [
    "تطبيق لوحة القيادة (Tableau de bord)",
    "تطبيق VDD (Vendeur Distributeur)",
    "تطبيق التاجر (Commerçant)"
  ],
  "Web": []
};
export const PROGRAM_TYPES = [
  "تجاري (Commercial)",
  "إنتاجي (Production)",
  "توزيع (Distribution)",
  "تطبيق لوحة القيادة (Tableau de bord)",
  "تطبيق VDD (Vendeur Distributeur)",
  "تطبيق التاجر (Commerçant)"
];
export const PROGRAM_VERSIONS = ["V27", "V26", "V25", "V24", "V23", "V22", "V21", "v18", "v16", "v15", "R+", "arabe"];

export const PRIORITY_LEVELS = ["عاجل", "عالية", "متوسطة", "منخفضة"];
export const CLIENT_STATUS_CONFIRMED = "مؤكد";
export const CLIENT_STATUS_UNCONFIRMED = "غير مؤكد";
export const CLIENT_STATUSES = [CLIENT_STATUS_CONFIRMED, CLIENT_STATUS_UNCONFIRMED];
export const LEGACY_CLIENT_STATUSES = ["نشط", "محتمل", "متوقف"];
export const ISSUE_SLA_HOURS = {
  "عاجل": 24,
  "عالية": 48,
  "متوسطة": 96,
  "منخفضة": 168
};
export const ISSUE_STATUSES = ["مفتوح", "قيد المعالجة", "محلول", "مغلق"];
export const REQ_STATUSES = ["مقترح", "قيد الدراسة", "مخطط", "منفذ", "مرفوض"];
export const TASK_STATUSES = ["مفتوحة", "قيد التنفيذ", "بانتظار العميل", "مكتملة", "ملغاة"];
export const IMPACT_LEVELS = ["عالي", "متوسط", "منخفض"];

export const ISSUE_TYPES = ["خطأ تقني", "أداء", "استفسار", "طلب ميزة", "خطأ مستخدم", "أخرى"];
export const ISSUE_SOURCES = ["نظام", "عميل", "سوء استخدام", "شبكة", "غير محدد"];

export const CREDIT_METHODS = [
  "CCP / بريدي موب",
  "حساب بنكي",
  "نقداً (Espèces)",
  "شيك",
  "تحويل / أخرى"
];

export const CREDIT_STATUSES = [
  "غير مدفوع",
  "مدفوع جزئياً",
  "مسدد",
  "ملغى"
];

export const CREDIT_SERVICE_TYPES = [
  "ترخيص برنامج جديد",
  "إضافة أجهزة / محطات",
  "تجديد اشتراك سنوي",
  "تهيئة وتنصيب عن بُعد / ميداني",
  "تدخل تقني / صيانة",
  "تطوير مخصص / ميزة جديدة",
  "تدريب ومرافقة",
  "خدمة أخرى"
];

export const DEPARTMENTS = [
  { id: 'pre_vente', num: 1, name: 'قسم ما قبل البيع', titleAr: 'قسم ما قبل البيع', titleFr: 'Service Pré-vente', desc: 'التواصل الأولي، التعريف بـ PROGILIC، الشروحات والعروض وتأهيل العملاء' },
  { id: 'commercial', num: 2, name: 'القسم التجاري', titleAr: 'القسم التجاري', titleFr: 'Service Commercial', desc: 'تسيير الجانب التجاري، متابعة الصفقات والبيع، والعقود والاشتراكات' },
  { id: 'suivi', num: 3, name: 'قسم المتابعة', desc: 'متابعة العملاء، مراقبة سير العمل بين الأقسام، وحل المشكلات والتذاكر', titleAr: 'قسم المتابعة', titleFr: 'Service Suivi' },
  { id: 'technique', num: 4, name: 'القسم التقني', desc: 'الجانب التقني المرتبط بالمطور، معالجة المشكلات البرمجية، وتطوير الميزات', titleAr: 'القسم التقني', titleFr: 'Service Technique' }
];

export const PERMISSION_GROUPS = [
  {
    id: 'clients',
    title: 'إدارة العملاء والملفات',
    legacyGroup: 'العملاء (Clients)',
    icon: '👥',
    permissions: [
      { key: 'clients.view', label: 'عرض دليل العملاء', desc: 'الاطلاع على قائمة العملاء والبحث فيها', legacyKey: 'canViewClients' },
      { key: 'clients.create', label: 'إضافة عملاء جدد', desc: 'تسجيل عملاء جدد في قاعدة البيانات', legacyKey: 'canAddClients' },
      { key: 'clients.edit', label: 'تعديل بيانات العملاء', desc: 'تحديث بيانات التواصل، النشاط والعنوان', legacyKey: 'canEditClients' },
      { key: 'clients.delete', label: 'حذف سجلات العملاء (حساسة)', desc: 'إمكانية مسح سجلات العملاء نهائياً', legacyKey: 'canDeleteClients' },
      { key: 'clients.export', label: 'تصدير بيانات العملاء (CSV/JSON)', desc: 'تحميل وتصدير نسخ من بيانات العملاء', legacyKey: 'canExportData' },
      { key: 'clients.view_sensitive', label: 'عرض البيانات الحساسة وأرقام الهاتف', desc: 'الاطلاع على أرقام الهاتف والبيانات الحساسة للعملاء' },
      { key: 'clients.manage_status', label: 'إدارة وتغيير حالة العميل', desc: 'تغيير حالة العميل بين مؤكد وغير مؤكد وتصفية الحالة' },
      { key: 'clients.gps', label: 'تحديد وتحديث الموقع GPS', desc: 'التقاط وحفظ إحداثيات الموقع الجغرافي للعميل' },
      { key: 'clients.cleanup', label: 'تصفية وتصنيف حالة الزبائن تلقائياً', desc: 'استخدام أداة التصفية والتصنيف الجماعي لحالة العملاء' },
      { key: 'clients.view_report', label: 'عرض التقرير التفصيلي للعميل', desc: 'فتح تبويب التقرير التفصيلي الكامل في ملف العميل' },
      { key: 'clients.view_timeline', label: 'عرض الخط الزمني لأنشطة العميل', desc: 'استعراض تاريخ الأنشطة والتفاعلات داخل ملف العميل' },
      { key: 'clients.view_contact_history', label: 'عرض سجل التواصل والمكالمات', desc: 'الاطلاع على المكالمات والزيارات المسجلة للعميل' }
    ]
  },
  {
    id: 'timeline',
    title: 'المخطط الزمني وتقارير الأنشطة',
    legacyGroup: 'المخطط الزمني (Activity Timeline)',
    icon: '⏱️',
    permissions: [
      { key: 'timeline.view', label: 'عرض المخطط الزمني وتقريره', desc: 'عرض سجل العمليات العام وتصفية الأنشطة اليومية' },
      { key: 'timeline.sync', label: 'مزامنة خدمات الـ CRM مع المخطط الزمني', desc: 'استخراج ورفع خدمات وتراخيص العملاء إلى المخطط الزمني السحابي' },
      { key: 'timeline.export', label: 'تصدير وطباعة المخطط الزمني', desc: 'تصدير سجل العمليات أو قائمة العملاء (CSV / Markdown) وطباعتها' }
    ]
  },
  {
    id: 'programs',
    title: 'البرامج والتراخيص والأنظمة',
    legacyGroup: 'البرامج والتراخيص (Programs & Licenses)',
    icon: '📦',
    permissions: [
      { key: 'programs.view', label: 'عرض البرامج والتراخيص', desc: 'الاطلاع على البرامج المرخصة والأجهزة', legacyKey: 'canManagePrograms' },
      { key: 'programs.create', label: 'إضافة برامج ورخص جديدة', desc: 'تسجيل رخص برامج جديدة للعملاء' },
      { key: 'programs.edit', label: 'تعديل بيانات التراخيص', desc: 'تحديث المنصة، الإصدار، عدد الأجهزة وتواريخ العقد' },
      { key: 'programs.delete', label: 'حذف البرامج والتراخيص', desc: 'إلغاء وحذف ترخيص البرنامج من حساب العميل' },
      { key: 'programs.view_licenses', label: 'عرض تفاصيل مفاتيح التراخيص', desc: 'الاطلاع على مفاتيح التفعيل ورخص POS', legacyKey: 'canManageLicenses' },
      { key: 'programs.manage_licenses', label: 'إدارة التراخيص والتجديد', desc: 'تجديد فترات التراخيص وتعديل صلاحيتها' },
      { key: 'programs.view_installations', label: 'عرض الأجهزة والمحطات المرخصة', desc: 'متابعة عدد المحطات والأجهزة المنصبة' },
      { key: 'programs.sync_version', label: 'تحديث وترقية إصدار البرنامج', desc: 'تنفيذ التحديث الموحد لإصدار برنامج العميل وتسجيله في السجل' },
      { key: 'programs.view_explorer', label: 'استخدام مستكشف التراخيص والمنصات', desc: 'استعراض تفاصيل التراخيص والأجهزة المصنفة حسب المنصة والإصدار' },
      { key: 'programs.export', label: 'تصدير تقرير التراخيص والبرامج (CSV)', desc: 'تصدير قائمة التراخيص والأجهزة المسجلة إلى ملف CSV' }
    ]
  },
  {
    id: 'issues',
    title: 'الدعم الفني والأعطال والتذاكر',
    legacyGroup: 'الدعم الفني والأعطال (Technical Issues)',
    icon: '🐛',
    permissions: [
      { key: 'issues.view', label: 'عرض البلاغات والمشاكل التقنية', desc: 'الاطلاع على قائمة المشاكل والتذاكر', legacyKey: 'canManageIssues' },
      { key: 'issues.create', label: 'تسجيل بلاغ/مشكلة جديدة', desc: 'إنشاء تذكرة دعم فني أو بلاغ عطل' },
      { key: 'issues.edit', label: 'تعديل بيانات التذكرة', desc: 'تحديث وصف وتفاصيل المشكلة' },
      { key: 'issues.delete', label: 'حذف التذاكر التقنية', desc: 'مسح سجل التذكرة أو البلاغ نهائياً' },
      { key: 'issues.change_status', label: 'تغيير حالة التذكرة', desc: 'تحديث حالة المشكلة (مفتوح، قيد المعالجة، محلول، مغلق)' },
      { key: 'issues.change_priority', label: 'تعديل أولوية المشكلة', desc: 'تحديد درجة الإلحاح (عاجل، عالية، متوسطة، منخفضة)' },
      { key: 'issues.change_type', label: 'تصنيف نوع العطل', desc: 'تحديد نوع المشكلة (تقني، أداء، خطأ مستخدم...)' },
      { key: 'issues.add_notes', label: 'إضافة ملاحظات وحلول تقنية', desc: 'تدوين الحلول التقنية والملاحظات التشخيصية' },
      { key: 'issues.resolve', label: 'حل وإصلاح المشكلة', desc: 'تأكيد إصلاح العطل البرمجي' },
      { key: 'issues.reopen', label: 'إعادة فتح المشكلة', desc: 'إعادة تنشيط تذكرة في حال تكرار العطل' },
      { key: 'issues.close', label: 'الإغلاق النهائي للتذكرة', desc: 'إغلاق وأرشفة البلاغ بعد التحقق' }
    ]
  },
  {
    id: 'features',
    title: 'طلبات الميزات والتطوير',
    legacyGroup: 'الميزات والمتطلبات (Features & Requirements)',
    icon: '💡',
    permissions: [
      { key: 'features.view', label: 'عرض طلبات الميزات والمتطلبات', desc: 'استعراض مقترحات تطوير النظام', legacyKey: 'canManageRequirements' },
      { key: 'features.create', label: 'تسجيل ميزة/متطلب جديد', desc: 'إضافة طلب تطوير ميزة جديدة من العميل' },
      { key: 'features.edit', label: 'تعديل المتطلب والمواصفات', desc: 'تحديث مواصفات الميزة المطلوبة' },
      { key: 'features.delete', label: 'حذف متطلبات التطوير', desc: 'إلغاء وحذف طلب الميزة نهائياً' },
      { key: 'features.change_status', label: 'تحديث مسار تنفيذ الميزة', desc: 'تغيير مسار التنفيذ (مقترح، قيد الدراسة، مخطط، منفذ)' },
      { key: 'features.add_notes', label: 'إضافة ملاحظات تحليلية للميزة', desc: 'تدوين ملاحظات تحليل الجدوى والتنفيذ' }
    ]
  },
  {
    id: 'contacts',
    title: 'سجلات التواصل والزيارات',
    legacyGroup: 'سجلات التواصل (Contacts)',
    icon: '📞',
    permissions: [
      { key: 'contacts.view_history', label: 'عرض سجل الاتصالات والمواعيد', desc: 'مراجعة المواعيد والاتصالات السابقة', legacyKey: 'canManageContacts' },
      { key: 'contacts.create_entry', label: 'تسجيل مكالمة أو زيارة', desc: 'إضافة مدخل تواصل جديد مع التاريخ' },
      { key: 'contacts.edit_entry', label: 'تعديل مدخل التواصل', desc: 'تعديل تفاصيل المكالمة أو الملاحظة' },
      { key: 'contacts.delete_entry', label: 'حذف سجل تواصل', desc: 'مسح سجل مكالمة أو موعد' }
    ]
  },
  {
    id: 'tasks',
    title: 'المهام والمتابعات اليومية',
    legacyGroup: 'المهام والمتابعات (Tasks & Follow-ups)',
    icon: '✅',
    permissions: [
      { key: 'tasks.view', label: 'عرض المهام والمتابعات', desc: 'الاطلاع على المهام اليومية والمتأخرة وحالات المتابعة' },
      { key: 'tasks.create', label: 'إنشاء مهام متابعة جديدة', desc: 'إضافة مهام متابعة أو تحويل نتائج التواصل لمهام' },
      { key: 'tasks.edit', label: 'تعديل المهام وتحديث حالتها', desc: 'تغيير حالة المهمة وتسجيل نتائج التنفيذ' },
      { key: 'tasks.delete', label: 'حذف المهام', desc: 'إلغاء وحذف مهام المتابعة' },
      { key: 'tasks.assign', label: 'إسناد المهام للموظفين والأقسام', desc: 'تعيين المهام وتوزيعها بين الأقسام والموظفين' }
    ]
  },
  {
    id: 'backlog',
    title: 'قائمة Backlog التطوير المركزية',
    legacyGroup: 'Backlog التطوير (Product Backlog)',
    icon: '🧩',
    permissions: [
      { key: 'backlog.view', label: 'عرض Backlog التطوير المركزي', desc: 'الاطلاع على طلبات التطوير الموحدة وعدد العملاء المهتمين' },
      { key: 'backlog.create', label: 'إنشاء عناصر Backlog موحدة', desc: 'تجميع وربط طلبات العملاء المتشابهة في عنصر تطوير واحد' },
      { key: 'backlog.edit', label: 'تعديل أولوية ومسار Backlog', desc: 'تحديث حالة التطوير والمطور المسؤول' },
      { key: 'backlog.delete', label: 'حذف عناصر Backlog', desc: 'حذف عنصر من قائمة التطوير المركزية' },
      { key: 'backlog.manage', label: 'ترتيب وإدارة أولويات Backlog', desc: 'تنظيم خارطة التطوير واعتماد العناصر ذات الأولوية' }
    ]
  },
  {
    id: 'analytics_reports',
    title: 'لوحة القيادة والتقارير والتحليلات والذكاء الاصطناعي',
    legacyGroup: 'لوحة القيادة والتقارير (Dashboard & Reports)',
    icon: '📊',
    permissions: [
      { key: 'dashboard.view', label: 'عرض لوحة القيادة والمؤشرات', desc: 'الاطلاع على الإحصائيات والمؤشرات العامة', legacyKey: 'canViewDashboard' },
      { key: 'reports.view', label: 'استعراض التقارير الإحصائية', desc: 'عرض التقارير التحليلية والإحصائية العامة' },
      { key: 'reports.weekly', label: 'عرض وتوليد التقارير الأسبوعية والدورية', desc: 'الوصول إلى لوحة تقارير النشاط الأسبوعية والشهرية والسنوية وتوليدها' },
      { key: 'reports.geo', label: 'استعراض التقرير الجغرافي الشامل للولايات', desc: 'فتح التقرير التفاعلي لتوزيع العملاء والمشاكل حسب كل ولاية' },
      { key: 'reports.export', label: 'تصدير التقارير الإحصائية والدورية', desc: 'تصدير ونسخ التقارير بصيغ CSV و Markdown و JSON' },
      { key: 'analytics.view', label: 'استعراض التحليلات الذكية والتنبيهات', desc: 'عرض المؤشرات التحليلية المتقدمة وتنبيهات المتابعة', legacyKey: 'canAccessAi' },
      { key: 'analytics.view_risks', label: 'تحليل مخاطر انقطاع العملاء', desc: 'مراقبة تقييمات الصحة ومخاطر فقدان العملاء' },
      { key: 'analytics.view_insights', label: 'استخدام المساعد الذكي (AI Copilot)', desc: 'عرض وفتح المساعد التحليلي الذكي وتوليد الملخصات' },
      { key: 'ai.execute_actions', label: 'تنفيذ أوامر CRM عبر المساعد الذكي', desc: 'السماح للمساعد الذكي بتنفيذ التنقل والإنشاء والتعديل والحذف' }
    ]
  },
  {
    id: 'search_filters',
    title: 'البحث الشامل والفلاتر المتقدمة',
    legacyGroup: 'البحث والفلاتر (Search & Filters)',
    icon: '🔍',
    permissions: [
      { key: 'search.global', label: 'البحث الشامل في النظام', desc: 'البحث السريع في كافة البيانات' },
      { key: 'search.clients', label: 'البحث في سجلات العملاء', desc: 'البحث المتخصص حسب النشاط والاسم' },
      { key: 'filters.advanced', label: 'استخدام الفلاتر المتقدمة', desc: 'تطبيق معايير التصفية المتعددة والمركبة' },
      { key: 'filters.by_wilaya', label: 'التصفية الجغرافية بالولايات', desc: 'فرز العملاء جغرافياً حسب الولاية والبلدية' },
      { key: 'filters.by_program', label: 'التصفية حسب البرامج', desc: 'فرز العملاء حسب نوع البرنامج المرخص' }
    ]
  },
  {
    id: 'backups',
    title: 'النسخ الاحتياطي والاستيراد والتصفية',
    legacyGroup: 'النسخ الاحتياطي والأرشيف (Backups)',
    icon: '💾',
    permissions: [
      { key: 'backup.view', label: 'عرض النسخ الاحتياطية وسجلات الأمان', desc: 'الاطلاع على قائمة النسخ وسجلات التدقيق', legacyKey: 'canManageBackups' },
      { key: 'backup.create', label: 'إنشاء نسخ احتياطية يدوية', desc: 'أخذ لقطة فورية لقاعدة البيانات' },
      { key: 'backup.download', label: 'تحميل ملفات النسخ الاحتياطي', desc: 'تنزيل ملف .dum أو .json محلياً' },
      { key: 'backup.restore', label: 'استرجاع البيانات من نسخة احتياطية', desc: 'استعادة بيانات من نسخة سابقة' },
      { key: 'backup.delete', label: 'حذف النسخ الاحتياطية', desc: 'تنظيف ومسح النسخ القديمة' },
      { key: 'backup.purge', label: 'تصفية ومسح النسخ والسجلات', desc: 'تفريغ ومسح قاعدة البيانات والسجلات السحابية نهائياً' },
      { key: 'data.import', label: 'استيراد ملفات البيانات (.json / .dum / .csv)', desc: 'رفع واستيراد قواعد بيانات وملفات عملاء خارجية للنظام' },
      { key: 'system.purge', label: 'وحدة التصفية والمحو الشامل للبيانات (حساسة)', desc: 'محاكاة وتنفيذ محو أو تصفية قاعدة البيانات والسجلات السحابية' }
    ]
  },
  {
    id: 'admin_governance',
    title: 'إدارة المستخدمين والأقسام والحوكمة',
    legacyGroup: 'المستخدمون والحوكمة (Governance)',
    icon: '👑',
    permissions: [
      { key: 'users.view', label: 'عرض دليل الموظفين والمستخدمين', desc: 'الاطلاع على فريق العمل والمناصب', legacyKey: 'canManageEmployees' },
      { key: 'users.create', label: 'إضافة موظف/مستخدم جديد', desc: 'تسجيل حساب مستخدم جديد' },
      { key: 'users.edit', label: 'تعديل بيانات الموظفين والمناصب', desc: 'تحديث المنصب والمسمى والمسؤول المباشر' },
      { key: 'users.disable', label: 'تعطيل وتنشيط الحسابات', desc: 'إيقاف حساب موظف مؤقتاً أو إعادة تنشيطه' },
      { key: 'users.delete', label: 'حذف حساب مستخدم (يتطلب كلمة سر المسؤول)', desc: 'مسح حساب موظف نهائياً مع التحقق الإلزامي من كلمة مرور المسؤول العام (Gérant)', legacyKey: 'canDeleteEmployees' },
      { key: 'departments.view', label: 'استعراض هيكل الأقسام الأربعة', desc: 'الاطلاع على اختصاصات ومهام الأقسام' },
      { key: 'departments.create', label: 'إضافة قسم جديد', desc: 'استحداث قسم إداري جديد' },
      { key: 'departments.edit', label: 'تعديل مهام واختصاصات القسم', desc: 'تحديث المسؤوليات وتفاصيل القسم' },
      { key: 'departments.delete', label: 'حذف الأقسام', desc: 'حذف قسم إداري' },
      { key: 'permissions.view', label: 'عرض مصفوفة الصلاحيات', desc: 'الاطلاع على تفاصيل مصفوفة الصلاحيات الممنوحة' },
      { key: 'permissions.assign', label: 'منح الصلاحيات للموظفين', desc: 'تفعيل صلاحيات إضافية للموظف أو القسم' },
      { key: 'permissions.revoke', label: 'سحب الصلاحيات من الموظفين', desc: 'تعطيل صلاحيات معينة لموظف أو القسم' },
      { key: 'settings.view', label: 'عرض إعدادات النظام', desc: 'استعراض تفضيلات النظام واللغات والمظهر' },
      { key: 'settings.edit', label: 'تعديل وضبط تفضيلات النظام', desc: 'تغيير اللغة والمظهر والإعدادات العامة للواجهة' },
      { key: 'account.view', label: 'عرض الملف الشخصي', desc: 'الاطلاع على بيانات الجلسة النشطة' },
      { key: 'account.change_password', label: 'تغيير كلمة المرور الشخصية', desc: 'تحديث كلمة المرور الشخصية للمستخدم' },
      { key: 'account.manage_sessions', label: 'إدارة الجلسات وتبديل المستخدمين', desc: 'التحكم في تسجيلات الدخول وبوابة التبديل' }
    ]
  },
  {
    id: 'credits',
    title: 'الكريدي والمستحقات المالية للزبائن',
    legacyGroup: 'الكريدي والمستحقات (Client Credits)',
    icon: '💳',
    permissions: [
      { key: 'credits.view', label: 'عرض سجل الكريدي والمستحقات المالية', desc: 'الاطلاع على قائمة الزبائن المدينين والمبالغ المتبقية وتواريخ الاستحقاق' },
      { key: 'credits.create', label: 'إضافة كريدي / مستحق جديد', desc: 'تسجيل مستحق مالي جديد على الزبون مع نوع الخدمة وطريقة الدفع' },
      { key: 'credits.collect', label: 'تحصيل وتسجيل دفعات الكريدي', desc: 'إدخال الدفعات الجزئية أو الكلية وتحديث المبلغ المتبقي وسجل الخلاص' },
      { key: 'credits.edit', label: 'تعديل بيانات وتواريخ الكريدي', desc: 'تحديث المبلغ الإجمالي أو الحساب البنكي/CCP أو تاريخ الاستحقاق المتفق عليه' },
      { key: 'credits.delete', label: 'حذف سجلات الكريدي', desc: 'إلغاء أو حذف سجل كريدي من قائمة المستحقات' },
      { key: 'credits.export', label: 'تصدير كشف المستحقات والدفعات (CSV)', desc: 'تحميل كشف تفصيلي بالكريدي والمبالغ المحصلة والمتبقية' }
    ]
  }
];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap(g => g.permissions.map(p => p.key));

/**
 * Builds an explicit complete permissions map for a given department.
 * Every single permission in ALL_PERMISSIONS is definitively true or false.
 */
export function buildDeptPermissions(deptId) {
  const base = {};
  ALL_PERMISSIONS.forEach(p => { base[p] = false; });

  const grant = (list) => {
    list.forEach(p => { if (p in base) base[p] = true; });
  };

  // Common baseline permissions
  grant([
    'dashboard.view', 'search.global', 'search.clients',
    'filters.advanced', 'filters.by_wilaya', 'filters.by_program',
    'settings.view', 'settings.edit',
    'account.view', 'account.change_password', 'account.manage_sessions'
  ]);

  switch (deptId) {
    case 'pre_vente':
    case 'قسم ما قبل البيع':
    case 'ما قبل البيع':
    case 'Service Pré-vente':
      grant([
        'clients.view', 'clients.create', 'clients.edit', 'clients.view_sensitive',
        'clients.manage_status', 'clients.gps', 'clients.view_report',
        'clients.view_timeline', 'clients.view_contact_history',
        'contacts.view_history', 'contacts.create_entry', 'contacts.edit_entry',
        'features.view', 'features.create',
        'tasks.view', 'tasks.create', 'tasks.edit',
        'backlog.view',
        'analytics.view'
      ]);
      break;

    case 'commercial':
    case 'القسم التجاري':
    case 'قسم التجاري':
    case 'تجاري':
    case 'Service Commercial':
      grant([
        'clients.view', 'clients.create', 'clients.edit', 'clients.export',
        'clients.view_sensitive', 'clients.manage_status', 'clients.gps',
        'clients.view_report', 'clients.view_timeline', 'clients.view_contact_history',
        'programs.view', 'programs.create', 'programs.edit',
        'programs.view_licenses', 'programs.manage_licenses', 'programs.view_installations',
        'programs.sync_version', 'programs.view_explorer', 'programs.export',
        'contacts.view_history', 'contacts.create_entry', 'contacts.edit_entry',
        'reports.view', 'reports.weekly', 'reports.geo', 'reports.export',
        'tasks.view', 'tasks.create', 'tasks.edit',
        'backlog.view',
        'analytics.view'
      ]);
      break;

    case 'suivi':
    case 'قسم المتابعة':
    case 'المتابعة':
    case 'Service Suivi':
      grant([
        'clients.view', 'clients.create', 'clients.edit', 'clients.view_sensitive',
        'clients.manage_status', 'clients.gps', 'clients.cleanup', 'clients.view_report',
        'clients.view_timeline', 'clients.view_contact_history',
        'timeline.view', 'timeline.export',
        'issues.view', 'issues.create', 'issues.edit', 'issues.change_status',
        'issues.change_priority', 'issues.change_type', 'issues.add_notes',
        'features.view', 'features.create', 'features.edit', 'features.change_status',
        'features.add_notes', 'contacts.view_history', 'contacts.create_entry',
        'contacts.edit_entry', 'reports.view', 'reports.weekly', 'reports.geo',
        'tasks.view', 'tasks.create', 'tasks.edit', 'tasks.assign',
        'backlog.view', 'backlog.create', 'backlog.edit',
        'analytics.view', 'analytics.view_risks'
      ]);
      break;

    case 'technique':
    case 'tech':
    case 'القسم التقني':
    case 'قسم التقني':
    case 'تقني':
    case 'Service Technique':
      grant([
        'clients.view', 'clients.edit', 'clients.view_sensitive',
        'clients.view_timeline', 'clients.view_report',
        'timeline.view', 'timeline.sync',
        'programs.view', 'programs.create', 'programs.edit', 'programs.delete',
        'programs.view_licenses', 'programs.manage_licenses', 'programs.view_installations',
        'programs.sync_version', 'programs.view_explorer',
        'issues.view', 'issues.create', 'issues.edit', 'issues.delete', 'issues.change_status',
        'issues.change_priority', 'issues.change_type', 'issues.add_notes', 'issues.resolve',
        'issues.reopen', 'issues.close', 'features.view', 'features.create', 'features.edit',
        'features.delete', 'features.change_status', 'features.add_notes',
        'reports.weekly',
        'tasks.view', 'tasks.create', 'tasks.edit',
        'backlog.view', 'backlog.create', 'backlog.edit', 'backlog.manage',
        'analytics.view', 'analytics.view_risks'
      ]);
      break;

    case 'gerant':
    case 'الإدارة العليا':
    case 'المدير العام':
    case 'الرئيس':
    case 'GERANT':
      ALL_PERMISSIONS.forEach(p => { base[p] = true; });
      break;

    default:
      grant(['clients.view']);
      break;
  }

  return base;
}

export function createDefaultGerant(tenantId = 'default', gerantName = 'المدير العام (GERANT)') {
  return {
    id: 'gerant',
    tenantId: tenantId,
    name: gerantName,
    fullName: gerantName,
    username: 'gerant',
    position: 'المدير العام (Gérant)',
    department: 'الإدارة العليا',
    supervisor: '-',
    tasks: 'إدارة النظام الكاملة، تحديد الصلاحيات، الإشراف على جميع الأقسام',
    role: 'GERANT',
    status: 'نشط',
    // Default salted cryptographic hash for password 'admin'
    passwordHash: '4dc349bbbedc982acc537b311a18d4e17b97a766042561141561d3dcf8c0b9f4',
    passwordSalt: 'progilic_admin_salt_2026',
    createdAt: new Date().toISOString().split('T')[0],
    permissions: ALL_PERMISSIONS.reduce((acc, p) => ({ ...acc, [p]: true }), {})
  };
}

export const DEFAULT_STAFF_USERS = [
  createDefaultGerant('default')
];
