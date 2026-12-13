import { S } from '../state/store.js';
import locationsData from '../data/algeria-locations.json';
import { CRM_EXTRA_TRANSLATIONS } from './i18n-dictionaries.js';

export const SUPPORTED_LANGUAGES = ['ar', 'fr', 'en'];

export const frDict = {
  // Navigation & Headers
  "لوحة القيادة": "Tableau de bord",
  "العملاء": "Clients",
  "إضافة عميل": "Ajouter un client",
  "إضافة عميل جديد": "Ajouter un nouveau client",
  "تعديل": "Modifier",
  "عرض التفاصيل": "Voir les détails",
  "حفظ العميل": "Enregistrer le client",
  "حفظ التغييرات": "Enregistrer les modifications",
  "إلغاء": "Annuler",
  "تسجيل الخروج": "Déconnexion",
  "الوضع الليلي": "Mode sombre",
  "تغيير اللغة": "Changer de langue",
  "النسخ الاحتياطية": "Sauvegardes",
  "الرئيسية": "Accueil",
  "قائمة العملاء": "Liste des clients",
  "← قائمة العملاء": "← Liste des clients",
  "العميل غير موجود": "Client introuvable",
  "تأكيد الإجراء": "Confirmer l'action",
  "تأكيد": "Confirmer",
  "حذف": "Supprimer",
  "إغلاق": "Fermer",
  "مسح": "Effacer",
  "مسح الفلاتر": "Effacer les filtres",
  "تحديث": "Actualiser",
  "تصدير JSON": "Exporter JSON",
  "تصدير CSV": "Exporter CSV",
  "استيراد": "Importer",
  "تصفية/محو البيانات": "Purger / Réinitialiser",
  "المخطط الزمني العام": "Chronologie générale",
  "المخطط الزمني وسجل العمليات الشامل": "Chronologie & Journal d'Audit Global",
  "سجل الأنشطة المعتمدة": "Journal des activités validées",
  "تتبع زمني فوري وشامل لجميع العمليات المعتمدة في النظام مع توثيق اسم المستخدم المنفذ والتاريخ والوقت بدقة.": "Suivi temporel complet de toutes les opérations validées avec attribution à l'utilisateur.",
  "إجمالي العمليات المسجلة": "Opérations enregistrées",
  "عمليات اليوم": "Opérations d'aujourd'hui",
  "المستخدم الأكثر نشاطاً": "Utilisateur le plus actif",
  "مشاكل تم حلها": "Anomalies résolues",
  "تصفية باسم المستخدم المنفذ:": "Filtrer par utilisateur exécutant :",
  "جميع المستخدمين (الكل)": "Tous les utilisateurs (Tous)",
  "نوع العملية / القسم:": "Type d'opération / Dépt :",
  "جميع الأقسام والعمليات": "Toutes les opérations",
  "العملاء وحساباتهم": "Clients et comptes",
  "المشاكل والدعم الفني": "Anomalies et support",
  "البرامج والتراخيص": "Logiciels et licences",
  "المتطلبات والميزات": "Exigences et fonctionnalités",
  "سجل التواصل والمكالمات": "Historique des contacts",
  "النسخ الاحتياطي والأمان": "Sauvegarde et sécurité",
  "المستخدمون والصلاحيات": "Utilisateurs et permissions",
  "بحث فوري في العمليات:": "Recherche dans les opérations :",
  "ابحث: اسم المستخدم، العميل، تفاصيل الإجراء...": "Rechercher: utilisateur, client, détails...",
  "الفترة الزمنية:": "Période :",
  "اليوم": "Aujourd'hui",
  "أمس": "Hier",
  "آخر 7 أيام": "7 derniers jours",
  "هذا الشهر": "Ce mois-ci",
  "كل الأوقات": "Tout le temps",
  "مخصص 📅": "Personnalisé 📅",
  "من تاريخ:": "Du :",
  "إلى تاريخ:": "Au :",
  "إلغاء التواريخ": "Effacer dates",
  "عرض": "Affichage de",
  "عملية من أصل": "opérations sur",
  "عملية مسجلة": "enregistrées",
  "توثيق فوري معتمد": "Audit validé en temps réel",
  "لا توجد عمليات تطابق معايير البحث والفلترة": "Aucune opération ne correspond aux critères",
  "لم يتم العثور على أية عمليات للمستخدم أو الفترة الزمنية أو القسم المختار. يمكنك تجربة تغيير الفلاتر أو مسحها.": "Aucun résultat trouvé pour cette sélection. Essayez d'ajuster ou de réinitialiser vos filtres.",
  "إعادة ضبط ومسح الفلاتر": "Réinitialiser les filtres",
  "مسح جميع الفلاتر": "Effacer tous les filtres",
  "عملية معتمدة ومسجلة في النظام": "Opération validée et consignée",
  "فتح ملف العميل": "Ouvrir la fiche client",
  "طباعة": "Imprimer",

  // Executive Summary & Contracts / Renewals
  "الملخص التنفيذي": "Résumé exécutif",
  "أهم ما يتطلب انتباه الإدارة الآن": "Priorités nécessitant l'attention de la direction",
  "تذاكر عاجلة أو عالية مفتوحة": "Tickets urgents ou haute priorité ouverts",
  "عقود تجاوزت موعد تجديدها": "Contrats en retard de renouvellement",
  "عقود يحل تجديدها خلال 30 يوماً": "Contrats à renouveler dans les 30 jours",
  "تذاكر متجاوزة لمهلة SLA": "Tickets ayant dépassé le délai SLA",
  "عملاء بلا تواصل خلال 30 يومًا": "Clients sans contact depuis 30 jours",
  "عملاء بلا ولاية محددة (بيانات ناقصة)": "Clients sans wilaya définie (données incomplètes)",
  "لا توجد بنود تتطلب انتباهاً عاجلاً": "Aucun élément ne requiert d'attention urgente",
  "العقود والتجديدات": "Contrats et renouvellements",
  "حالة عقود الدعم ومواعيد التجديد": "Statut des contrats de support et échéances",
  "ساري": "En vigueur",
  "قيد التجديد": "En cours de renouvellement",
  "غير محدد": "Non défini",
  "تجديدات قادمة": "Renouvellements à venir",
  "تجديدات متجاوزة": "Renouvellements en retard",
  "تجديدات قريبة": "Proches échéances",
  "بلا تواصل": "Sans contact",
  "حالة عقد الدعم": "Statut du contrat de support",
  "تاريخ التجديد": "Date de renouvellement",
  "خلال": "Dans",
  "يوماً": "jours",

  // Statuses & Filters
  "الكل": "Tous",
  "نشط": "Actif",
  "نشطون": "Actifs",
  "محتمل": "Prospect",
  "متوقف": "Inactif",
  "مغلق": "Fermé",
  "قيد المتابعة": "En suivi",
  "قادم": "À venir",
  "منتهي": "Expiré",
  "إعدادات": "Paramètres",
  "تصفية وتحديد": "Filtrer & Sélectionner",
  "فلترة": "Filtres",
  "بحث عن عميل أو رقم هاتف...": "Rechercher un client, téléphone...",
  "ابحث: اسم، شركة، ولاية، نشاط، تخصص، هاتف...": "Rechercher: nom, société, wilaya, téléphone...",
  "بحث سريع في اللوحة...": "Recherche rapide dans le tableau...",
  "تصدير البيانات": "Exporter les données",
  "إعادة ضبط": "Réinitialiser",
  "جميع العملاء": "Tous les clients",
  "عميل نشط": "Client actif",
  "حالة العميل": "Statut du client",
  "تمت إضافته في": "Ajouté le",
  "ترتيب:": "Trier par :",
  "رقم العميل": "N° Client",
  "نقاط التقييم": "Score d'évaluation",
  "تاريخ التواصل": "Date de contact",
  "انتهاء العقد": "Fin du contrat",
  "تصاعدي": "Croissant",
  "تنازلي": "Décroissant",
  "نتيجة لـ": "résultats pour",
  "الاسم": "Nom",
  "الشركة": "Société",
  "الولاية": "Wilaya",
  "النشاط": "Activité",
  "التخصص": "Spécialité",
  "الهاتف": "Téléphone",
  "البرنامج": "Programme",

  // Form Fields & Modals
  "الاسم الكامل": "Nom complet",
  "المؤسسة / الشركة": "Entreprise / Société",
  "الشركة / المؤسسة": "Entreprise / Société",
  "رقم الهاتف": "Numéro de téléphone",
  "العنوان": "Adresse",
  "البلدية": "Commune",
  "المنطقة / الحي": "Quartier / Secteur",
  "العنوان / المنطقة / الحي": "Adresse / Quartier",
  "ملاحظات": "Remarques",
  "ملاحظات عامة": "Notes générales",
  "اختر الولاية": "Sélectionner la wilaya",
  "اختر البلدية": "Sélectionner la commune",
  "اختر النشاط": "Sélectionner l'activité",
  "اختر التخصص": "Sélectionner la spécialité",
  "النشاط الرئيسي": "Activité principale",
  "تخصص النشاط": "Spécialité d'activité",
  "حالة العقد والارتباط": "Statut du contrat",
  "الحالة": "Statut",
  "آخر تواصل": "Dernier contact",
  "تاريخ البداية": "Date de début",
  "تاريخ النهاية": "Date d'échéance",
  "تاريخ البداية / التثبيت": "Date de début / Installation",
  "تاريخ الانتهاء": "Date d'expiration",
  "اتركه فارغاً إذا كان مدى الحياة": "Laisser vide si licence à vie",
  "عدد الأجهزة": "Nombre d'appareils",
  "عدد الأجهزة المرخصة": "Appareils sous licence",
  "البرنامج / المنتج *": "Programme / Produit *",
  "المنصة": "Plateforme",
  "نوع البرنامج": "Type de programme",
  "النوع": "Type",
  "📦 تسجيل أول برنامج ترخيص (اختياري للعميل النشط)": "📦 Enregistrer le premier programme (facultatif)",
  "اسم البرنامج المرخص": "Nom du programme licencié",
  "تعديل البرنامج": "Modifier le programme",
  "إضافة برنامج جديد": "Ajouter un nouveau programme",
  "إضافة البرنامج": "Ajouter le programme",

  // Issues & Tickets
  "المشاكل والتذاكر": "Tickets et Incidents",
  "+ مشكلة جديدة": "+ Nouveau ticket",
  "تعديل المشكلة": "Modifier le ticket",
  "تسجيل مشكلة جديدة": "Enregistrer un nouveau ticket",
  "عنوان المشكلة باختصار *": "Titre du problème *",
  "نوع المشكلة": "Type de ticket",
  "المصدر": "Source",
  "أولوية المشكلة": "Priorité du ticket",
  "حالة المشكلة": "Statut du ticket",
  "نسبة الثقة التقريبية (%)": "Niveau de confiance (%)",
  "ملاحظات تقنية / تشخيص": "Notes techniques / Diagnostic",
  "الحل المقترح أو المنفذ": "Solution proposée ou appliquée",
  "فرصة ميزة جديدة في المنظومة": "Opportunité d'amélioration produit",
  "مشاكل مفتوحة": "Tickets ouverts",
  "فرص ميزات": "Opportunités",
  "لا توجد مشاكل مسجلة لهذا العميل": "Aucun ticket enregistré pour ce client",
  "تسجيل أول مشكلة": "Enregistrer le premier ticket",
  "✓ تم الحل": "✓ Résolu",
  "ثقة": "confiance",
  "فرصة ميزة": "Opportunité produit",
  "الحل:": "Solution :",

  // Requirements
  "المتطلبات والاقتراحات": "Exigences & Suggestions",
  "+ طلب جديد": "+ Nouvelle demande",
  "تعديل الطلب": "Modifier la demande",
  "تسجيل طلب أو ميزة جديدة": "Enregistrer une exigence ou suggestion",
  "عنوان الطلب *": "Titre de l'exigence *",
  "نوع الطلب": "Type de demande",
  "الأثر المتوقع": "Impact attendu",
  "أولوية التنفيذ": "Priorité de réalisation",
  "حالة الطلب": "Statut de la demande",
  "تفاصيل الطلب ومبرراته": "Détails et justifications",
  "لا توجد متطلبات مسجلة": "Aucune exigence enregistrée",
  "تسجيل أول طلب": "Enregistrer la première demande",
  "تأثير": "Impact",

  // Contacts
  "سجل الاتصال": "Historique des contacts",
  "📞 التواصل": "📞 Contacts",
  "سجلات تواصل": "Historique des contacts",
  "تواصل مسجل": "contacts enregistrés",
  "+ تسجيل تواصل": "+ Enregistrer un contact",
  "تسجيل تواصل مع العميل": "Enregistrer un échange client",
  "طريقة التواصل": "Canal de contact",
  "ملاحظات التواصل": "Notes de l'échange",
  "لا توجد سجلات تواصل بعد": "Aucun historique d'échange pour l'instant",
  "سجّل أول تواصل مع هذا العميل": "Enregistrez le premier contact avec ce client",

  // Programs Tab & Badges
  "إجمالي البرامج": "Total programmes",
  "إجمالي الأجهزة": "Total appareils",
  "نشط /": "Actif /",
  "منتهي": "Expiré",
  "قائمة البرامج": "Liste des programmes",
  "+ برنامج جديد": "+ Nouveau programme",
  "لا توجد برامج مرتبطة بهذا العميل": "Aucun programme associé à ce client",
  "إضافة أول برنامج": "Ajouter le premier programme",
  "جهاز مُرخَّص": "appareil(s) licencié(s)",
  "بدون انتهاء": "Illimité / À vie",
  "لا برامج": "Aucun programme",
  "برامج": "programmes",
  "جهاز": "appareil(s)",

  // Timeline
  "الخط الزمني": "Chronologie",
  "⏱️ الخط الزمني": "⏱️ Chronologie",
  "الخط الزمني للنشاط": "Chronologie des activités",
  "🔄 تحديث": "🔄 Actualiser",
  "لا توجد أحداث مسجلة للعميل حتى الآن. سيتم تسجيل التفاعلات تلقائياً هنا.": "Aucun événement enregistré pour ce client. Les interactions apparaîtront ici automatiquement.",
  "المنفذ:": "Effectué par :",

  // Report
  "التقرير": "Rapport",
  "📊 التقرير": "📊 Rapport",
  "مستوى الخطر": "Niveau de risque",
  "مستوى الفرصة": "Niveau d'opportunité",
  "متطلبات": "Exigences",
  "🏢 الملف التجاري": "🏢 Profil commercial",
  "📦 البرامج والتراخيص": "📦 Logiciels et licences",
  "الفترة:": "Période :",
  "تاريخ التقرير:": "Date du rapport :",
  "خطر عالٍ": "Risque élevé",
  "تحت المراقبة": "Sous surveillance",
  "وضع مستقر": "Situation stable",
  "عالية": "Haute",
  "متوسطة": "Moyenne",
  "منخفضة": "Basse",

  // Intelligence & Advisor
  "الذكاء": "Intelligence",
  "🧠 الذكاء": "🧠 Intelligence",
  "الذكاء الاصطناعي العالمي": "Intelligence Globale",
  "تحليل ذكي تلقائي": "Analyse intelligente automatisée",
  "مرصاد PROGILIC الذكي": "Sentinelle Intelligente PROGILIC",
  "تنبيهات استباقية وتوصيات وقائية مبنية على تحليل المخاطر": "Alertes préventives et recommandations basées sur l'analyse des risques",
  "مؤشر السلامة العامة": "Indice de santé global",
  "مؤشر السلامة العام": "Indice de santé global",
  "نقاط الصحة والتشغيل": "Score santé & opérations",
  "نقاط العميل": "Score client",
  "عميل متميز": "Client remarquable",
  "عميل جيد": "Bon client",
  "يحتاج متابعة": "Nécessite un suivi",
  "خطر عالي": "Risque critique",
  "ممتاز": "Excellent",
  "مستقر": "Stable",
  "متابعة": "À suivre",
  "خطر": "Critique",

  // Dashboard & Metrics
  "أهلاً بك في منصة إدارة العملاء": "Bienvenue sur la plateforme CRM",
  "تبدو لوحة التحكم فارغة حالياً. ابدأ بإضافة أول عميل لك لتتمكن من تتبع البرامج، التراخيص، وإدارة تذاكر الدعم الفني بكل سهولة.": "Le tableau de bord semble vide. Commencez par ajouter votre premier client pour suivre vos licences et tickets.",
  "المشاكل المفتوحة": "Tickets ouverts",
  "تراخيص فعالة": "Licences actives",
  "تنبيهات النظام": "Alertes système",
  "إجمالي العملاء": "Total clients",
  "الأجهزة المرخصة": "Appareils licenciés",
  "الطلبات المعلقة": "Tickets en attente",
  "البرامج المرخصة": "Logiciels licenciés",
  "الطلبات الفنية المعلقة": "Demandes support en attente",
  "الولاية الجغرافية": "Wilaya géographique",
  "آخر نشاط": "Dernière activité",
  "الملف": "Fiche",
  "استعراض": "Consulter",
  "اسم الشريك والشركة": "Partenaire & Société",
  "لوحة القيادة والمؤشرات الاستراتيجية": "Tableau de bord stratégique",
  "نظام المراقبة الاستباقية والتحليلات المتطورة للمنظومة": "Système de veille proactive et d'analytique CRM",
  "التوزيع الجغرافي للعملاء": "Répartition géographique des clients",
  "توزيع البرامج والتراخيص": "Répartition des programmes et licences",
  "تحليل مؤشر الصحة التشغيلية": "Analyse de la santé opérationnelle",
  "قائمة المتابعة الاستباقية للعملاء": "Liste de surveillance proactive",
  "العميل والمؤسسة": "Client & Entreprise",
  "البرامج والتراخيص": "Programmes & Licences",
  "الطلبات": "Tickets",
  "الصحة": "Santé",
  "الإجراء": "Action",
  "جميع الولايات": "Toutes les wilayas",
  "جميع البرامج": "Tous les programmes",
  "جميع الفئات": "Toutes les catégories",

  // Business Activities & Specialties
  "تجارة جملة": "Commerce de gros",
  "تجارة تجزئة": "Commerce de détail",
  "مواد التغليف والتعليب والحلويات بالجملة": "Matériel d'emballage, de conditionnement et confiseries en gros",
  "مواد التغليف والتعليب والحلويات بالتجزئة": "Matériel d'emballage, de conditionnement et confiseries au détail",
  "مواد غذائية بالجملة": "Produits alimentaires en gros",
  "إلكترونيات بالجملة": "Électronique en gros",
  "ملابس وأقمشة بالجملة": "Vêtements et tissus en gros",
  "مواد بناء بالجملة": "Matériaux de construction en gros",
  "أدوية وشبه صيدلاني بالجملة": "Médicaments et produits parapharmaceutiques en gros",
  "أخرى (جملة)": "Autres (gros)",
  "سوبرماركت / بقالة": "Supermarché / Épicerie",
  "محل ملابس وأزياء": "Magasin de vêtements et mode",
  "عطور وتجميل": "Parfumerie et produits de beauté",
  "خردوات ومواد بناء": "Quincaillerie et matériaux de construction",
  "أثاث ومفروشات": "Meubles et ameublement",
  "قطع غيار سيارات": "Pièces automobiles",
  "إلكترونيات وكهرومنزلية": "Électronique et électroménager",
  "أخرى (تجزئة)": "Autres (détail)",
  "وكالة سياحة وأسفار": "Agence de tourisme et de voyages",
  "وكالة إعلانات واتصال": "Agence de publicité et de communication",
  "خدمات تنظيف وصيانة": "Services de nettoyage et de maintenance",
  "خدمات استشارية": "Services de conseil",
  "كراء السيارات": "Location de voitures",
  "أخرى (خدمات)": "Autres (services)",
  "صناعة غذائية": "Industrie agroalimentaire",
  "صناعة بلاستيك": "Industrie plastique",
  "صناعة نسيج": "Industrie textile",
  "صناعة معدنية": "Industrie métallurgique",
  "أخرى (صناعة)": "Autres (industrie)",
  "مطعم تقليدي": "Restaurant traditionnel",
  "وجبات سريعة": "Restauration rapide",
  "مقهى / قاعة شاي": "Café / Salon de thé",
  "فندق / نزل": "Hôtel / Auberge",
  "قاعة حفلات": "Salle des fêtes",
  "أخرى (إطعام)": "Autres (restauration)",
  "صيدلية / شبه صيدلي": "Pharmacie / Parapharmacie",
  "عيادة طبية": "Cabinet médical",
  "مخبر تحاليل": "Laboratoire d'analyses",
  "عيادة أسنان": "Cabinet dentaire",
  "أخرى (صحة)": "Autres (santé)",
  "مدرسة خاصة": "École privée",
  "معهد تكوين": "Institut de formation",
  "مدرسة لغات": "École de langues",
  "أخرى (تعليم)": "Autres (éducation)",
  "ترقية عقارية": "Promotion immobilière",
  "مقاولات بناء": "Entreprise de construction",
  "مكتب دراسات": "Bureau d'études",
  "أخرى (بناء)": "Autres (construction)",
  "نقل بضائع": "Transport de marchandises",
  "نقل مسافرين": "Transport de voyageurs",
  "خدمات توصيل": "Services de livraison",
  "أخرى (نقل)": "Autres (transport)",
  "إنتاج زراعي": "Production agricole",
  "تربية مواشي ودواجن": "Élevage de bétail et de volailles",
  "أخرى (زراعة)": "Autres (agriculture)",
  "برمجيات وتطوير": "Logiciels et développement",
  "بيع وصيانة حواسيب": "Vente et maintenance informatique",
  "أخرى (تقنية)": "Autres (technologie)",
  "وكالة تأمين": "Agence d'assurance",
  "مكتب محاسبة": "Cabinet comptable",
  "أخرى (مالية)": "Autres (finance)",
  "نشاط غير مصنف": "Activité non classée",
  "شركة خدمات": "Société de services",
  "صناعة / تصنيع": "Industrie / Fabrication",
  "مطاعم وفنادق": "Restauration & Hôtellerie",
  "صحة وصيدلة": "Santé & Pharmacie",
  "تعليم وتكوين": "Éducation & Formation",
  "بناء وعقارات": "Bâtiment & Immobilier",
  "نقل ولوجستيك": "Transport & Logistique",
  "زراعة وأغذية": "Agriculture & Agroalimentaire",
  "تقنية ومعلوماتية": "Technologies & Informatique",
  "مالية وتأمين": "Finance & Assurances",
  "أخرى": "Autres",

  // Program Types & Platforms
  "تجاري": "Commercial",
  "إنتاجي": "Production",
  "لوحة تحكم": "Tableau de bord",
  "خدمي": "Services",

  // Priorities & Issue Statuses
  "أولوية": "Priorité",
  "عاجل": "Urgent",
  "عالية": "Haute",
  "عالي": "Élevé",
  "متوسطة": "Moyenne",
  "متوسط": "Moyen",
  "منخفضة": "Basse",
  "منخفض": "Faible",
  "مفتوح": "Ouvert",
  "قيد المعالجة": "En cours",
  "محلول": "Résolu",
  "مقترح": "Proposé",
  "قيد الدراسة": "À l'étude",
  "مخطط": "Planifié",
  "منفذ": "Réalisé",
  "مرفوض": "Rejeté",
  "خطأ تقني": "Bug technique",
  "أداء": "Performance",
  "استفسار": "Question / Support",
  "طلب ميزة": "Demande de fonctionnalité",
  "خطأ مستخدم": "Erreur utilisateur",
  "نظام": "Système",
  "عميل": "Client",
  "سوء استخدام": "Mauvaise manipulation",
  "شبكة": "Réseau",
  "غير محدد": "Non défini",
  "ميزة جديدة": "Nouvelle fonctionnalité",
  "تحسين": "Amélioration",

  // Sync & Storage Bar
  "وضع الأوفلاين": "Mode hors-ligne",
  "عمليات محلياً": "opérations enregistrées localement",
  "جاري رفع المزامنة": "Synchronisation en cours",
  "عمليات معلقة": "opérations en attente",
  "خطأ في المزامنة، سيتم إعادة المحاولة...": "Erreur de synchro, nouvelle tentative en cours...",
  "تم المزامنة تلقائياً": "Synchronisé avec le cloud",
  "متصل بالسحابة": "Connecté au cloud",
  "النسخ الاحتياطية المؤرشفة": "Sauvegardes archivées",
  "إدارة النسخ الاحتياطية": "Gestion des sauvegardes",
  "إنشاء نسخة الآن": "Créer une sauvegarde maintenant",

  // Danger Zone
  "منطقة الخطر": "Zone de danger",
  "حذف هذا العميل يحذف جميع مشاكله ومتطلباته نهائياً ولا يمكن التراجع": "La suppression de ce client effacera définitivement ses données associées (irréversible).",
  "حذف العميل نهائياً": "Supprimer définitivement le client",

  // AI Assistant Widget
  "المساعد الذكي": "Assistant Intelligent",
  "مساعد CRM الذكي": "Assistant CRM Intelligent",
  "أمر صوتي أو نصي لتشغيل المنظومة": "Commande vocale ou textuelle pour piloter le CRM",
  "اكتب أمراً أو استفساراً...": "Tapez une commande ou question...",
  "تحدث الآن...": "Parlez maintenant...",
  "تنفيذ الإجراء": "Exécuter l'action",
  "استمع": "Écouter",
  "الذكاء الاصطناعي": "Intelligence Artificielle",

  // Auth Screen
  "تسجيل الدخول": "Connexion",
  "إنشاء حساب جديد": "Créer un compte",
  "أهلاً بك مجدداً! يرجى إدخال بياناتك للوصول إلى لوحة التحكم.": "Bienvenue ! Veuillez renseigner vos identifiants pour accéder au CRM.",
  "سجل بياناتك للانضمام إلى منصة PROGILIC CRM.": "Inscrivez vos informations pour rejoindre la plateforme PROGILIC CRM.",
  "البريد الإلكتروني للشركة": "Adresse email professionnelle",
  "البريد الإلكتروني": "Adresse email",
  "الاسم الكامل": "Nom complet",
  "كلمة المرور": "Mot de passe",
  "كلمة المرور الجديدة": "Nouveau mot de passe",
  "تأكيد كلمة المرور الجديدة": "Confirmer le nouveau mot de passe",
  "تذكرني": "Se souvenir de moi",
  "نسيت كلمة المرور؟": "Mot de passe oublié ?",
  "أو الدخول بواسطة": "Ou se connecter avec",
  "أو التسجيل بواسطة": "Ou s'inscrire avec",
  "قوة كلمة المرور:": "Force du mot de passe :",
  "قصيرة جداً": "Très court",
  "ضعيفة": "Faible",
  "متوسطة": "Moyenne",
  "قوية": "Fort",
  "قوية جداً": "Très fort",
  "إنشاء الحساب وتفعيل البريد": "Créer le compte et envoyer l'email de validation",
  "استعادة كلمة المرور": "Réinitialisation du mot de passe",
  "إعادة تعيين كلمة المرور": "Réinitialiser le mot de passe",
  "أدخل بريدك الإلكتروني المسجل وسنقوم بإرسال رابط فوري لإعادة تعيين كلمة المرور الخاصة بك.": "Entrez votre e-mail enregistré et nous vous enverrons un lien pour réinitialiser votre mot de passe.",
  "إرسال رابط إعادة التعيين": "Envoyer le lien de réinitialisation",
  "العودة لصفحة تسجيل الدخول": "Retour à la page de connexion",
  "تعيين كلمة المرور الجديدة": "Définir le nouveau mot de passe",
  "يرجى تعيين كلمة مرور قوية وجديدة لحسابك المسجل:": "Veuillez définir un nouveau mot de passe robuste pour votre compte :",
  "حفظ كلمة المرور الجديدة": "Enregistrer le nouveau mot de passe",
  "إلغاء والعودة للدخول": "Annuler et revenir à la connexion",
  "تفعيل الحساب مطلوب": "Validation de compte requise",
  "لقد أرسلنا رابط تفعيل إلى البريد الإلكتروني:": "Nous avons envoyé un lien de confirmation à l'adresse email :",
  "التعليمات:": "Instructions :",
  "1. افتح علبة الوارد لبريدك الإلكتروني واضغط على الرابط المرسل لتفعيل حسابك.": "1. Ouvrez votre boîte mail et cliquez sur le lien pour activer votre compte.",
  "2. إذا تم التفعيل بنجاح، انقر على زر \"التحقق من حالة التفعيل\" بالأسفل.": "2. Si validé avec succès, cliquez sur le bouton \"Vérifier la validation\" ci-dessous.",
  "3. إذا لم تصلك الرسالة بعد بضع دقائق، تفقّد مجلد \"الرسائل غير المرغوب فيها (Spam)\" أو اضغط على \"إعادة إرسال رابط التفعيل\".": "3. Si vous ne recevez rien après quelques minutes, vérifiez vos spams ou cliquez sur \"Renvoyer le lien\".",
  "⚡ التحقق من حالة التفعيل والدخول": "⚡ Vérifier la validation et accéder",
  "✉️ إعادة إرسال الرابط": "✉️ Renvoyer le lien",
  "🚪 تسجيل الخروج": "🚪 Déconnexion",
  "التحقق من حالة التفعيل والدخول": "Vérifier le statut de validation et se connecter",
  "إعادة إرسال الرابط": "Renvoyer l'email",
  "لوحة التحكم والمتابعة الذكية وإدارة علاقات العملاء في بيئة سحابية فائقة الأداء وعالية الأمان.": "Tableau de bord intelligent et CRM d'entreprise dans un environnement cloud haute performance et sécurisé.",
  "جاري تسجيل الدخول...": "Connexion en cours...",
  "جاري إنشاء الحساب...": "Création du compte en cours...",
  "يرجى إدخال البريد الإلكتروني وكلمة المرور.": "Veuillez saisir votre adresse email et votre mot de passe.",
  "يرجى استخدام كلمة مرور أقوى (متوسطة على الأقل).": "Veuillez utiliser un mot de passe plus sécurisé (moyen au minimum).",
  "تم إنشاء الحساب بنجاح وإرسال بريد تفعيل الحساب!": "Compte créé avec succès et email de vérification envoyé !",
  "تم إنشاء الحساب ولكن فشل إرسال بريد التفعيل: ": "Compte créé mais échec de l'envoi de l'email de vérification : ",
  "حدث خطأ أثناء إنشاء حسابك.": "Une erreur s'est produite lors de la création de votre compte.",
  "البريد الإلكتروني مستخدم بالفعل. يرجى تسجيل الدخول.": "Cette adresse email est déjà utilisée. Veuillez vous connecter.",
  "البريد الإلكتروني غير صحيح.": "Adresse email non valide.",
  "صيغة البريد الإلكتروني غير صحيحة.": "Format d'adresse email non valide.",
  "كلمة المرور ضعيفة للغاية.": "Le mot de passe est trop faible.",
  "يرجى تفعيل بريدك الإلكتروني أولاً للوصول إلى النظام.": "Veuillez d'abord vérifier votre email pour accéder au système.",
  "تم تسجيل الدخول بنجاح!": "Connexion réussie !",
  "البريد الإلكتروني أو كلمة المرور غير صحيحة.": "Adresse email ou mot de passe incorrect.",
  "جاري إرسال رابط إعادة التعيين...": "Envoi du lien de réinitialisation...",
  "تم إرسال بريد إعادة تعيين كلمة المرور بنجاح. يرجى مراجعة بريدك الوارد.": "Email de réinitialisation envoyé avec succès. Veuillez vérifier votre boîte mail.",
  "فشل إرسال بريد إعادة التعيين.": "Échec de l'envoi de l'email de réinitialisation.",
  "لا يوجد حساب مسجل بهذا البريد الإلكتروني.": "Aucun compte trouvé avec cet email.",
  "جاري الإرسال...": "Envoi en cours...",
  "تم إعادة إرسال رابط التفعيل بنجاح. يرجى تفقّد بريدك الإلكتروني.": "Lien de vérification renvoyé avec succès. Veuillez vérifier votre boîte mail.",
  "لم نتمكن من العثور على حسابك الحالي.": "Compte actuel introuvable.",
  "تم إرسال عدد كبير من طلبات التفعيل مؤخراً. يرجى الانتظار دقيقة قبل المحاولة مرة أخرى.": "Trop de requêtes récentes. Veuillez patienter une minute avant de réessayer.",
  "جاري التحقق...": "Vérification en cours...",
  "تم تفعيل حسابك بنجاح! جاري تحميل البيانات...": "Compte vérifié avec succès ! Chargement des données...",
  "لم يتم تفعيل البريد الإلكتروني بعد. يرجى فتح الرسالة المرسلة وتأكيد حسابك.": "Email non encore vérifié. Veuillez ouvrir le mail et confirmer votre compte.",
  "تم إلغاء عملية الدخول بواسطة المستخدم.": "Connexion annulée par l'utilisateur.",
  "فشل تسجيل الدخول باستخدام Google: ": "Échec de connexion avec Google : ",
  "فشل تسجيل الدخول باستخدام Facebook: ": "Échec de connexion avec Facebook : ",
  "كلمتا المرور غير متطابقتين.": "Les mots de passe ne correspondent pas.",
  "اللغة": "Langue",
  "العربية": "Arabe",
  "الفرنسية": "Français",
  "الإنجليزية": "Anglais"
};

export const enDict = {
  // Navigation & Headers
  "لوحة القيادة": "Dashboard",
  "العملاء": "Clients",
  "إضافة عميل": "Add Client",
  "إضافة عميل جديد": "Add New Client",
  "تعديل": "Edit",
  "عرض التفاصيل": "View Details",
  "حفظ العميل": "Save Client",
  "حفظ التغييرات": "Save Changes",
  "إلغاء": "Cancel",
  "تسجيل الخروج": "Log Out",
  "الوضع الليلي": "Dark Mode",
  "تغيير اللغة": "Change Language",
  "النسخ الاحتياطية": "Backups",
  "الرئيسية": "Home",
  "قائمة العملاء": "Clients List",
  "← قائمة العملاء": "← Clients List",
  "العميل غير موجود": "Client not found",
  "تأكيد الإجراء": "Confirm Action",
  "تأكيد": "Confirm",
  "حذف": "Delete",
  "إغلاق": "Close",
  "مسح": "Clear",
  "مسح الفلاتر": "Clear Filters",
  "تحديث": "Refresh",
  "تصدير JSON": "Export JSON",
  "تصدير CSV": "Export CSV",
  "استيراد": "Import",
  "تصفية/محو البيانات": "Purge / Reset DB",
  "المخطط الزمني العام": "Global Timeline",
  "المخطط الزمني وسجل العمليات الشامل": "Global Timeline & Audit Activity Log",
  "سجل الأنشطة المعتمدة": "Validated Activities Log",
  "تتبع زمني فوري وشامل لجميع العمليات المعتمدة في النظام مع توثيق اسم المستخدم المنفذ والتاريخ والوقت بدقة.": "Comprehensive real-time tracking of all validated CRM operations with precise user attribution and timestamps.",
  "إجمالي العمليات المسجلة": "Total Operations Logged",
  "عمليات اليوم": "Today's Operations",
  "المستخدم الأكثر نشاطاً": "Most Active User",
  "مشاكل تم حلها": "Resolved Issues",
  "تصفية باسم المستخدم المنفذ:": "Filter by user performing action:",
  "جميع المستخدمين (الكل)": "All Users (All)",
  "نوع العملية / القسم:": "Operation Type / Category:",
  "جميع الأقسام والعمليات": "All Categories & Actions",
  "العملاء وحساباتهم": "Clients & Accounts",
  "المشاكل والدعم الفني": "Issues & Support",
  "البرامج والتراخيص": "Software & Licenses",
  "المتطلبات والميزات": "Requirements & Features",
  "سجل التواصل والمكالمات": "Contact History & Calls",
  "النسخ الاحتياطي والأمان": "Backups & Security",
  "المستخدمون والصلاحيات": "Users & Permissions",
  "بحث فوري في العمليات:": "Instant Search in Logs:",
  "ابحث: اسم المستخدم، العميل، تفاصيل الإجراء...": "Search: user name, client, action details...",
  "الفترة الزمنية:": "Time Period:",
  "اليوم": "Today",
  "أمس": "Yesterday",
  "آخر 7 أيام": "Last 7 Days",
  "هذا الشهر": "This Month",
  "كل الأوقات": "All Time",
  "مخصص 📅": "Custom Range 📅",
  "من تاريخ:": "From Date:",
  "إلى تاريخ:": "To Date:",
  "إلغاء التواريخ": "Clear Dates",
  "عرض": "Showing",
  "عملية من أصل": "operations of",
  "عملية مسجلة": "recorded",
  "توثيق فوري معتمد": "Verified Real-Time Audit",
  "لا توجد عمليات تطابق معايير البحث والفلترة": "No operations found matching filter criteria",
  "لم يتم العثور على أية عمليات للمستخدم أو الفترة الزمنية أو القسم المختار. يمكنك تجربة تغيير الفلاتر أو مسحها.": "No logged activities found for this user, date range, or category. Try clearing or adjusting filters.",
  "إعادة ضبط ومسح الفلاتر": "Reset & Clear Filters",
  "مسح جميع الفلاتر": "Clear All Filters",
  "عملية معتمدة ومسجلة في النظام": "Operation validated and committed to system",
  "فتح ملف العميل": "Open client profile",
  "طباعة": "Print",

  // Executive Summary & Contracts / Renewals
  "الملخص التنفيذي": "Executive Summary",
  "أهم ما يتطلب انتباه الإدارة الآن": "Key priorities requiring management attention",
  "تذاكر عاجلة أو عالية مفتوحة": "Open urgent or high priority tickets",
  "عقود تجاوزت موعد تجديدها": "Overdue contract renewals",
  "عقود يحل تجديدها خلال 30 يوماً": "Contracts due for renewal within 30 days",
  "تذاكر متجاوزة لمهلة SLA": "Tickets exceeding SLA deadline",
  "عملاء بلا تواصل خلال 30 يومًا": "Clients without contact in 30 days",
  "عملاء بلا ولاية محددة (بيانات ناقصة)": "Clients without specified wilaya (incomplete data)",
  "لا توجد بنود تتطلب انتباهاً عاجلاً": "No items requiring urgent attention",
  "العقود والتجديدات": "Contracts & Renewals",
  "حالة عقود الدعم ومواعيد التجديد": "Support contracts status and renewal dates",
  "ساري": "Active",
  "قيد التجديد": "Under Renewal",
  "غير محدد": "Unspecified",
  "تجديدات قادمة": "Upcoming Renewals",
  "تجديدات متجاوزة": "Overdue Renewals",
  "تجديدات قريبة": "Renewals Due Soon",
  "بلا تواصل": "No Contact",
  "حالة عقد الدعم": "Support Contract Status",
  "تاريخ التجديد": "Renewal Date",
  "خلال": "Within",
  "يوماً": "days",

  // Statuses & Filters
  "الكل": "All",
  "نشط": "Active",
  "نشطون": "Active",
  "محتمل": "Prospect",
  "متوقف": "Inactive",
  "مغلق": "Closed",
  "قيد المتابعة": "In Follow-up",
  "قادم": "Upcoming",
  "منتهي": "Expired",
  "إعدادات": "Settings",
  "تصفية وتحديد": "Filter & Select",
  "فلترة": "Filters",
  "بحث عن عميل أو رقم هاتف...": "Search client, phone...",
  "ابحث: اسم، شركة، ولاية، نشاط، تخصص، هاتف...": "Search: name, company, wilaya, phone...",
  "بحث سريع في اللوحة...": "Quick search in dashboard...",
  "تصدير البيانات": "Export Data",
  "إعادة ضبط": "Reset",
  "جميع العملاء": "All Clients",
  "عميل نشط": "Active Client",
  "حالة العميل": "Client Status",
  "تمت إضافته في": "Added on",
  "ترتيب:": "Sort by:",
  "رقم العميل": "Client ID",
  "نقاط التقييم": "Score",
  "تاريخ التواصل": "Last Contact Date",
  "انتهاء العقد": "Contract End Date",
  "تصاعدي": "Ascending",
  "تنازلي": "Descending",
  "نتيجة لـ": "results for",
  "الاسم": "Name",
  "الشركة": "Company",
  "الولاية": "Province",
  "النشاط": "Business",
  "التخصص": "Specialty",
  "الهاتف": "Phone",
  "البرنامج": "Software",

  // Form Fields & Modals
  "الاسم الكامل": "Full Name",
  "المؤسسة / الشركة": "Company / Organization",
  "الشركة / المؤسسة": "Company / Organization",
  "رقم الهاتف": "Phone Number",
  "العنوان": "Address",
  "البلدية": "Municipality",
  "المنطقة / الحي": "District / Sector",
  "العنوان / المنطقة / الحي": "Address / District",
  "ملاحظات": "Notes",
  "ملاحظات عامة": "General Notes",
  "اختر الولاية": "Select Province (Wilaya)",
  "اختر البلدية": "Select Municipality",
  "اختر النشاط": "Select Business Field",
  "اختر التخصص": "Select Specialty",
  "النشاط الرئيسي": "Main Activity",
  "تخصص النشاط": "Activity Specialty",
  "حالة العقد والارتباط": "Contract Status",
  "الحالة": "Status",
  "آخر تواصل": "Last Contact",
  "تاريخ البداية": "Start Date",
  "تاريخ النهاية": "End Date",
  "تاريخ البداية / التثبيت": "Start / Installation Date",
  "تاريخ الانتهاء": "Expiration Date",
  "اتركه فارغاً إذا كان مدى الحياة": "Leave empty for lifetime license",
  "عدد الأجهزة": "Device Count",
  "عدد الأجهزة المرخصة": "Licensed Devices",
  "البرنامج / المنتج *": "Software / Product *",
  "المنصة": "Platform",
  "نوع البرنامج": "Software Type",
  "النوع": "Type",
  "📦 تسجيل أول برنامج ترخيص (اختياري للعميل النشط)": "📦 Register First Software License (Optional)",
  "اسم البرنامج المرخص": "Licensed Software Name",
  "تعديل البرنامج": "Edit Software",
  "إضافة برنامج جديد": "Add New Software",
  "إضافة البرنامج": "Add Software",

  // Issues & Tickets
  "المشاكل والتذاكر": "Issues & Support Tickets",
  "+ مشكلة جديدة": "+ New Ticket",
  "تعديل المشكلة": "Edit Ticket",
  "تسجيل مشكلة جديدة": "Log New Issue",
  "عنوان المشكلة باختصار *": "Issue Title *",
  "نوع المشكلة": "Issue Type",
  "المصدر": "Source",
  "أولوية المشكلة": "Ticket Priority",
  "حالة المشكلة": "Ticket Status",
  "نسبة الثقة التقريبية (%)": "Confidence Level (%)",
  "ملاحظات تقنية / تشخيص": "Technical Notes / Diagnosis",
  "الحل المقترح أو المنفذ": "Proposed or Applied Solution",
  "فرصة ميزة جديدة في المنظومة": "New System Feature Opportunity",
  "مشاكل مفتوحة": "Open Tickets",
  "فرص ميزات": "Opportunities",
  "لا توجد مشاكل مسجلة لهذا العميل": "No issues recorded for this client",
  "تسجيل أول مشكلة": "Log First Issue",
  "✓ تم الحل": "✓ Resolved",
  "ثقة": "confidence",
  "فرصة ميزة": "Feature Opportunity",
  "الحل:": "Solution:",

  // Requirements
  "المتطلبات والاقتراحات": "Requirements & Feedback",
  "+ طلب جديد": "+ New Request",
  "تعديل الطلب": "Edit Request",
  "تسجيل طلب أو ميزة جديدة": "Record Requirement or Feature",
  "عنوان الطلب *": "Request Title *",
  "نوع الطلب": "Request Type",
  "الأثر المتوقع": "Expected Impact",
  "أولوية التنفيذ": "Implementation Priority",
  "حالة الطلب": "Request Status",
  "تفاصيل الطلب ومبرراته": "Details and Justifications",
  "لا توجد متطلبات مسجلة": "No requirements recorded",
  "تسجيل أول طلب": "Record First Request",
  "تأثير": "Impact",

  // Contacts
  "سجل الاتصال": "Contact History",
  "📞 التواصل": "📞 Contacts",
  "سجلات تواصل": "Contact Logs",
  "تواصل مسجل": "recorded contacts",
  "+ تسجيل تواصل": "+ Log Contact",
  "تسجيل تواصل مع العميل": "Log Client Communication",
  "طريقة التواصل": "Contact Method",
  "ملاحظات التواصل": "Interaction Notes",
  "لا توجد سجلات تواصل بعد": "No contact logs yet",
  "سجّل أول تواصل مع هذا العميل": "Record the first contact with this client",

  // Programs Tab & Badges
  "إجمالي البرامج": "Total Programs",
  "إجمالي الأجهزة": "Total Devices",
  "نشط /": "Active /",
  "منتهي": "Expired",
  "قائمة البرامج": "Software List",
  "+ برنامج جديد": "+ New Software",
  "لا توجد برامج مرتبطة بهذا العميل": "No software associated with this client",
  "إضافة أول برنامج": "Add First Software",
  "جهاز مُرخَّص": "licensed device(s)",
  "بدون انتهاء": "Lifetime License",
  "لا برامج": "No Software",
  "برامج": "software",
  "جهاز": "device(s)",

  // Timeline
  "الخط الزمني": "Timeline",
  "⏱️ الخط الزمني": "⏱️ Timeline",
  "الخط الزمني للنشاط": "Activity Timeline",
  "🔄 تحديث": "🔄 Refresh",
  "لا توجد أحداث مسجلة للعميل حتى الآن. سيتم تسجيل التفاعلات تلقائياً هنا.": "No activity recorded yet for this client. Events will appear here automatically.",
  "المنفذ:": "Actor:",

  // Report
  "التقرير": "Report",
  "📊 التقرير": "📊 Report",
  "مستوى الخطر": "Risk Level",
  "مستوى الفرصة": "Opportunity Level",
  "متطلبات": "Requirements",
  "🏢 الملف التجاري": "🏢 Business Profile",
  "📦 البرامج والتراخيص": "📦 Software & Licenses",
  "الفترة:": "Period:",
  "تاريخ التقرير:": "Report Date:",
  "خطر عالٍ": "High Risk",
  "تحت المراقبة": "Under Watch",
  "وضع مستقر": "Stable Status",
  "عالية": "High",
  "متوسطة": "Medium",
  "منخفضة": "Low",

  // Intelligence & Advisor
  "الذكاء": "Intelligence",
  "🧠 الذكاء": "🧠 Intelligence",
  "الذكاء الاصطناعي العالمي": "Global Intelligence",
  "تحليل ذكي تلقائي": "Automated Smart Analysis",
  "مرصاد PROGILIC الذكي": "PROGILIC Smart Sentinel",
  "تنبيهات استباقية وتوصيات وقائية مبنية على تحليل المخاطر": "Proactive alerts and preventive recommendations based on risk analysis",
  "مؤشر السلامة العامة": "Overall Health Index",
  "مؤشر السلامة العام": "Overall Health Index",
  "نقاط الصحة والتشغيل": "Health & Operations",
  "نقاط العميل": "Client Score",
  "عميل متميز": "Top Tier Client",
  "عميل جيد": "Good Client",
  "يحتاج متابعة": "Needs Follow-up",
  "خطر عالي": "Critical Risk",
  "ممتاز": "Excellent",
  "مستقر": "Stable",
  "متابعة": "Attention",
  "خطر": "Critical",

  // Dashboard & Metrics
  "أهلاً بك في منصة إدارة العملاء": "Welcome to the CRM Platform",
  "تبدو لوحة التحكم فارغة حالياً. ابدأ بإضافة أول عميل لك لتتمكن من تتبع البرامج، التراخيص، وإدارة تذاكر الدعم الفني بكل سهولة.": "The dashboard is currently empty. Start by adding your first client to easily track software licenses, programs, and support tickets.",
  "المشاكل المفتوحة": "Open Tickets",
  "تراخيص فعالة": "Active Licenses",
  "تنبيهات النظام": "System Alerts",
  "إجمالي العملاء": "Total Clients",
  "الأجهزة المرخصة": "Licensed Devices",
  "الطلبات المعلقة": "Pending Tickets",
  "البرامج المرخصة": "Licensed Software",
  "الطلبات الفنية المعلقة": "Pending Support Requests",
  "الولاية الجغرافية": "Geographic Region",
  "آخر نشاط": "Last Activity",
  "الملف": "Profile",
  "استعراض": "View",
  "اسم الشريك والشركة": "Partner & Company Name",
  "لوحة القيادة والمؤشرات الاستراتيجية": "Strategic Dashboard & KPIs",
  "نظام المراقبة الاستباقية والتحليلات المتطورة للمنظومة": "Proactive Monitoring & Advanced CRM Analytics",
  "التوزيع الجغرافي للعملاء": "Geographic Distribution of Clients",
  "توزيع البرامج والتراخيص": "Software & License Distribution",
  "تحليل مؤشر الصحة التشغيلية": "Operational Health Index Analysis",
  "قائمة المتابعة الاستباقية للعملاء": "Proactive Client Watchlist",
  "العميل والمؤسسة": "Client & Company",
  "البرامج والتراخيص": "Programs & Licenses",
  "الطلبات": "Tickets",
  "الصحة": "Health",
  "الإجراء": "Action",
  "جميع الولايات": "All Provinces",
  "جميع البرامج": "All Software",
  "جميع الفئات": "All Tiers",

  // Business Activities & Specialties
  "تجارة جملة": "Wholesale Trade",
  "تجارة تجزئة": "Retail Trade",
  "مواد التغليف والتعليب والحلويات بالجملة": "Packaging, packing materials & confectionery (wholesale)",
  "مواد التغليف والتعليب والحلويات بالتجزئة": "Packaging, packing materials & confectionery (retail)",
  "مواد غذائية بالجملة": "Food products (wholesale)",
  "إلكترونيات بالجملة": "Electronics (wholesale)",
  "ملابس وأقمشة بالجملة": "Clothing and fabrics (wholesale)",
  "مواد بناء بالجملة": "Building materials (wholesale)",
  "أدوية وشبه صيدلاني بالجملة": "Medicines and parapharmaceuticals (wholesale)",
  "أخرى (جملة)": "Other (wholesale)",
  "سوبرماركت / بقالة": "Supermarket / Grocery store",
  "محل ملابس وأزياء": "Clothing and fashion store",
  "عطور وتجميل": "Perfumes and beauty products",
  "خردوات ومواد بناء": "Hardware and building materials",
  "أثاث ومفروشات": "Furniture and furnishings",
  "قطع غيار سيارات": "Automotive parts",
  "إلكترونيات وكهرومنزلية": "Electronics and home appliances",
  "أخرى (تجزئة)": "Other (retail)",
  "وكالة سياحة وأسفار": "Tourism and travel agency",
  "وكالة إعلانات واتصال": "Advertising and communications agency",
  "خدمات تنظيف وصيانة": "Cleaning and maintenance services",
  "خدمات استشارية": "Consulting services",
  "كراء السيارات": "Car rental",
  "أخرى (خدمات)": "Other (services)",
  "صناعة غذائية": "Food manufacturing",
  "صناعة بلاستيك": "Plastics manufacturing",
  "صناعة نسيج": "Textile manufacturing",
  "صناعة معدنية": "Metal manufacturing",
  "أخرى (صناعة)": "Other (manufacturing)",
  "مطعم تقليدي": "Traditional restaurant",
  "وجبات سريعة": "Fast food",
  "مقهى / قاعة شاي": "Cafe / Tea room",
  "فندق / نزل": "Hotel / Inn",
  "قاعة حفلات": "Event venue",
  "أخرى (إطعام)": "Other (food service)",
  "صيدلية / شبه صيدلي": "Pharmacy / Parapharmacy",
  "عيادة طبية": "Medical clinic",
  "مخبر تحاليل": "Medical testing laboratory",
  "عيادة أسنان": "Dental clinic",
  "أخرى (صحة)": "Other (healthcare)",
  "مدرسة خاصة": "Private school",
  "معهد تكوين": "Training institute",
  "مدرسة لغات": "Language school",
  "أخرى (تعليم)": "Other (education)",
  "ترقية عقارية": "Real estate development",
  "مقاولات بناء": "Construction contractor",
  "مكتب دراسات": "Engineering and consulting office",
  "أخرى (بناء)": "Other (construction)",
  "نقل بضائع": "Freight transport",
  "نقل مسافرين": "Passenger transport",
  "خدمات توصيل": "Delivery services",
  "أخرى (نقل)": "Other (transport)",
  "إنتاج زراعي": "Agricultural production",
  "تربية مواشي ودواجن": "Livestock and poultry farming",
  "أخرى (زراعة)": "Other (agriculture)",
  "برمجيات وتطوير": "Software and development",
  "بيع وصيانة حواسيب": "Computer sales and maintenance",
  "أخرى (تقنية)": "Other (technology)",
  "وكالة تأمين": "Insurance agency",
  "مكتب محاسبة": "Accounting firm",
  "أخرى (مالية)": "Other (finance)",
  "نشاط غير مصنف": "Unclassified activity",
  "شركة خدمات": "Services Company",
  "صناعة / تصنيع": "Industry / Manufacturing",
  "مطاعم وفنادق": "Hospitality & Dining",
  "صحة وصيدلة": "Healthcare & Pharma",
  "تعليم وتكوين": "Education & Training",
  "بناء وعقارات": "Construction & Real Estate",
  "نقل ولوجستيك": "Transport & Logistics",
  "زراعة وأغذية": "Agriculture & Food",
  "تقنية ومعلوماتية": "Tech & IT Solutions",
  "مالية وتأمين": "Finance & Insurance",
  "أخرى": "Others",

  // Program Types & Platforms
  "تجاري": "Commercial",
  "إنتاجي": "Production",
  "لوحة تحكم": "Dashboard",
  "خدمي": "Services",

  // Priorities & Issue Statuses
  "أولوية": "Priority",
  "عاجل": "Urgent",
  "عالية": "High",
  "عالي": "High",
  "متوسطة": "Medium",
  "متوسط": "Medium",
  "منخفضة": "Low",
  "منخفض": "Low",
  "مفتوح": "Open",
  "قيد المعالجة": "In Progress",
  "محلول": "Resolved",
  "مقترح": "Proposed",
  "قيد الدراسة": "Under Review",
  "مخطط": "Planned",
  "منفذ": "Completed",
  "مرفوض": "Rejected",
  "خطأ تقني": "Bug / Issue",
  "أداء": "Performance",
  "استفسار": "Support / Inquiry",
  "طلب ميزة": "Feature Request",
  "خطأ مستخدم": "User Mistake",
  "نظام": "System",
  "عميل": "Client",
  "سوء استخدام": "Misuse",
  "شبكة": "Network",
  "غير محدد": "Unspecified",
  "ميزة جديدة": "New Feature",
  "تحسين": "Enhancement",

  // Sync & Storage Bar
  "وضع الأوفلاين": "Offline Mode",
  "عمليات محلياً": "operations saved locally",
  "جاري رفع المزامنة": "Syncing changes",
  "عمليات معلقة": "pending operations",
  "خطأ في المزامنة، سيتم إعادة المحاولة...": "Sync error, retrying automatically...",
  "تم المزامنة تلقائياً": "Synced with Cloud",
  "متصل بالسحابة": "Connected to Cloud",
  "النسخ الاحتياطية المؤرشفة": "Archived Backups",
  "إدارة النسخ الاحتياطية": "Backup Manager",
  "إنشاء نسخة الآن": "Create Backup Now",

  // Danger Zone
  "منطقة الخطر": "Danger Zone",
  "حذف هذا العميل يحذف جميع مشاكله ومتطلباته نهائياً ولا يمكن التراجع": "Deleting this client will permanently erase all associated data (irreversible).",
  "حذف العميل نهائياً": "Permanently Delete Client",

  // AI Assistant Widget
  "المساعد الذكي": "Smart Assistant",
  "مساعد CRM الذكي": "Smart CRM Assistant",
  "أمر صوتي أو نصي لتشغيل المنظومة": "Voice or text command to operate the CRM",
  "اكتب أمراً أو استفساراً...": "Type a command or query...",
  "تحدث الآن...": "Speak now...",
  "تنفيذ الإجراء": "Execute Action",
  "استمع": "Listen",
  "الذكاء الاصطناعي": "Artificial Intelligence",

  // Auth Screen
  "تسجيل الدخول": "Sign In",
  "إنشاء حساب جديد": "Create Account",
  "أهلاً بك مجدداً! يرجى إدخال بياناتك للوصول إلى لوحة التحكم.": "Welcome back! Please enter your credentials to access the CRM.",
  "سجل بياناتك للانضمام إلى منصة PROGILIC CRM.": "Register your details to join the PROGILIC CRM platform.",
  "البريد الإلكتروني للشركة": "Work email address",
  "البريد الإلكتروني": "Email address",
  "الاسم الكامل": "Full name",
  "كلمة المرور": "Password",
  "كلمة المرور الجديدة": "New password",
  "تأكيد كلمة المرور الجديدة": "Confirm new password",
  "تذكرني": "Remember me",
  "نسيت كلمة المرور؟": "Forgot password?",
  "أو الدخول بواسطة": "Or sign in with",
  "أو التسجيل بواسطة": "Or register with",
  "قوة كلمة المرور:": "Password Strength:",
  "قصيرة جداً": "Too short",
  "ضعيفة": "Weak",
  "متوسطة": "Medium",
  "قوية": "Strong",
  "قوية جداً": "Very strong",
  "إنشاء الحساب وتفعيل البريد": "Create Account & Send Verification",
  "استعادة كلمة المرور": "Password Reset",
  "إعادة تعيين كلمة المرور": "Reset Password",
  "أدخل بريدك الإلكتروني المسجل وسنقوم بإرسال رابط فوري لإعادة تعيين كلمة المرور الخاصة بك.": "Enter your registered email and we will send an instant link to reset your password.",
  "إرسال رابط إعادة التعيين": "Send Reset Link",
  "العودة لصفحة تسجيل الدخول": "Back to Login",
  "تعيين كلمة المرور الجديدة": "Set New Password",
  "يرجى تعيين كلمة مرور قوية وجديدة لحسابك المسجل:": "Please set a strong new password for your registered account:",
  "حفظ كلمة المرور الجديدة": "Save New Password",
  "إلغاء والعودة للدخول": "Cancel & Return to Login",
  "تفعيل الحساب مطلوب": "Account Verification Required",
  "لقد أرسلنا رابط تفعيل إلى البريد الإلكتروني:": "We have sent a verification link to the email address:",
  "التعليمات:": "Instructions:",
  "1. افتح علبة الوارد لبريدك الإلكتروني واضغط على الرابط المرسل لتفعيل حسابك.": "1. Open your inbox and click the verification link sent to activate your account.",
  "2. إذا تم التفعيل بنجاح، انقر على زر \"التحقق من حالة التفعيل\" بالأسفل.": "2. Once activated, click \"Check Verification Status & Enter\" below.",
  "3. إذا لم تصلك الرسالة بعد بضع دقائق، تفقّد مجلد \"الرسائل غير المرغوب فيها (Spam)\" أو اضغط على \"إعادة إرسال رابط التفعيل\".": "3. If not received within a few minutes, check your Spam folder or click \"Resend Link\".",
  "⚡ التحقق من حالة التفعيل والدخول": "⚡ Check Verification Status & Enter",
  "✉️ إعادة إرسال الرابط": "✉️ Resend Link",
  "🚪 تسجيل الخروج": "🚪 Log Out",
  "التحقق من حالة التفعيل والدخول": "Verify Status & Enter",
  "إعادة إرسال الرابط": "Resend Link",
  "لوحة التحكم والمتابعة الذكية وإدارة علاقات العملاء في بيئة سحابية فائقة الأداء وعالية الأمان.": "Intelligent dashboard and enterprise CRM in a high-performance, ultra-secure cloud environment.",
  "جاري تسجيل الدخول...": "Signing in...",
  "جاري إنشاء الحساب...": "Creating account...",
  "يرجى إدخال البريد الإلكتروني وكلمة المرور.": "Please enter your email and password.",
  "يرجى استخدام كلمة مرور أقوى (متوسطة على الأقل).": "Please use a stronger password (at least medium).",
  "تم إنشاء الحساب بنجاح وإرسال بريد تفعيل الحساب!": "Account created successfully and verification email sent!",
  "تم إنشاء الحساب ولكن فشل إرسال بريد التفعيل: ": "Account created but failed to send verification email: ",
  "حدث خطأ أثناء إنشاء حسابك.": "An error occurred while creating your account.",
  "البريد الإلكتروني مستخدم بالفعل. يرجى تسجيل الدخول.": "Email is already in use. Please sign in.",
  "البريد الإلكتروني غير صحيح.": "Invalid email address.",
  "صيغة البريد الإلكتروني غير صحيحة.": "Invalid email format.",
  "كلمة المرور ضعيفة للغاية.": "Password is too weak.",
  "يرجى تفعيل بريدك الإلكتروني أولاً للوصول إلى النظام.": "Please verify your email first to access the system.",
  "تم تسجيل الدخول بنجاح!": "Signed in successfully!",
  "البريد الإلكتروني أو كلمة المرور غير صحيحة.": "Incorrect email or password.",
  "جاري إرسال رابط إعادة التعيين...": "Sending reset link...",
  "تم إرسال بريد إعادة تعيين كلمة المرور بنجاح. يرجى مراجعة بريدك الوارد.": "Password reset email sent successfully. Please check your inbox.",
  "فشل إرسال بريد إعادة التعيين.": "Failed to send reset email.",
  "لا يوجد حساب مسجل بهذا البريد الإلكتروني.": "No account registered with this email.",
  "جاري الإرسال...": "Sending...",
  "تم إعادة إرسال رابط التفعيل بنجاح. يرجى تفقّد بريدك الإلكتروني.": "Verification link resent successfully. Please check your email.",
  "لم نتمكن من العثور على حسابك الحالي.": "Unable to find your current account.",
  "تم إرسال عدد كبير من طلبات التفعيل مؤخراً. يرجى الانتظار دقيقة قبل المحاولة مرة أخرى.": "Too many requests recently. Please wait a minute before trying again.",
  "جاري التحقق...": "Verifying...",
  "تم تفعيل حسابك بنجاح! جاري تحميل البيانات...": "Account verified successfully! Loading data...",
  "لم يتم تفعيل البريد الإلكتروني بعد. يرجى فتح الرسالة المرسلة وتأكيد حسابك.": "Email not verified yet. Please open the email sent to confirm your account.",
  "تم إلغاء عملية الدخول بواسطة المستخدم.": "Sign in cancelled by user.",
  "فشل تسجيل الدخول باستخدام Google: ": "Failed to sign in with Google: ",
  "فشل تسجيل الدخول باستخدام Facebook: ": "Failed to sign in with Facebook: ",
  "كلمتا المرور غير متطابقتين.": "Passwords do not match.",
  "اللغة": "Language",
  "العربية": "Arabic",
  "الفرنسية": "French",
  "الإنجليزية": "English"
};

const extraTranslations = {
  "👑 لوحة تحكم المسؤول العام (الرئيس)": ["👑 Tableau de bord du gérant", "👑 Administrator dashboard"],
  "إدارة المستخدمين والصلاحيات الـ 68": ["Gestion des utilisateurs et des 68 autorisations", "User and all 68 permissions management"],
  "＋ إضافة مستخدم جديد": ["＋ Ajouter un nouvel utilisateur", "＋ Add new user"],
  "المعرف": ["Identifiant", "ID"],
  "التاريخ والوقت": ["Date et heure", "Date and time"],
  "اسم المستخدم": ["Nom d'utilisateur", "Username"],
  "القسم / المنصب": ["Département / poste", "Department / position"],
  "نوع العملية": ["Type d'opération", "Activity type"],
  "القسم": ["Département", "Department"],
  "العميل": ["Client", "Client"],
  "عنوان الإجراء": ["Titre de l'action", "Action title"],
  "تفاصيل العملية": ["Détails de l'opération", "Activity details"],
  "تم إلغاء عملية تسجيل الدخول.": ["Connexion annulée.", "Sign-in was cancelled."],
  "تعذر الاتصال بخوادم المصادقة. يرجى التحقق من اتصال الإنترنت.": ["Impossible de joindre les serveurs d'authentification. Vérifiez votre connexion Internet.", "Could not reach authentication servers. Check your internet connection."],
  "تم حظر النافذة المنبثقة. يرجى السماح بالنوافذ المنبثقة في المتصفح.": ["La fenêtre contextuelle a été bloquée. Autorisez les fenêtres contextuelles dans votre navigateur.", "The pop-up was blocked. Allow pop-ups in your browser."],
  "فشل تسجيل الدخول بـ Google: ": ["Échec de la connexion avec Google : ", "Google sign-in failed: "],
  "إنشاء نسخة احتياطية": ["Créer une sauvegarde", "Create Backup"],
  "تم إنشاء النسخة الاحتياطية بنجاح!": ["Sauvegarde créée avec succès !", "Backup created successfully!"],
  "فشل إنشاء النسخة الاحتياطية.": ["Échec de la création de la sauvegarde.", "Failed to create backup."],
  "تأكيد الاسترجاع": ["Confirmer la restauration", "Confirm Restore"],
  "حذف نسخة احتياطية": ["Supprimer la sauvegarde", "Delete Backup"],
  "تم حذف النسخة الاحتياطية بنجاح.": ["Sauvegarde supprimée avec succès.", "Backup deleted successfully."],
  "تأكيد الحذف": ["Confirmer la suppression", "Confirm Deletion"],
  "الرجاء اختيار اسم البرنامج": ["Veuillez sélectionner un nom de logiciel.", "Please select a software name."],
  "الرجاء إدخال اسم العميل": ["Veuillez saisir le nom du client.", "Please enter the client name."],
  "تم تحديث بيانات العميل": ["Les données du client ont été mises à jour.", "Client information updated."],
  "تم إضافة العميل بنجاح": ["Client ajouté avec succès.", "Client added successfully."],
  "حذف العميل": ["Supprimer le client", "Delete Client"],
  "المتصفح لا يدعم تحديد الموقع الجغرافي": ["La géolocalisation n'est pas prise en charge par ce navigateur.", "Geolocation is not supported by this browser."],
  "تعذر تحديد الموقع: ": ["Impossible de déterminer la position : ", "Could not determine location: "],
  "تأكد من منح الإذن للمتصفح": ["Vérifiez que l'autorisation a été accordée au navigateur.", "Make sure the browser has permission."],
  "فشلت عملية المحو: ": ["Échec de l'effacement : ", "Clear operation failed: "],
  "يرجى إدخال كلمة المرور للمتابعة.": ["Veuillez saisir le mot de passe pour continuer.", "Please enter your password to continue."],
  "الموظف غير موجود في هذا الحساب.": ["Cet employé n'existe pas dans ce compte.", "Employee not found in this account."],
  "كلمة المرور غير صحيحة. يرجى إدخال كلمة المرور الصحيحة.": ["Mot de passe incorrect. Veuillez saisir le bon mot de passe.", "Incorrect password. Please enter the correct password."],
  "مرحباً بك، ": ["Bienvenue, ", "Welcome, "],
  "تم التبديل وتجربة حساب: ": ["Le compte a été changé et testé : ", "Switched to and tested account: "],
  "تم تسجيل خروج الموظف وفتح بوابة تبديل المستخدمين.": ["L'employé a été déconnecté et le portail de changement d'utilisateur est ouvert.", "Employee signed out and the user-switching portal opened."],
  "عذراً، فقط المسؤول العام (GERANT) يمكنه الوصول إلى لوحة إدارة الصلاحيات والبيانات.": ["Désolé, seul le gérant peut accéder au panneau de gestion des autorisations et des données.", "Sorry, only the administrator can access permission and data management."],
  "عذراً، فقط المسؤول العام (GERANT) يمكنه تعديل أو إضافة بيانات الموظفين والأقسام.": ["Désolé, seul le gérant peut modifier ou ajouter des employés et des départements.", "Sorry, only the administrator can edit or add employee and department data."],
  "تم حفظ بيانات الموظف بنجاح في قاعدة البيانات!": ["Les données de l'employé ont été enregistrées avec succès.", "Employee data saved successfully."],
  "عذراً، فقط المسؤول العام (GERANT) يمكنه حذف الموظفين.": ["Désolé, seul le gérant peut supprimer des employés.", "Sorry, only the administrator can delete employees."],
  "لا يمكن حذف حساب المسؤول العام (Gérant).": ["Le compte du gérant ne peut pas être supprimé.", "The administrator account cannot be deleted."],
  "عذراً، فقط المسؤول العام (GERANT) يمكنه تعديل الصلاحيات.": ["Désolé, seul le gérant peut modifier les autorisations.", "Sorry, only the administrator can change permissions."],
  "تم تحديث الصلاحية بنجاح": ["Autorisation mise à jour avec succès.", "Permission updated successfully."],
  "تم منح جميع الصلاحيات بنجاح": ["Toutes les autorisations ont été accordées.", "All permissions granted successfully."],
  "تم إلغاء جميع الصلاحيات": ["Toutes les autorisations ont été révoquées.", "All permissions revoked."],
  "تم منح صلاحيات المجموعة بنجاح": ["Les autorisations du groupe ont été accordées.", "Group permissions granted successfully."],
  "تم إلغاء صلاحيات المجموعة": ["Les autorisations du groupe ont été révoquées.", "Group permissions revoked."],
  "⚠️ لا تملك صلاحية إنشاء نسخ احتياطية.": ["⚠️ Vous n'êtes pas autorisé à créer des sauvegardes.", "⚠️ You do not have permission to create backups."],
  "⚠️ لا تملك صلاحية استرجاع واستيراد البيانات.": ["⚠️ Vous n'êtes pas autorisé à restaurer ou importer des données.", "⚠️ You do not have permission to restore or import data."],
  "⚠️ لا تملك صلاحية تحميل ملفات النسخ الاحتياطي.": ["⚠️ Vous n'êtes pas autorisé à télécharger les sauvegardes.", "⚠️ You do not have permission to download backups."],
  "⚠️ لا تملك صلاحية حذف النسخ الاحتياطية.": ["⚠️ Vous n'êtes pas autorisé à supprimer les sauvegardes.", "⚠️ You do not have permission to delete backups."],
  "⚠️ لا تملك صلاحية حذف البرامج والتراخيص.": ["⚠️ Vous n'êtes pas autorisé à supprimer des logiciels et licences.", "⚠️ You do not have permission to delete software and licenses."],
  "⚠️ لا تملك صلاحية إضافة برامج وتراخيص جديدة.": ["⚠️ Vous n'êtes pas autorisé à ajouter des logiciels et licences.", "⚠️ You do not have permission to add software and licenses."],
  "⚠️ لا تملك صلاحية تعديل بيانات البرامج والتراخيص.": ["⚠️ Vous n'êtes pas autorisé à modifier les logiciels et licences.", "⚠️ You do not have permission to edit software and licenses."],
  "⚠️ لا تملك صلاحية تسجيل تواصل جديد.": ["⚠️ Vous n'êtes pas autorisé à enregistrer un nouveau contact.", "⚠️ You do not have permission to record a new contact."],
  "⚠️ لا تملك صلاحية حذف سجلات التواصل.": ["⚠️ Vous n'êtes pas autorisé à supprimer l'historique des contacts.", "⚠️ You do not have permission to delete contact history."],
  "⚠️ لا تملك صلاحية تسجيل مشاكل جديدة.": ["⚠️ Vous n'êtes pas autorisé à enregistrer de nouveaux problèmes.", "⚠️ You do not have permission to create new issues."],
  "⚠️ لا تملك صلاحية تعديل المشاكل والتذاكر.": ["⚠️ Vous n'êtes pas autorisé à modifier les problèmes et tickets.", "⚠️ You do not have permission to edit issues and tickets."],
  "⚠️ لا تملك صلاحية حل وإغلاق تذاكر المشاكل.": ["⚠️ Vous n'êtes pas autorisé à résoudre et clôturer des tickets.", "⚠️ You do not have permission to resolve and close issue tickets."],
  "⚠️ لا تملك صلاحية حذف تذاكر المشاكل.": ["⚠️ Vous n'êtes pas autorisé à supprimer des tickets.", "⚠️ You do not have permission to delete issue tickets."],
  "⚠️ لا تملك صلاحية تسجيل طلبات أو متطلبات جديدة.": ["⚠️ Vous n'êtes pas autorisé à enregistrer de nouvelles demandes.", "⚠️ You do not have permission to create new requests."],
  "⚠️ لا تملك صلاحية تعديل المتطلبات والطلبات.": ["⚠️ Vous n'êtes pas autorisé à modifier les demandes et exigences.", "⚠️ You do not have permission to edit requests and requirements."],
  "⚠️ لا تملك صلاحية حذف المتطلبات والطلبات.": ["⚠️ Vous n'êtes pas autorisé à supprimer les demandes et exigences.", "⚠️ You do not have permission to delete requests and requirements."],
  "⚠️ لا تملك صلاحية إضافة عميل جديد. الصلاحية مقتصرة ومحددة من طرف الرئيس (Gérant).": ["⚠️ Vous n'êtes pas autorisé à ajouter un client. Cette permission est réservée au gérant.", "⚠️ You cannot add a client. This permission is restricted to the administrator."],
  "⚠️ لا تملك صلاحية تعديل بيانات العملاء.": ["⚠️ Vous n'êtes pas autorisé à modifier les données clients.", "⚠️ You do not have permission to edit client data."],
  "⚠️ لا تملك صلاحية تعديل البرامج والتراخيص.": ["⚠️ Vous n'êtes pas autorisé à modifier les logiciels et licences.", "⚠️ You do not have permission to edit software and licenses."],
  "⚠️ لا تملك صلاحية تسجيل مشاكل أو تذاكر جديدة.": ["⚠️ Vous n'êtes pas autorisé à enregistrer de nouveaux problèmes ou tickets.", "⚠️ You do not have permission to create new issues or tickets."],
  "⚠️ لا تملك صلاحية تعديل بيانات التذاكر.": ["⚠️ Vous n'êtes pas autorisé à modifier les tickets.", "⚠️ You do not have permission to edit tickets."],
  "⚠️ لا تملك صلاحية تسجيل متطلبات أو ميزات جديدة.": ["⚠️ Vous n'êtes pas autorisé à enregistrer de nouvelles exigences ou fonctionnalités.", "⚠️ You do not have permission to create requirements or feature requests."],
  "⚠️ لا تملك صلاحية تعديل متطلبات التطوير.": ["⚠️ Vous n'êtes pas autorisé à modifier les exigences de développement.", "⚠️ You do not have permission to edit development requirements."],
  "⚠️ لا تملك صلاحية تسجيل تواصل أو مكالمة جديدة.": ["⚠️ Vous n'êtes pas autorisé à enregistrer un contact ou appel.", "⚠️ You do not have permission to record a contact or call."],
  "⚠️ لا تملك صلاحية استعراض النسخ الاحتياطية.": ["⚠️ Vous n'êtes pas autorisé à consulter les sauvegardes.", "⚠️ You do not have permission to view backups."],
  "⚠️ تعديل وإضافة المستخدمين محجوز حصرياً للرئيس (Gérant).": ["⚠️ Seul le gérant peut modifier et ajouter des utilisateurs.", "⚠️ Only the administrator can edit and add users."],
  "⚠️ لا تملك صلاحية تصدير البيانات. يتم ضبط الصلاحيات من طرف الرئيس (Gérant).": ["⚠️ Vous n'êtes pas autorisé à exporter les données. Les autorisations sont gérées par le gérant.", "⚠️ You do not have permission to export data. Permissions are managed by the administrator."],
  "الرجاء اختيار تاريخ التواصل": ["Veuillez sélectionner la date du contact.", "Please select the contact date."],
  "الرجاء إدخال ملاحظة التواصل": ["Veuillez saisir une note de contact.", "Please enter a contact note."],
  "الرجاء إدخال عنوان المشكلة": ["Veuillez saisir le titre du problème.", "Please enter an issue title."],
  "حل التذكرة": ["Résoudre le ticket", "Resolve Ticket"],
  "تم الحل": ["Résolu", "Resolved"],
  "الرجاء إدخال عنوان الطلب": ["Veuillez saisir le titre de la demande.", "Please enter a request title."],
  "ليس لديك صلاحية عرض الخط الزمني للعميل": ["Vous n'êtes pas autorisé à consulter la chronologie du client.", "You do not have permission to view the client timeline."],
  "تم تحديث المخطط الزمني وسجل العمليات بنجاح": ["La chronologie et le journal des opérations ont été mis à jour.", "Timeline and activity log updated successfully."],
  "لا توجد عمليات لتصديرها وفق الفلاتر الحالية": ["Aucune opération à exporter avec les filtres actuels.", "No activities match the current filters for export."],
  "تم تصدير تقرير المخطط الزمني بنجاح!": ["Rapport chronologique exporté avec succès !", "Timeline report exported successfully!"],
  "ليس لديك صلاحية عرض المخطط الزمني": ["Vous n'êtes pas autorisé à consulter la chronologie.", "You do not have permission to view the timeline."],
  "فشل التصدير: ": ["Échec de l'exportation : ", "Export failed: "],
  "فشل تصدير CSV: ": ["Échec de l'exportation CSV : ", "CSV export failed: "],
  "الملف فارغ أو غير صالح": ["Le fichier est vide ou invalide.", "The file is empty or invalid."],
  "تعذر قراءة بيانات العملاء من ملف الـ DUM / JSON. تأكد من صحة تنسيق الملف.": ["Impossible de lire les données clients du fichier DUM / JSON. Vérifiez son format.", "Could not read client data from the DUM / JSON file. Check the file format."],
  "الملف لا يحتوي على بيانات عملاء صالحة": ["Le fichier ne contient aucune donnée client valide.", "The file contains no valid client data."],
  "استيراد البيانات": ["Importer les données", "Import Data"],
  "خطأ في الاستيراد: ": ["Erreur d'importation : ", "Import error: "],
  "مسح جميع البيانات": ["Effacer toutes les données", "Clear All Data"],
  "تأكيد الحذف النهائي": ["Confirmer la suppression définitive", "Confirm Permanent Deletion"],
  "حدث خطأ أثناء مسح البيانات: ": ["Une erreur est survenue lors de l'effacement des données : ", "An error occurred while clearing data: "],
  "المساعد الصوتي": ["Assistant vocal", "Voice Assistant"],
  "إدارة الصلاحيات (الرئيس)": ["Gestion des autorisations (Gérant)", "Permission Management (Administrator)"],
  "تنبيه نشط": ["Alerte active", "Active Alert"],
  "استيراد ملف JSON أو DUM": ["Importer un fichier JSON ou DUM", "Import JSON or DUM File"],
  "استيراد (.json / .dum)": ["Importer (.json / .dum)", "Import (.json / .dum)"],
  "يرجى إدخال كلمة المرور للمتابعة. لا يمكن الدخول بدون التحقق من كلمة المرور.": ["Veuillez saisir le mot de passe pour continuer. La vérification est obligatoire.", "Enter your password to continue. Password verification is required."],
  "يرجى إدخال كلمة المرور الخاصة بحسابك للمتابعة.": ["Veuillez saisir le mot de passe de votre compte pour continuer.", "Enter your account password to continue."],
  "يرجى تفعيل بريدك الإلكتروني أو إعادة تسجيل الدخول للمتابعة.": ["Veuillez vérifier votre adresse e-mail ou vous reconnecter pour continuer.", "Verify your email or sign in again to continue."],
  "يرجى إدخال كلمة مرور جديدة لحسابك.": ["Veuillez saisir un nouveau mot de passe pour votre compte.", "Please enter a new password for your account."],
  "بيانات الدخول غير صحيحة. إذا كنت قد سجلت مسبقاً بواسطة Google، يرجى الضغط على زر 'متابعة باستخدام Google'.": ["Identifiants incorrects. Si vous vous êtes inscrit avec Google, cliquez sur « Continuer avec Google ».", "Invalid credentials. If you registered with Google, select 'Continue with Google'."],
  "تم تعطيل هذا الحساب من قبل إدارة النظام.": ["Ce compte a été désactivé par l'administration.", "This account has been disabled by system administration."],
  "تم حظر محاولات الدخول مؤقتاً لكثرة المحاولات الخاطئة. يرجى المحاولة لاحقاً.": ["Les tentatives de connexion sont temporairement bloquées après plusieurs échecs. Réessayez plus tard.", "Sign-in attempts are temporarily blocked after too many failures. Try again later."],
  "بوابة تسجيل دخول المستخدمين": ["Portail de connexion des utilisateurs", "User Sign-in Portal"],
  "التركيز على حساب الرئيس لإدخال كلمة المرور": ["Sélectionner le compte du gérant pour saisir le mot de passe", "Select the administrator account to enter its password"],
  "حساب الرئيس (كلمة المرور مطلوبة)": ["Compte du gérant (mot de passe requis)", "Administrator Account (Password Required)"],
  "تسجيل الخروج والعودة لصفحة التسجيل": ["Se déconnecter et retourner à la page de connexion", "Sign out and return to the sign-in page"],
  "الحساب المسجل:": ["Compte connecté :", "Signed-in account:"],
  "اختر حساب المستخدم وأدخل كلمة المرور الصحيحة للمتابعة. يتحكم الرئيس (GERANT) في تحديد وتوزيع الصلاحيات على المستخدمين.": ["Sélectionnez un compte et saisissez son mot de passe. Le gérant définit et attribue les autorisations.", "Select a user account and enter its password. The administrator assigns user permissions."],
  "مستخدم مسجل": ["utilisateur(s) enregistré(s)", "registered user(s)"],
  "تبديل المستخدم": ["Changer d'utilisateur", "Switch User"],
  "لغة الواجهة": ["Langue de l'interface", "Interface language"],
  "اللغة العربية": ["Arabe", "Arabic"],
  "اللغة الفرنسية": ["Français", "French"],
  "اللغة الإنجليزية": ["Anglais", "English"],
  "ابحث باسم العميل أو البريد الإلكتروني": ["Rechercher par nom de client ou e-mail", "Search by client name or email"],
  "لا توجد بيانات لعرضها": ["Aucune donnée à afficher", "No data to display"],
  "جاري التحميل...": ["Chargement...", "Loading..."],
  "إعادة المحاولة": ["Réessayer", "Try Again"],
  "العودة للواجهة الرئيسية": ["Retour à l'accueil", "Return to Home"],
  "إعادة تحميل الصفحة": ["Recharger la page", "Reload Page"],
  "خطأ في معالجة واجهة التطبيق": ["Erreur lors du traitement de l'interface", "Application interface error"],
  "تم تحديث واجهة المستخدم. يمكنك العودة للقائمة الرئيسية أو إعادة المحاولة.": ["L'interface a été mise à jour. Retournez à l'accueil ou réessayez.", "The interface was updated. Return to the main page or try again."],
  "عذراً، ليس لديك صلاحية عرض قائمة العملاء": ["Désolé, vous n'êtes pas autorisé à consulter la liste des clients.", "Sorry, you do not have permission to view the client list."],
  "عذراً، ليس لديك صلاحية عرض لوحة المعلومات الإحصائية": ["Désolé, vous n'êtes pas autorisé à consulter le tableau de bord.", "Sorry, you do not have permission to view the dashboard."],
  "البحث محجوز للمصرح لهم": ["La recherche est réservée aux utilisateurs autorisés.", "Search is restricted to authorized users."],
  "مدى الحياة (Licence à vie)": ["À vie", "Lifetime"],
  "مدى الحياة": ["À vie", "Lifetime"],
  "مشاكل مفتوحة": ["Problèmes ouverts", "Open Issues"],
  "برامج": ["Logiciels", "Software"],
  "سجلات تواصل": ["Historique des contacts", "Contact History"],
  "مستوى الخطر": ["Niveau de risque", "Risk Level"],
  "مستوى الفرصة": ["Niveau d'opportunité", "Opportunity Level"],
  "متطلبات": ["Exigences", "Requirements"],
  "🏢 الملف التجاري": ["🏢 Profil commercial", "🏢 Business Profile"],
  "النشاط:": ["Activité :", "Business:"],
  "الموقع:": ["Emplacement :", "Location:"],
  "الحالة:": ["Statut :", "Status:"],
  "العقد:": ["Contrat :", "Contract:"],
  "ملاحظات:": ["Notes :", "Notes:"],
  "📦 البرامج والتراخيص": ["📦 Logiciels et licences", "📦 Software and Licenses"],
  "لا توجد برامج مرتبطة": ["Aucun logiciel associé", "No linked software"],
  "🐛 تحليل المشاكل": ["🐛 Analyse des problèmes", "🐛 Issue Analysis"],
  "✅ لا توجد مشاكل مسجلة": ["✅ Aucun problème enregistré", "✅ No issues recorded"],
  "مشكلة محلولة": ["Problème résolu", "Resolved Issue"],
  "مشاكل متكررة (repeatCount ≥ 3) — تشير إلى خلل بنيوي": ["Problèmes récurrents (repeatCount ≥ 3) — possible défaut structurel", "Recurring issues (repeatCount ≥ 3) — potential structural defect"],
  "فرصة لتحويل مشكلة إلى ميزة منتج 💡": ["Possibilité de transformer un problème en fonctionnalité 💡", "Opportunity to turn an issue into a product feature 💡"],
  "المشاكل المفتوحة:": ["Problèmes ouverts :", "Open issues:"],
  "📞 تحليل التواصل": ["📞 Analyse des contacts", "📞 Contact Analysis"],
  "إجمالي التواصلات:": ["Total des contacts :", "Total Contacts:"],
  "خلال 30 يوم الأخيرة:": ["Au cours des 30 derniers jours :", "In the last 30 days:"],
  "آخر تواصل:": ["Dernier contact :", "Last Contact:"],
  "آخر ملاحظة:": ["Dernière note :", "Latest Note:"],
  "⭐ تقييم العميل": ["⭐ Évaluation du client", "⭐ Client Rating"],
  "⚠️ ملف المخاطر": ["⚠️ Profil de risque", "⚠️ Risk Profile"],
  "✅ لا توجد مخاطر مكتشفة": ["✅ Aucun risque détecté", "✅ No risks detected"],
  "💡 فرص النمو": ["💡 Opportunités de croissance", "💡 Growth Opportunities"],
  "مستوى الفرصة:": ["Niveau d'opportunité :", "Opportunity Level:"],
  "عميل محتمل — لم يُغلق العقد بعد": ["Client potentiel — contrat non encore conclu", "Potential client — contract not yet closed"],
  "🤖 الملاحظة الذكية التلقائية": ["🤖 Note intelligente automatique", "🤖 Automated Smart Note"],
  "🎯 الإجراءات المقترحة": ["🎯 Actions suggérées", "🎯 Suggested Actions"],
  "🖨️ طباعة / تصدير PDF": ["🖨️ Imprimer / Exporter en PDF", "🖨️ Print / Export PDF"],
  "نتيجة العميل": ["Score du client", "Client Score"],
  "تقييم مبني على 4 محاور: برامج نشطة، تواصل، صحة المشاكل، قيمة المتطلبات": ["Évaluation basée sur 4 axes : logiciels actifs, contacts, état des problèmes et valeur des exigences", "Rating based on 4 factors: active software, contacts, issue health, and requirement value"],
  "ملف المخاطر": ["Profil de risque", "Risk Profile"],
  "تحليل المشاكل": ["Analyse des problèmes", "Issue Analysis"],
  "لا توجد مشاكل مسجلة لهذا العميل": ["Aucun problème enregistré pour ce client", "No issues recorded for this client"],
  "🔁 مشاكل متكررة — تحتاج حلاً جذرياً": ["🔁 Problèmes récurrents — une solution durable est nécessaire", "🔁 Recurring issues — a permanent solution is needed"],
  "💡 فرص تحويلها لميزات جديدة": ["💡 Possibilités de les transformer en nouvelles fonctionnalités", "💡 Opportunities to turn them into new features"],
  "📊 توزيع مصادر المشاكل": ["📊 Répartition des sources de problèmes", "📊 Issue Source Breakdown"],
  "✅ لا توجد مشاكل متكررة — الوضع جيد": ["✅ Aucun problème récurrent — tout va bien", "✅ No recurring issues — looking good"],
  "🔬 تحليل الجذر لكل مشكلة": ["🔬 Analyse des causes profondes", "🔬 Root Cause Analysis"],
  "تنبيهات خاصة بهذا العميل": ["Alertes pour ce client", "Client Alerts"],
  "✅ لا توجد تنبيهات نشطة لهذا العميل": ["✅ Aucune alerte active pour ce client", "✅ No active alerts for this client"],
  "🧠 لوحة الذكاء العالمي": ["🧠 Tableau d'intelligence globale", "🧠 Global Intelligence Dashboard"],
  "فرص ميزات": ["Opportunités de fonctionnalités", "Feature Opportunities"],
  "عملاء في خطر": ["Clients à risque", "At-Risk Clients"],
  "متوسط نقاط العملاء": ["Score moyen des clients", "Average Client Score"],
  "تنبيهات عاجلة": ["Alertes urgentes", "Urgent Alerts"],
  "⚠️ عملاء في وضع خطر": ["⚠️ Clients à risque élevé", "⚠️ At-Risk Clients"],
  "خطر عالي": ["Risque élevé", "High Risk"],
  "🔁 مشاكل متكررة عبر عدة عملاء — مشاكل نظامية": ["🔁 Problèmes récurrents chez plusieurs clients — problèmes systémiques", "🔁 Recurring issues across multiple clients — systemic issues"],
  "💡 فرص ميزات محتملة (من المشاكل)": ["💡 Opportunités de fonctionnalités potentielles (issues)", "💡 Potential Feature Opportunities (from Issues)"],
  "📋 أهم المتطلبات (مرتبة بالتأثير والأولوية)": ["📋 Principales exigences (par impact et priorité)", "📋 Top Requirements (by Impact and Priority)"],
  "عذراً، ليس لديك صلاحية عرض الخط الزمني للعميل": ["Désolé, vous n'êtes pas autorisé à consulter la chronologie du client.", "Sorry, you do not have permission to view the client timeline."],
  "📈 تقرير الإدارة عن الأنشطة": ["📈 Rapport de gestion des activités", "📈 Activity Management Report"],
  "تحليل العمليات الظاهرة وفق الفلاتر الحالية، وليس تقرير طباعة.": ["Analyse des opérations affichées selon les filtres actuels, et non un rapport imprimé.", "Analysis of visible activity using the current filters; this is not a print report."],
  "توزيع العمليات حسب القسم": ["Répartition des opérations par département", "Activities by Department"],
  "لا توجد عمليات ضمن الفلاتر الحالية.": ["Aucune opération ne correspond aux filtres actuels.", "No activities match the current filters."],
  "أكثر المستخدمين نشاطاً": ["Utilisateurs les plus actifs", "Most Active Users"],
  "لا يوجد مستخدمون ضمن النتائج.": ["Aucun utilisateur dans les résultats.", "No users in the results."],
  "حركة العمليات حسب اليوم": ["Activité par jour", "Activity by Day"],
  "لا توجد تواريخ صالحة لعرض الحركة اليومية.": ["Aucune date valide pour afficher l'activité quotidienne.", "No valid dates to display daily activity."],
  "أكثر أنواع الإجراءات تكراراً": ["Types d'actions les plus fréquents", "Most Frequent Action Types"],
  "لا توجد إجراءات ضمن النتائج.": ["Aucune action dans les résultats.", "No actions in the results."],
  "الموظفون والأقسام": ["Employés et départements", "Employees and Departments"],
  "الموظفون والأقسام — PROGILIC": ["Employés et départements — PROGILIC", "Employees and Departments — PROGILIC"],
  "الأقسام الأربعة في PROGILIC": ["Les quatre départements de PROGILIC", "PROGILIC's Four Departments"],
  "انقر على أي قسم لتصفية موظفيه أو مراجعة اختصاصاته": ["Cliquez sur un département pour filtrer ses employés ou consulter ses fonctions.", "Select a department to filter its employees or review its responsibilities."],
  "القسم:": ["Département :", "Department:"],
  "الكل": ["Tous", "All"],
  "نشط": ["Actif", "Active"],
  "معطل": ["Désactivé", "Disabled"],
  "جدول الموظفين والصلاحيات الممنوحة": ["Tableau des employés et des autorisations accordées", "Employee and Granted Permissions Table"],
  "المدير العام يحدد ويعدل الصلاحيات في أي وقت": ["Le gérant peut définir et modifier les autorisations à tout moment.", "The administrator can set and change permissions at any time."],
  "لا يوجد موظفون يطابقون خيارات البحث": ["Aucun employé ne correspond aux critères de recherche.", "No employees match the search criteria."],
  "جرب تغيير كلمات البحث أو إلغاء فلتر الأقسام.": ["Essayez de modifier la recherche ou de supprimer le filtre des départements.", "Try changing the search terms or clearing the department filter."],
  "الموظف وبيانات الدخول": ["Employé et identifiants", "Employee and Sign-in Details"],
  "الصلاحيات (من الـ Gérant)": ["Autorisations (gérant)", "Permissions (Administrator)"],
  "الإجراءات": ["Actions", "Actions"],
  "أنت الآن": ["Vous êtes maintenant", "You are now"],
  "إضافة عملاء": ["Ajouter des clients", "Add Clients"],
  "مشاكل تقنية": ["Problèmes techniques", "Technical Issues"],
  "رخص وبرامج": ["Licences et logiciels", "Licenses and Software"],
  "سياسة الحوكمة والتحكم في الصلاحيات": ["Politique de gouvernance et de gestion des autorisations", "Governance and Permission Control Policy"],
  "RBAC Security v3": ["Sécurité RBAC v3", "RBAC Security v3"],
  "هيكلة الأقسام الأربعة، توزيع المهام والمسؤوليات، وتحديد الصلاحيات الدقيقة لكل موظف تحت إشراف المسؤول العام (Gérant).": ["Structure des quatre départements, répartition des tâches et responsabilités, et gestion précise des autorisations de chaque employé sous la supervision du gérant.", "Structure of the four departments, distribution of tasks and responsibilities, and precise permissions for each employee under the administrator's supervision."],
  "المسؤول العام (Gérant):": ["Administrateur (Gérant) :", "Administrator (Gérant):"],
  "حساب المدير": ["Compte administrateur", "Administrator Account"],
  "المدير العام": ["Administrateur général", "General Administrator"],
  "عودة لحساب المدير": ["Retour au compte administrateur", "Return to Administrator Account"],
  "عرض جميع الأقسام": ["Afficher tous les départements", "Show All Departments"],
  "القسم": ["Département", "Department"],
  "موظف": ["employé", "employee"],
  "موظفين": ["employés", "employees"],
  "المسؤول الافتراضي:": ["Responsable par défaut :", "Default Manager:"],
  "محدد": ["Sélectionné", "Selected"],
  "عرض الموظفين": ["Afficher les employés", "View Employees"],
  "جميع الأقسام": ["Tous les départements", "All Departments"],
  "الحالة:": ["Statut :", "Status:"],
  "إلغاء التصفية": ["Effacer les filtres", "Clear Filters"],
  "المنصب": ["Poste", "Position"],
  "المسؤول المباشر": ["Responsable direct", "Direct Manager"],
  "المهام والمسؤوليات": ["Tâches et responsabilités", "Tasks and Responsibilities"],
  "صلاحية": ["autorisation(s)", "permission(s)"],
  "عرض كامل المهام": ["Voir toutes les tâches", "View All Tasks"],
  "تعديل الصلاحيات الممنوحة": ["Modifier les autorisations accordées", "Edit Granted Permissions"],
  "ضبط": ["Configurer", "Configure"],
  "تجربة واستعراض الواجهة بصلاحيات هذا الموظف": ["Tester et afficher l'interface avec les autorisations de cet employé", "Preview the interface with this employee's permissions"],
  "تجربة": ["Tester", "Preview"],
  "تعديل بيانات الموظف والمنصب": ["Modifier les informations et le poste de l'employé", "Edit Employee Details and Position"],
  "تغيير كلمة المرور": ["Changer le mot de passe", "Change Password"],
  "حذف حساب الموظف": ["Supprimer le compte de l'employé", "Delete Employee Account"],
  "تفاصيل": ["Détails", "Details"],
  "تطبيق مبدأ أقل الصلاحيات المطلوبة (Least Privilege Principle). فقط المسؤول العام (Gérant) يملك صلاحية منح أو سحب الصلاحيات الحساسة كحذف العملاء وتصدير البيانات وإدارة فريق العمل، بينما يركز كل موظف على مهامه وفق قسمه المحدد في PROGILIC.": ["Application du principe du moindre privilège. Seul le gérant peut accorder ou retirer les autorisations sensibles, comme la suppression de clients, l'exportation de données et la gestion de l'équipe ; chaque employé se concentre sur les tâches de son département dans PROGILIC.", "The least-privilege principle applies. Only the administrator (Gérant) can grant or revoke sensitive permissions, such as deleting clients, exporting data, and managing the team; each employee focuses on their assigned PROGILIC department tasks."],
  "مثال: سليم بن علي": ["Exemple : Salim Ben Ali", "Example: Salim Ben Ali"],
  "مثال: salim.benali": ["Exemple : salim.benali", "Example: salim.benali"],
  "مثال: مسؤول عروض وشروحات ما قبل البيع": ["Exemple : Responsable des présentations et démonstrations avant-vente", "Example: Pre-sales demonstrations and presentations manager"],
  "ابحث باسم الموظف، المنصب، اسم المستخدم، أو المسؤول المباشر...": ["Rechercher un employé par nom, poste, nom d'utilisateur ou responsable direct...", "Search by employee name, position, username, or direct manager..."],
  "المدير العام (Gérant)": ["Administrateur (Gérant)", "Administrator (Gérant)"],
  "كلمة المرور (اتركها فارغة للإبقاء على الحالية)": ["Mot de passe (laisser vide pour conserver l'actuel)", "Password (leave blank to keep current)"],
  "كلمة المرور الابتدائية *": ["Mot de passe initial *", "Initial Password *"],
  "كلمة المرور للدخول": ["Mot de passe de connexion", "Sign-in Password"],
  "تحميل مهام القسم الافتراضية": ["Charger les tâches par défaut du département", "Load Department Default Tasks"],
  "تفاصيل المهام والمسؤوليات الموكلة لهذا الموظف...": ["Détails des tâches et responsabilités confiées à cet employé...", "Details of this employee's assigned tasks and responsibilities..."],
  "تم تحميل مهام القسم الافتراضية.": ["Les tâches par défaut du département ont été chargées.", "Department default tasks loaded."],
  "حفظ التعديلات": ["Enregistrer les modifications", "Save Changes"],
  "إنشاء حساب الموظف": ["Créer le compte employé", "Create Employee Account"],
  "إضافة موظف جديد وتحديد المسؤوليات": ["Ajouter un employé et définir ses responsabilités", "Add Employee and Set Responsibilities"],
  "إضافة موظف جديد": ["Ajouter un nouvel employé", "Add New Employee"],
  "المعروض:": ["Affichés :", "Showing:"],
  "هذه الصلاحيات يتحكم بها المسؤول العام (Gérant) حصرياً.": ["Ces autorisations sont exclusivement gérées par le gérant.", "These permissions are managed exclusively by the administrator."],
  "يرجى إدخال اسم الموظف واسم المستخدم.": ["Veuillez saisir le nom de l'employé et son nom d'utilisateur.", "Enter the employee's name and username."],
  "يرجى تحديد كلمة مرور للموظف الجديد.": ["Veuillez définir un mot de passe pour le nouvel employé.", "Set a password for the new employee."],
  "تم تحديث بيانات الموظف بنجاح.": ["Les informations de l'employé ont été mises à jour.", "Employee details updated successfully."],
  "تم إنشاء حساب الموظف بنجاح.": ["Le compte employé a été créé avec succès.", "Employee account created successfully."],
  "تحديد وضبط الصلاحيات": ["Définir et configurer les autorisations", "Set and Configure Permissions"],
  "استعادة صلاحيات القسم الافتراضية": ["Restaurer les autorisations par défaut du département", "Restore Department Default Permissions"],
  "تحديد الكل": ["Tout sélectionner", "Select All"],
  "حفظ وتطبيق الصلاحيات": ["Enregistrer et appliquer les autorisations", "Save and Apply Permissions"],
  "تم تطبيق الصلاحيات الافتراضية لقسم": ["Les autorisations par défaut du département ont été appliquées :", "Applied default permissions for department:"],
  "تم حفظ الصلاحيات المحدثة للموظف بنجاح.": ["Les autorisations de l'employé ont été mises à jour.", "Employee permissions updated successfully."],
  "بصفتك المسؤول العام (Gérant)، يمكنك تعيين كلمة مرور جديدة للموظف": ["En tant que gérant, vous pouvez définir un nouveau mot de passe pour l'employé", "As the administrator (Gérant), you can set a new password for the employee"],
  "أدخل كلمة مرور جديدة...": ["Saisissez un nouveau mot de passe...", "Enter a new password..."],
  "تحديث كلمة المرور": ["Mettre à jour le mot de passe", "Update Password"],
  "يرجى إدخال كلمة مرور من 4 أحرف على الأقل.": ["Veuillez saisir un mot de passe d'au moins 4 caractères.", "Enter a password of at least 4 characters."],
  "تم تحديث كلمة المرور للموظف بنجاح.": ["Le mot de passe de l'employé a été mis à jour.", "Employee password updated successfully."],
  "بطاقة الموظف والمسؤوليات": ["Fiche de l'employé et responsabilités", "Employee Profile and Responsibilities"],
  "المنصب:": ["Poste :", "Position:"],
  "المسؤول المباشر:": ["Responsable direct :", "Direct Manager:"],
  "اسم المستخدم:": ["Nom d'utilisateur :", "Username:"],
  "الهاتف:": ["Téléphone :", "Phone:"],
  "غير مسجل": ["Non renseigné", "Not provided"],
  "اختصاصات قسم": ["Responsabilités du département", "Department Responsibilities"],
  "في PROGILIC:": ["dans PROGILIC :", "in PROGILIC:"],
  "الموظف": ["l'employé", "employee"],
  "تنبيه أمني: هذا الإجراء لا رجعة فيه وسيؤدي لمسح حساب الموظف وجميع صلاحياته وسجلاته من قاعدة البيانات نهائياً.": ["Alerte de sécurité : cette action est irréversible et supprimera définitivement le compte de l'employé, ses autorisations et ses journaux de la base de données.", "Security warning: This action is irreversible and will permanently delete the employee account, permissions, and records from the database."],
  "أدخل كلمة المرور الخاصة بالمسؤول العام...": ["Saisissez le mot de passe de l'administrateur...", "Enter the administrator's password..."],
  "إظهار / إخفاء كلمة المرور": ["Afficher / masquer le mot de passe", "Show / Hide Password"],
  "يتطلب النظام إدخال كلمة مرور المسؤول العام للتأكد من هوية صاحب القرار قبل تنفيذ حذف المستخدمين.": ["Le système exige le mot de passe de l'administrateur pour vérifier l'identité du décideur avant de supprimer des utilisateurs.", "The administrator's password is required to verify the decision-maker before deleting users."],
  "تأكيد وحذف الموظف نهائياً": ["Confirmer et supprimer définitivement l'employé", "Confirm and Permanently Delete Employee"],
  "يرجى إدخال كلمة مرور المسؤول العام.": ["Veuillez saisir le mot de passe de l'administrateur.", "Enter the administrator's password."],
  "تم التبديل لتجربة الواجهة بصلاحيات: ": ["Interface ouverte pour tester les autorisations de : ", "Switched to preview the interface with permissions for: "],
  "تمت العودة بنجاح إلى حساب المسؤول العام (Gérant): ": ["Retour au compte administrateur (Gérant) effectué avec succès : ", "Successfully returned to the administrator (Gérant) account: "],
  ". كامل الصلاحيات مفعلة.": [". Toutes les autorisations sont activées.", ". All permissions are enabled."],
  "خطأ": ["Erreur", "Error"],
  "قسم ما قبل البيع": ["Service Pré-vente", "Pre-Sales Department"],
  "القسم التجاري": ["Service Commercial", "Commercial Department"],
  "قسم المتابعة": ["Service Suivi", "Follow-up Department"],
  "القسم التقني": ["Service Technique", "Technical Department"],
  "التواصل الأولي مع العملاء، التعريف ببرنامج PROGILIC، فهم احتياجاتهم، تقديم الشروحات والعروض، ومتابعة العملاء المحتملين.": ["Premier contact avec les clients, présentation de PROGILIC, analyse de leurs besoins, démonstrations et suivi des prospects.", "Initial customer contact, introduction to PROGILIC, needs assessment, demonstrations, and prospect follow-up."],
  "التواصل الأولي والترحيب بالعملاء الجدد والمحتملين": ["Prendre contact et accueillir les nouveaux clients et prospects", "Make initial contact and welcome new and prospective customers"],
  "التعريف ببرنامج PROGILIC بمختلف نسخه وحلوله": ["Présenter PROGILIC, ses différentes versions et solutions", "Introduce PROGILIC, its versions, and solutions"],
  "فهم وتحليل احتياجات نشاط العميل وتحديد البرنامج الأنسب": ["Comprendre et analyser les besoins du client afin de choisir le logiciel adapté", "Understand and analyze customer needs to identify the most suitable software"],
  "تقديم الشروحات التفصيلية والعروض التجريبية (Démos)": ["Fournir des explications détaillées et des démonstrations", "Provide detailed explanations and product demonstrations"],
  "متابعة العملاء المحتملين والإجابة على استفساراتهم وتأهيلهم": ["Suivre les prospects, répondre à leurs questions et qualifier leurs besoins", "Follow up with prospects, answer questions, and qualify their needs"],
  "مسؤول ما قبل البيع وعلاقات العملاء": ["Responsable avant-vente et relations clients", "Pre-Sales and Customer Relations Manager"],
  "تسيير الجانب التجاري، متابعة الصفقات والبيع، العروض التجارية، والتنسيق مع العملاء بخصوص شراء الحلول والبرامج.": ["Gestion commerciale, suivi des ventes et des contrats, offres commerciales et coordination des achats de solutions et logiciels.", "Commercial operations, sales and contract follow-up, proposals, and coordination with customers purchasing solutions and software."],
  "تسيير وإدارة الجانب التجاري والصفقات اليومية": ["Gérer les activités commerciales et les transactions quotidiennes", "Manage commercial operations and daily deals"],
  "متابعة عمليات البيع، الفواتير، وتجديد العقود والاشتراكات": ["Suivre les ventes, la facturation et le renouvellement des contrats et abonnements", "Track sales, invoicing, and contract and subscription renewals"],
  "إعداد وتقديم العروض التجارية والتفاوض مع الزبائن": ["Préparer les offres commerciales et négocier avec les clients", "Prepare commercial proposals and negotiate with customers"],
  "التنسيق مع العملاء بخصوص شراء الحلول والبرامج، تراخيص POS، وتوسيع الشبكة": ["Coordonner les achats de solutions et logiciels, les licences POS et le développement du réseau avec les clients", "Coordinate customer purchases of solutions, software and POS licenses, and network expansion"],
  "مسؤول المبيعات والعقود التجارية": ["Responsable des ventes et contrats commerciaux", "Sales and Commercial Contracts Manager"],
  "متابعة العملاء ومراقبة سير العمل بين الأقسام، خصوصاً قسم ما قبل البيع والقسم التقني، مع متابعة المهام والمشكلات والتأكد من تقدمها.": ["Suivi des clients et coordination entre les départements, notamment avant-vente et technique, avec suivi des tâches et problèmes.", "Customer follow-up and workflow coordination across departments, especially pre-sales and technical, tracking tasks and issues through completion."],
  "متابعة دورية للعملاء وقياس مدى رضاهم واستقرار البرنامج لديهم": ["Assurer le suivi régulier des clients et mesurer leur satisfaction ainsi que la stabilité du logiciel", "Follow up with customers regularly and measure satisfaction and software stability"],
  "مراقبة سير العمل والتنسيق المشترك بين الأقسام": ["Surveiller les processus et coordonner le travail entre les départements", "Monitor workflows and coordinate work across departments"],
  "الربط المباشر والفعال بين قسم ما قبل البيع والقسم التقني": ["Assurer une liaison directe et efficace entre les départements avant-vente et technique", "Provide an effective direct link between pre-sales and technical departments"],
  "متابعة المهام والمشكلات والتذاكر المفتوحة والتأكد من تقدمها وإغلاقها بنجاح": ["Suivre les tâches, problèmes et tickets ouverts jusqu'à leur résolution", "Track tasks, issues, and open tickets through successful resolution"],
  "منسق جودة المتابعة وسير العمل": ["Coordinateur qualité du suivi et des processus", "Follow-up Quality and Workflow Coordinator"],
  "الجانب التقني المرتبط بالمطوّر، معالجة المشكلات البرمجية، تطوير البرنامج، إصلاح الأخطاء، وتنفيذ التعديلات التقنية.": ["Activités techniques avec le développeur : traitement des problèmes logiciels, développement, correction des erreurs et évolutions techniques.", "Technical work with the developer: resolving software issues, development, bug fixes, and technical changes."],
  "التكفل بالجانب التقني المباشر المرتبط بالمطوّر والأنظمة البرمجية": ["Prendre en charge les activités techniques liées au développeur et aux systèmes logiciels", "Handle technical work related to the developer and software systems"],
  "معالجة المشكلات البرمجية، الأخطاء والـ Bugs بدقة وسرعة": ["Traiter avec précision et rapidité les problèmes logiciels et les bugs", "Resolve software issues and bugs accurately and promptly"],
  "تطوير ميزات البرنامج، تحديث إصدارات PROGILIC (v21, v23, v25)": ["Développer des fonctionnalités et mettre à jour PROGILIC (v21, v23, v25)", "Develop software features and update PROGILIC versions (v21, v23, v25)"],
  "إصلاح الأخطاء وتنفيذ التعديلات التقنية الخاصة بطلبات الزبائن": ["Corriger les erreurs et réaliser les modifications techniques demandées par les clients", "Fix bugs and implement technical changes requested by customers"],
  "مهندس برمجيات ودعم تقني": ["Ingénieur logiciel et support technique", "Software Engineer and Technical Support"],
  "اسم الموظف الكامل *": ["Nom complet de l'employé *", "Employee Full Name *"],
  "اسم المستخدم (لتسجيل الدخول) *": ["Nom d'utilisateur (connexion) *", "Username (for sign-in) *"],
  "القسم التابع له (من الأقسام الأربعة) *": ["Département (parmi les quatre) *", "Department (one of four) *"],
  "منصبه / المسمى الوظيفي *": ["Poste / intitulé du poste *", "Position / Job Title *"],
  "المسؤول المباشر *": ["Responsable direct *", "Direct Manager *"],
  "رقم الهاتف (اختياري)": ["Téléphone (facultatif)", "Phone Number (Optional)"],
  "البريد الإلكتروني (اختياري)": ["E-mail (facultatif)", "Email (Optional)"],
  "المهام والمسؤوليات الموكلة للموظف *": ["Tâches et responsabilités de l'employé *", "Employee Tasks and Responsibilities *"],
  "حالة الحساب": ["Statut du compte", "Account Status"],
  "نشط (يمكنه تسجيل الدخول)": ["Actif (connexion autorisée)", "Active (can sign in)"],
  "معطل (موقوف مؤقتاً)": ["Désactivé (suspendu temporairement)", "Disabled (temporarily suspended)"],
  "لم يتم العثور على الموظف.": ["Employé introuvable.", "Employee not found."],
  "👑 هذه الصلاحيات يتحكم بها المسؤول العام (Gérant) حصرياً.": ["👑 Ces autorisations sont exclusivement gérées par le gérant.", "👑 These permissions are managed exclusively by the administrator."],
  "كلمة المرور الجديدة *": ["Nouveau mot de passe *", "New Password *"],
  "بطاقة الموظف والمسؤوليات": ["Fiche de l'employé et responsabilités", "Employee Profile and Responsibilities"],
  "المهام والمسؤوليات التفصيلية:": ["Tâches et responsabilités détaillées :", "Detailed Tasks and Responsibilities:"],
  "التثبيت على حساب الرئيس لإدخال كلمة المرور": ["Sélectionner le compte du gérant pour saisir le mot de passe", "Select the administrator account to enter its password"],
  "تأكيد حذف حساب الموظف نهائياً وحظر وصوله للنظام": ["Confirmer la suppression définitive du compte et le blocage de son accès.", "Confirm permanent deletion of the employee account and revoke system access."],
  "كلمة مرور المسؤول العام (Gérant) للتأكيد *": ["Mot de passe du gérant pour confirmation *", "Administrator password for confirmation *"],
  "بيانات الخادم (الأحدث)": ["Données du serveur (plus récentes)", "Server Data (Latest)"],
  "الاسم:": ["Nom :", "Name:"],
  "رقم الإصدار:": ["Numéro de version :", "Version Number:"],
  "تعديلاتك المحلية (غير المحفوظة)": ["Vos modifications locales (non enregistrées)", "Your Local Changes (Unsaved)"],
  "الاحتفاظ بتعديلاتي": ["Conserver mes modifications", "Keep My Changes"],
  "اعتماد بيانات الخادم": ["Utiliser les données du serveur", "Use Server Data"],
  "دمج (Keep Both)": ["Fusionner (garder les deux)", "Merge (Keep Both)"],
  "اسم الموظف *": ["Nom de l'employé *", "Employee Name *"],
  "اسم المستخدم / المعرّف": ["Nom d'utilisateur / identifiant", "Username / ID"],
  "كلمة السر (الدخول) *": ["Mot de passe (connexion) *", "Password (Sign-in) *"],
  "حفظ الموظف": ["Enregistrer l'employé", "Save Employee"],
  "فضاء الموظفين — Espace Collaborateurs": ["Espace des employés", "Employee Workspace"],
  "سجل الدخول بحساب الموظف وكلمة المرور المحددة لك من طرف المسؤول العام (Gérant).": ["Connectez-vous avec le compte employé et le mot de passe fourni par le gérant.", "Sign in with your employee account and the password provided by the administrator."],
  "تسجيل الدخول كموظف": ["Connexion en tant qu'employé", "Sign in as Employee"],
  "⚡ تخطي التفعيل والدخول الفوري للنظام (Gérant)": ["⚡ Ignorer la vérification et accéder au système (gérant)", "⚡ Skip verification and enter the system as administrator."],
  "اسم الحساب:": ["Nom du compte :", "Account Name:"],
  "المسؤول:": ["Responsable :", "Manager:"],
  "المسمى الوظيفي:": ["Intitulé du poste :", "Job Title:"],
  "تلقائياً وبشكل دوري في جهازك (IndexedDB)": ["Automatiquement et périodiquement sur votre appareil (IndexedDB)", "Automatically and periodically on your device (IndexedDB)"],
  "بشكل معزول لكل مستخدم. يحتفظ النظام بحد أقصى": ["De manière isolée pour chaque utilisateur. Le système conserve au maximum", "Separately for each user. The system keeps up to"],
  "30 نسخة متعاقبة": ["30 sauvegardes successives", "30 rolling backups"],
  "⚠️ تعارض في المزامنة (Conflict)": ["⚠️ Conflit de synchronisation", "⚠️ Sync Conflict"],
  "تفاصيل التقنية للخطأ": ["Détails techniques de l'erreur", "Technical Error Details"],
  "فشل تشغيل المخطط التفاعلي:": ["Échec du chargement du graphique interactif :", "Failed to load interactive chart:"],
  "تبديل": ["Changer", "Switch"],
  "👥 إجمالي الشركاء": ["👥 Total des partenaires", "👥 Total Partners"],
  "💻 الأجهزة والتراخيص": ["💻 Appareils et licences", "💻 Devices and Licenses"],
  "🛡️ مؤشر السلامة العامة": ["🛡️ Indice de santé global", "🛡️ Overall Health Score"],
  "🛠️ التذاكر والطلبات الفنية": ["🛠️ Tickets et demandes techniques", "🛠️ Technical Tickets and Requests"],
  "📍 الولاية الأولى": ["📍 Principale wilaya", "📍 Top Wilaya"],
  "📦 البرنامج الأكثر نشراً": ["📦 Logiciel le plus déployé", "📦 Most Deployed Software"],
  "🏢 نقاط البيع المتعددة": ["🏢 Points de vente multiples", "🏢 Multiple Sales Locations"],
  "🚀 فرص الترقية لـ v23": ["🚀 Opportunités de mise à niveau vers v23", "🚀 Upgrade Opportunities to v23"],
  "مراقبة حية ونشطة": ["Surveillance en direct", "Live Monitoring"],
  "🗺️ خريطة التغطية الوطنية للولايات الجزائرية": ["🗺️ Carte nationale de couverture des wilayas algériennes", "🗺️ National Coverage Map of Algerian Wilayas"],
  "انقر على أي ولاية لتصفية الشركاء والاطلاع على الأجهزة المنصبة في تلك المنطقة": ["Cliquez sur une wilaya pour filtrer les partenaires et consulter les appareils installés dans la région.", "Select a wilaya to filter partners and view devices installed in that region."],
  "💻 منظومة برمجيات PROGILIC وحصص الإصدارات": ["💻 Écosystème logiciel PROGILIC et répartition des versions", "💻 PROGILIC Software Ecosystem and Version Breakdown"],
  "تحليل تراخيص Commercial والإصدارات المنصبة وفرص الترقية": ["Analyse des licences Commercial, versions installées et opportunités de mise à niveau", "Analysis of Commercial licenses, installed versions, and upgrade opportunities"],
  "عدد الشركاء:": ["Nombre de partenaires :", "Partner Count:"],
  "الأجهزة:": ["Appareils :", "Devices:"],
  "🚀 مسار الترقية إلى PROGILIC Commercial v23": ["🚀 Parcours de mise à niveau vers PROGILIC Commercial v23", "🚀 Upgrade Path to PROGILIC Commercial v23"],
  "🚀 إصدارات قديمة (v15 / v16)": ["🚀 Anciennes versions (v15 / v16)", "🚀 Older Versions (v15 / v16)"],
  "💻 محطات متعددة (2+ أجهزة)": ["💻 Plusieurs postes (2+ appareils)", "💻 Multiple Workstations (2+ Devices)"],
  "انقر على عناوين الأعمدة للترتيب. انقر على أي شريك لاستعراض ملفه الفني وإجراء الاتصال السريع.": ["Cliquez sur les en-têtes pour trier. Cliquez sur un partenaire pour consulter sa fiche et le contacter rapidement.", "Select column headings to sort. Select a partner to view their profile and contact them."],
  "الهاتف والتواصل": ["Téléphone et contact", "Phone and Contact"],
  "من إجمالي": ["sur un total de", "out of"],
  "الترخيص:": ["Licence :", "License:"],
  "لوحة تحكم المسؤول العام (الرئيس)": ["Tableau de bord du gérant", "Administrator dashboard"],
  "إدارة المستخدمين والصلاحيات": ["Gestion des utilisateurs et des permissions", "User and permissions management"],
  "إدارة المستخدمين والصلاحيات الـ": ["Gestion des utilisateurs et des", "User and"],
  "وحدة": ["module(s)", "module(s)"],
  "تحكم كامل ومباشر من طرف الرئيس في منح وسحب وتوزيع الصلاحيات الدقيقة على جميع مستخدمي وموظفي النظام": ["Le gérant contrôle directement l'attribution et le retrait des autorisations de tous les utilisateurs et employés.", "The administrator directly controls permissions for all system users and employees."],
  "تحكم كامل ومباشر في منح وسحب وتوزيع الصلاحيات المتزامنة لحظياً على جميع مستخدمي وموظفي النظام": ["Contrôle complet et direct pour accorder, retirer et synchroniser instantanément les permissions de tous les utilisateurs et employés", "Full direct control to grant, revoke, and synchronize permissions in real time across all system users and staff"],
  "ابحث عن صلاحية أو ميزة في الـ CRM...": ["Rechercher une permission ou fonctionnalité CRM...", "Search for a CRM permission or feature..."],
  "مسح البحث": ["Effacer la recherche", "Clear search"],
  "إضافة مستخدم جديد": ["Ajouter un nouvel utilisateur", "Add new user"],
  "تعطيل الحساب": ["Désactiver le compte", "Disable account"],
  "تنشيط الحساب": ["Activer le compte", "Activate account"],
  "تطبيق قالب قسم...": ["Appliquer un modèle de département...", "Apply department preset..."],
  "منح الكل": ["Tout accorder", "Grant all"],
  "إلغاء الكل": ["Tout révoquer", "Revoke all"],
  "منح هذا القسم": ["Accorder ce module", "Grant this module"],
  "إلغاء هذا القسم": ["Révoquer ce module", "Revoke this module"],
  "تعديل البيانات": ["Modifier les infos", "Edit details"],
  "تجربة الحساب": ["Tester le compte", "Test account"],
  "يتم تفعيل وإلغاء أي صلاحية بنقرة واحدة وتنعكس فورياً في الـ CRM للمستخدم": ["Chaque permission est activée ou révoquée en un clic et reflétée instantanément dans le CRM de l'utilisateur", "Every permission is toggled in one click and reflected immediately in the user's CRM"],
  "حساب الرئيس يمتلك كامل الصلاحيات تلقائياً ودائماً": ["Le compte du gérant possède automatiquement toutes les permissions en permanence", "The administrator account always holds all permissions automatically"],
  "مصفوفة الصلاحيات الشاملة": ["Matrice complète des permissions", "Full Permissions Matrix"],
  "منح القسم": ["Accorder le module", "Grant Module"],
  "إلغاء القسم": ["Révoquer le module", "Revoke Module"],
  "ابحث عن صلاحية بالاسم أو الوصف...": ["Rechercher une permission par nom ou description...", "Search permissions by name or description..."],
  "إدارة العملاء والملفات": ["Gestion des clients et dossiers", "Client and File Management"],
  "تحديث بيانات التواصل، النشاط والعنوان": ["Mettre à jour les coordonnées, l'activité et l'adresse", "Update contact info, business activity, and address"],
  "الاطلاع على أرقام الهاتف والبيانات الحساسة للعملاء": ["Consulter les numéros de téléphone et données sensibles des clients", "View client phone numbers and sensitive data"],
  "تغيير حالة العميل بين مؤكد وغير مؤكد وتصفية الحالة": ["Changer le statut du client entre confirmé et non confirmé et filtrer les statuts", "Toggle client confirmation status and filter status"],
  "تحديد وتحديث الموقع GPS": ["Définir et mettre à jour la position GPS", "Set and update GPS location"],
  "التقاط وحفظ إحداثيات الموقع الجغرافي للعميل": ["Capturer et enregistrer les coordonnées GPS du client", "Capture and save client geographic coordinates"],
  "تصفية وتصنيف حالة الزبائن تلقائياً": ["Filtrer et classer automatiquement le statut des clients", "Automatically filter and classify client status"],
  "استخدام أداة التصفية والتصنيف الجماعي لحالة العملاء": ["Utiliser l'outil de nettoyage et classification en masse des clients", "Use the bulk client status cleanup and classification tool"],
  "عرض التقرير التفصيلي للعميل": ["Afficher le rapport détaillé du client", "View detailed client report"],
  "فتح تبويب التقرير التفصيلي الكامل في ملف العميل": ["Ouvrir l'onglet du rapport détaillé complet dans la fiche client", "Open the full detailed report tab in the client profile"],
  "عرض الخط الزمني لأنشطة العميل": ["Afficher la chronologie des activités du client", "View client activity timeline"],
  "استعراض تاريخ الأنشطة والتفاعلات داخل ملف العميل": ["Parcourir l'historique des activités et interactions dans la fiche client", "Browse activity and interaction history inside the client profile"],
  "الاطلاع على المكالمات والزيارات المسجلة للعميل": ["Consulter les appels et visites enregistrés du client", "View recorded calls and visits for the client"],
  "المخطط الزمني وتقارير الأنشطة": ["Chronologie et rapports d'activité", "Timeline and Activity Reports"],
  "عرض سجل العمليات العام وتصفية الأنشطة اليومية": ["Afficher le journal global des opérations et filtrer les activités quotidiennes", "View global operations log and filter daily activities"],
  "مزامنة خدمات الـ CRM مع المخطط الزمني": ["Synchroniser les services CRM avec la chronologie", "Sync CRM services to the timeline"],
  "استخراج ورفع خدمات وتراخيص العملاء إلى المخطط الزمني السحابي": ["Extraire et publier les services et licences clients vers la chronologie cloud", "Extract and publish client services and licenses to the cloud timeline"],
  "تصدير وطباعة المخطط الزمني": ["Exporter et imprimer la chronologie", "Export and print timeline"],
  "تصدير سجل العمليات أو قائمة العملاء (CSV / Markdown) وطباعتها": ["Exporter le journal des opérations ou la liste des clients (CSV / Markdown) et l'imprimer", "Export operations log or client list (CSV / Markdown) and print"],
  "البرامج والتراخيص والأنظمة": ["Logiciels, licences et systèmes", "Software, Licenses, and Systems"],
  "تحديث المنصة، الإصدار، عدد الأجهزة وتواريخ العقد": ["Mettre à jour la plateforme, la version, le nombre d'appareils et les dates", "Update platform, version, device count, and contract dates"],
  "تحديث وترقية إصدار البرنامج": ["Mettre à jour et synchroniser la version du logiciel", "Update and sync software version"],
  "تنفيذ التحديث الموحد لإصدار برنامج العميل وتسجيله في السجل": ["Exécuter la mise à jour unifiée de version logicielle du client et l'enregistrer", "Execute unified software version update for a client and log history"],
  "استخدام مستكشف التراخيص والمنصات": ["Utiliser l'explorateur des licences et plateformes", "Use the licenses and platforms explorer"],
  "استعراض تفاصيل التراخيص والأجهزة المصنفة حسب المنصة والإصدار": ["Consulter les détails des licences et appareils par plateforme et version", "Browse license and device details grouped by platform and version"],
  "تصدير تقرير التراخيص والبرامج (CSV)": ["Exporter le rapport des licences et logiciels (CSV)", "Export licenses and software report (CSV)"],
  "تصدير قائمة التراخيص والأجهزة المسجلة إلى ملف CSV": ["Exporter la liste des licences et appareils enregistrés en fichier CSV", "Export registered licenses and devices list to a CSV file"],
  "الدعم الفني والأعطال والتذاكر": ["Support technique, incidents et tickets", "Technical Support, Issues, and Tickets"],
  "طلبات الميزات والتطوير": ["Demandes de fonctionnalités et développement", "Feature Requests and Development"],
  "سجلات التواصل والزيارات": ["Historique des contacts et visites", "Contacts and Visits Logs"],
  "المهام والمتابعات اليومية": ["Tâches et suivis quotidiens", "Daily Tasks and Follow-ups"],
  "قائمة Backlog التطوير المركزية": ["Backlog central de développement", "Central Development Backlog"],
  "ترتيب وإدارة أولويات Backlog": ["Organiser et gérer les priorités du Backlog", "Order and manage Backlog priorities"],
  "تنظيم خارطة التطوير واعتماد العناصر ذات الأولوية": ["Organiser la feuille de route et valider les éléments prioritaires", "Organize the development roadmap and approve priority items"],
  "لوحة القيادة والتقارير والتحليلات والذكاء الاصطناعي": ["Tableau de bord, rapports, analyses et IA", "Dashboard, Reports, Analytics, and AI"],
  "عرض التقارير التحليلية والإحصائية العامة": ["Afficher les rapports analytiques et statistiques généraux", "View general analytical and statistical reports"],
  "عرض وتوليد التقارير الأسبوعية والدورية": ["Consulter et générer les rapports hebdomadaires et périodiques", "View and generate weekly and periodic reports"],
  "الوصول إلى لوحة تقارير النشاط الأسبوعية والشهرية والسنوية وتوليدها": ["Accéder au panneau des rapports d'activité hebdomadaires, mensuels et annuels", "Access and generate weekly, monthly, and annual activity reports"],
  "استعراض التقرير الجغرافي الشامل للولايات": ["Consulter le rapport géographique complet des wilayas", "View comprehensive geographic wilaya report"],
  "فتح التقرير التفاعلي لتوزيع العملاء والمشاكل حسب كل ولاية": ["Ouvrir le rapport interactif de répartition des clients et tickets par wilaya", "Open interactive report of clients and tickets distribution by wilaya"],
  "تصدير التقارير الإحصائية والدورية": ["Exporter les rapports statistiques et périodiques", "Export statistical and periodic reports"],
  "تصدير ونسخ التقارير بصيغ CSV و Markdown و JSON": ["Exporter et copier les rapports aux formats CSV, Markdown et JSON", "Export and copy reports in CSV, Markdown, and JSON formats"],
  "استعراض التحليلات الذكية والتنبيهات": ["Consulter les analyses intelligentes et alertes", "View smart analytics and alerts"],
  "عرض المؤشرات التحليلية المتقدمة وتنبيهات المتابعة": ["Afficher les indicateurs analytiques avancés et alertes de suivi", "View advanced analytical indicators and follow-up alerts"],
  "استخدام المساعد الذكي (AI Copilot)": ["Utiliser l'assistant intelligent (AI Copilot)", "Use the AI Copilot Assistant"],
  "عرض وفتح المساعد التحليلي الذكي وتوليد الملخصات": ["Ouvrir l'assistant analytique intelligent et générer des synthèses", "Open the smart analytical assistant and generate summaries"],
  "تنفيذ أوامر CRM عبر المساعد الذكي": ["Exécuter des actions CRM via l'assistant intelligent", "Execute CRM commands via AI Assistant"],
  "السماح للمساعد الذكي بتنفيذ التنقل والإنشاء والتعديل والحذف": ["Autoriser l'assistant intelligent à naviguer, créer, modifier et supprimer", "Allow AI Assistant to navigate, create, edit, and delete records"],
  "البحث الشامل والفلاتر المتقدمة": ["Recherche globale et filtres avancés", "Global Search and Advanced Filters"],
  "النسخ الاحتياطي والاستيراد والتصفية": ["Sauvegardes, importation et purge", "Backups, Import, and Purge"],
  "استرجاع البيانات من نسخة احتياطية": ["Restaurer les données depuis une sauvegarde", "Restore data from a backup"],
  "استيراد ملفات البيانات (.json / .dum / .csv)": ["Importer des fichiers de données (.json / .dum / .csv)", "Import data files (.json / .dum / .csv)"],
  "رفع واستيراد قواعد بيانات وملفات عملاء خارجية للنظام": ["Téléverser et importer des bases de données et fichiers clients externes", "Upload and import external databases and client files"],
  "وحدة التصفية والمحو الشامل للبيانات (حساسة)": ["Module de purge et d'effacement global des données (sensible)", "Global data purge and wipe module (sensitive)"],
  "محاكاة وتنفيذ محو أو تصفية قاعدة البيانات والسجلات السحابية": ["Simuler et exécuter la purge ou la réinitialisation de la base cloud", "Simulate and execute database and cloud records purge"],
  "إدارة المستخدمين والأقسام والحوكمة": ["Gestion des utilisateurs, départements et gouvernance", "User, Department, and Governance Management"],
  "عرض مصفوفة الصلاحيات": ["Afficher la matrice des permissions", "View permissions matrix"],
  "تفعيل صلاحيات إضافية للموظف أو القسم": ["Activer des permissions supplémentaires pour un employé ou département", "Enable additional permissions for an employee or department"],
  "تعطيل صلاحيات معينة لموظف أو القسم": ["Désactiver certaines permissions d'un employé ou département", "Disable specific permissions for an employee or department"],
  "عرض إعدادات النظام": ["Afficher les paramètres système", "View system settings"],
  "استعراض تفضيلات النظام واللغات والمظهر": ["Consulter les préférences système, langues et thème", "View system preferences, languages, and theme"],
  "تعديل وضبط تفضيلات النظام": ["Modifier et configurer les préférences système", "Edit and configure system preferences"],
  "تغيير اللغة والمظهر والإعدادات العامة للواجهة": ["Changer la langue, le thème et les paramètres généraux de l'interface", "Change language, theme, and general interface settings"],
  "اسم المستخدم:": ["Nom d'utilisateur :", "Username:"],
  "مجموع الصلاحيات الممنوحة:": ["Total des autorisations accordées :", "Total Permissions Granted:"],
  "المسؤول الافتراضي:": ["Responsable par défaut :", "Default Manager:"],
  "الرئيس:": ["Gérant :", "Administrator:"],
  "حساب موظف:": ["Compte employé :", "Employee Account:"],
  "تحديد وضبط الصلاحيات": ["Définir et configurer les autorisations", "Set and Configure Permissions"],
  "تغيير كلمة المرور": ["Modifier le mot de passe", "Change Password"],
  "اختصاصات القسم في PROGILIC:": ["Fonctions du département dans PROGILIC :", "Department Responsibilities in PROGILIC:"],
  "التحقق من كلمة مرور المسؤول العام (Admin Verification)": ["Vérification du mot de passe du gérant", "Administrator Password Verification"],
  "مستخدم": ["Utilisateur", "User"],
  "التقرير يعرض": ["Le rapport affiche", "Report displays"],
  "📊 Dashboard وIntelligence الCommercial": ["📊 Tableau de bord et intelligence Commercial", "📊 Dashboard and Commercial Intelligence"],
  "📊 Dashboard والذكاء التجاري": ["📊 Tableau de bord et intelligence commerciale", "📊 Dashboard and Commercial Intelligence"],
  "👤 الحساب النشط:": ["👤 Compte actif :", "👤 Active Account:"],
  "حساب المدير العام (Gérant)": ["Compte du gérant", "Administrator Account"],
  "مزامنة السحابة": ["Synchronisation cloud", "Cloud Sync"],
  "📈 نظرة عامة والتحليلات": ["📈 Vue d'ensemble et analyses", "📈 Overview and Analytics"],
  "🗺️ التوزيع الجغرافي": ["🗺️ Répartition géographique", "🗺️ Geographic Distribution"],
  "💻 برمجيات PROGILIC": ["💻 Logiciels PROGILIC", "💻 PROGILIC Software"],
  "📋 دليل الشركاء والAttention": ["📋 Répertoire des partenaires et attention", "📋 Partner Directory and Attention"],
  "🔍 تصفية سريعة:": ["🔍 Filtre rapide :", "🔍 Quick Filter:"],
  "النتائج:": ["Résultats :", "Results:"],
  "✓ نسبة تشغيل نشطة": ["✓ Taux d'activité", "✓ Active Rate"],
  "بمعدل": ["Moyenne :", "Average:"],
  "جهاز/عميل": ["appareils/client", "devices/client"],
  "ممتاز": ["Excellent", "Excellent"],
  "مستقر": ["Stable", "Stable"],
  "✨ استقرار تشغيلي نموذجي": ["✨ Stabilité opérationnelle exemplaire", "✨ Excellent Operational Stability"],
  "ترخيص منشور": ["licence déployée", "deployed license"],
  "مؤسسات تمتلك أكثر من جهاز": ["Organisations avec plusieurs appareils", "Organizations with Multiple Devices"],
  "عملاء على نسخ v15 / v16": ["Clients utilisant les versions v15 / v16", "Clients on v15 / v16"],
  "📈 حركية نمو التراخيص وقاعدة Clients (6 أشهر الأخيرة)": ["📈 Croissance des licences et de la clientèle (6 derniers mois)", "📈 License and Client Growth (Last 6 Months)"],
  "تتبع منحنى انتشار البرامج والتراخيص عبر نقاط البيع المعتمدة": ["Suivi de la diffusion des logiciels et licences dans les points de vente agréés", "Tracking software and license adoption across authorized sales locations"],
  "التراخيص المنصبة": ["Licences installées", "Installed Licenses"],
  "العملاء": ["Clients", "Clients"],
  "ترخيص": ["Licence", "License"],
  "عميل": ["Client", "Client"],
  "مايو": ["Mai", "May"],
  "يونيو": ["Juin", "June"],
  "يوليو": ["Juillet", "July"],
  "أغسطس": ["Août", "August"],
  "سبتمبر": ["Septembre", "September"],
  "أكتوبر": ["Octobre", "October"],
  "نوفمبر": ["Novembre", "November"],
  "ديسمبر": ["Décembre", "December"],
  "يناير": ["Janvier", "January"],
  "فبراير": ["Février", "February"],
  "مارس": ["Mars", "March"],
  "أبريل": ["Avril", "April"],
  "نظرة عامة": ["Vue d'ensemble", "Overview"],
  "المشاكل": ["Problèmes", "Issues"],
  "البرامج": ["Logiciels", "Software"],
  "المتطلبات": ["Exigences", "Requirements"],
  "الSoftware": ["Logiciels", "Software"],
  "نوع الترخيص": ["Type de licence", "License Type"],
  "حساب Gmail": ["Compte Gmail", "Gmail Account"],
  "غياب تواصل": ["Absence de contact", "No Contact"],
  "أولوية: جدولة مكالمة متابعة": ["Priorité : planifier un appel de suivi", "Priority: Schedule a Follow-up Call"],
  "جدولة مكالمة متابعة": ["Planifier un appel de suivi", "Schedule a Follow-up Call"],
  "دخول الرئيس": ["Connexion du gérant", "Administrator Sign-in"],
  "👑 دخول الرئيس": ["👑 Connexion du gérant", "👑 Administrator Sign-in"],
  "مسؤول عام (الرئيس)": ["Administrateur (gérant)", "Administrator"],
  "المسؤول": ["Responsable", "Manager"],
  "سجل عمليات موحد لحساب المؤسسة، مع اسم الموظف المنفذ والتاريخ والوقت والتصفية والتقرير الإداري.": ["Journal centralisé des opérations du compte, avec auteur, date, heure, filtres et rapport de gestion.", "Centralized organization activity log with actor, date, time, filters, and management report."],
  "يعرض السجل المحلي فقط لعدم وجود حساب سحابي": ["Affichage du journal local uniquement : aucun compte cloud n'est connecté.", "Showing the local log only because no cloud account is connected."],
  "👤 المسؤول العام": ["👤 Administrateur", "👤 Administrator"],
  "⚙️ عمليات الSystem": ["⚙️ Opérations système", "⚙️ System Activities"],
  "كل العمليات المسجلة": ["Toutes les opérations enregistrées", "All Recorded Activities"],
  "إجمالي العمليات": ["Total des opérations", "Total Activities"],
  "مستخدمون نشطون": ["Utilisateurs actifs", "Active Users"],
  "عملاء جدد": ["Nouveaux clients", "New Clients"],
  "حذف عملاء": ["Suppression de clients", "Client Deletions"],
  "مشاكل مسجلة / محلولة": ["Problèmes enregistrés / résolus", "Issues Recorded / Resolved"],
  "اختر حساب المستخدم وأدخل كلمة المرور الصحيحة للمتابعة. يتحكم الرئيس (": ["Sélectionnez un compte utilisateur et saisissez le bon mot de passe. Le gérant (", "Select a user account and enter the correct password. The administrator ("],
  ") في تحديد وتوزيع الصلاحيات على المستخدمين.": [") définit et attribue les autorisations des utilisateurs.", ") defines and assigns user permissions."],
  "💡 Demandes & Besoins": ["💡 Demandes et besoins", "💡 Requests and Needs"],
  "طلبات الميزات": ["Demandes de fonctionnalités", "Feature Requests"]
  ,
  "⚙️ عمليات النظام": ["⚙️ Opérations système", "⚙️ System Activities"],
  "غياب تواصل لـ": ["Absence de contact pendant", "No contact for"],
  "يوم — يستدعي المتابعة العاجلة.": ["jours — un suivi urgent est nécessaire.", "days — urgent follow-up is needed."],
  "🔵 أولوية: جدولة مكالمة متابعة": ["🔵 Priorité : planifier un appel de suivi", "🔵 Priority: Schedule a Follow-up Call"],
  "+ إضافة": ["+ Ajouter", "+ Add"],
  "📋 دليل الشركاء والمتابعة": ["📋 Répertoire des partenaires et suivi", "📋 Partner Directory and Follow-up"],
  "نسبة تشغيل نشطة": ["Taux d'activité", "Active Rate"],
  "معدل": ["Moyenne", "Average"],
  "0 ممتاز · 0 مستقر": ["0 excellent · 0 stable", "0 excellent · 0 stable"],
  "💻 أجهزة": ["💻 Appareils", "💻 Devices"],
  "أجهزة": ["Appareils", "Devices"],
  "برنامج مرخص": ["logiciel sous licence", "licensed software"],
  "التوزيع الجغرافي (أعلى 5 ولايات)": ["Répartition géographique (5 principales wilayas)", "Geographic Distribution (Top 5 Wilayas)"],
  "تنبيهات استباقية وتوصيات تجارية مبنية على قاعدة بيانات العملاء والتراخيص": ["Alertes proactives et recommandations commerciales basées sur les clients et les licences.", "Proactive alerts and business recommendations based on client and license data."],
  "نقاط Health ▼": ["Score de santé ▼", "Health Score ▼"],
  "مطابق:": ["Correspondances :", "Matches:"],
  "صفحة": ["Page", "Page"],
  "الولاية": ["Wilaya", "Wilaya"],
  "متابعة": ["Suivi", "Follow-up"],
  "الأحدث": ["Plus récent", "Newest"],
  "الرائد": ["Leader", "Leading"],
  "والذكاء التجاري": ["et intelligence commerciale", "and Commercial Intelligence"],
  "Dashboard": ["Tableau de bord", "Dashboard"],
  "📈 حركية نمو التراخيص وقاعدة العملاء (6 أشهر الأخيرة)": ["📈 Croissance des licences et de la clientèle (6 derniers mois)", "📈 License and Client Growth (Last 6 Months)"],
  "الأجهزة ↕️": ["Appareils ↕️", "Devices ↕️"],
  "من": ["De", "From"],
  "تغطية المتابعة والتواصل": ["Couverture de suivi et appels", "Follow-up & Contact Coverage"],
  "تغطية المتابعة": ["Couverture de suivi", "Follow-up Coverage"],
  "نسبة التغطية": ["taux de couverture", "coverage rate"],
  "تواصل": ["contacts", "contacts"],
  "خلال 30 يومًا": ["sur 30 jours", "in 30 days"],
  "مكالمة وزيارة مسجلة": ["appels et visites enregistrés", "logged calls & visits"],
  "تواصل خلال 30 يومًا": ["contacts sur 30 jours", "contacts in 30 days"],
  "الأجهزة المباعة حسب الفئة": ["Appareils vendus par catégorie", "Devices Sold by Category"],
  "جهازًا عبر": ["appareils sur", "devices across"],
  "برنامجًا": ["logiciels", "programs"],
  "جهاز مرخص": ["appareils sous licence", "licensed devices"],
  "جهاز مُرخّص": ["appareils sous licence", "licensed devices"],
  "عبر": ["via", "across"],
  "برنامج مرخص": ["logiciels sous licence", "licensed programs"],
  "توزيع عدد الأجهزة المباعة حسب المنصة": ["Répartition des appareils vendus par plateforme", "Sold devices distribution by platform"],
  "تتطلب تدخلاً فورياً (مشاكل حرجة · انقطاع تواصل · حسابات متراجعة)": ["Action immédiate requise (tickets critiques · absence de contact · comptes en baisse)", "Immediate attention needed (urgent tickets · no contact · declining accounts)"],
  "الفئات المفعّلة (مدى الحياة)": ["Catégories actives (à vie)", "Active Categories (Lifetime)"],
  "قائمة البرامج والتراخيص": ["Liste des logiciels et licences", "Programs & Licenses List"],
  "إجمالي البرامج والأجهزة": ["Total logiciels et appareils", "Total Programs & Devices"],
  "توزيع الفئات والمنصات": ["Répartition par catégorie et plateforme", "Category & Platform Breakdown"],
  "حالة العميل والتسجيل": ["Statut client et inscription", "Client Status & Registration"],
  "ملاحظة: عند إضافة نفس نوع البرنامج وإصداره، يتم دمج عدد الأجهزة تلقائياً على الترخيص الموجود دون تكرار البرنامج.": ["Remarque : lors de l'ajout du même type et de la même version, les appareils sont fusionnés automatiquement sans dupliquer le logiciel.", "Note: Adding the same program type and version automatically merges devices into the existing license without duplicating it."],
  "تمت إضافة الأجهزة على البرنامج الموجود": ["Appareils ajoutés au logiciel existant", "Devices merged into existing program"],
  "تعديل عدد الأجهزة لهذا البرنامج": ["Ajuster le nombre d'appareils", "Adjust device count"],
  "إنقاص جهاز": ["Retirer un appareil", "Decrease devices"],
  "إضافة جهاز": ["Ajouter un appareil", "Increase devices"],
  "الفئة": ["Catégorie", "Category"],
  "تحديث ترخيص": ["Mise à jour licence", "License Updated"],
  "تذكرة دعم": ["Ticket support", "Support Ticket"],
  "طلب ميزة": ["Demande fonctionnalité", "Feature Request"],
  "تحديث عميل": ["Mise à jour client", "Client Updated"],
  "معدل حل التذاكر": ["Taux de résolution", "Ticket Resolution Rate"],
  "محلولة من أصل": ["résolus sur", "resolved out of"],
  "ضمن وقت الاستجابة": ["Dans les délais SLA", "Within SLA"],
  "متجاوزة لـ SLA": ["hors SLA", "SLA breached"],
  "أبرز العملاء وتراخيصهم": ["Principaux clients et licences", "Top Clients & Licenses"],
  "الأكثر أجهزة ونشاطاً وتفاعلاً": ["Plus grand nombre d'appareils et d'engagement", "Most licensed devices & active engagement"],
  "عرض كافة العملاء المؤكدين في القائمة": ["Afficher tous les clients confirmés dans la liste", "View all confirmed clients in the list"],
  "بدون تواصل مسجل": ["Aucun contact enregistré", "No contact logged"],
  "سيظهر أبرز العملاء بمجرد تسجيل البرامج والتراخيص": ["Les principaux clients apparaîtront après l'ajout de licences", "Top clients will appear once licenses are added"],
  "تتطلب تدخلاً فورياً (تذاكر عاجلة · تجاوز SLA · انقطاع تواصل)": ["Action immédiate requise (tickets urgents · SLA dépassé · absence de contact)", "Immediate attention needed (urgent tickets · SLA breach · no contact)"],
  "متابعة عاجلة": ["Suivi prioritaire", "Priority Follow-up"],
  "أولوية متابعة": ["Suivi prioritaire", "Priority Follow-up"],
  "تحت المتابعة": ["Sous suivi", "Under Follow-up"],
  "مؤشر المتابعة": ["Indice de suivi", "Follow-up Index"],
  "مؤشرات المتابعة والتشغيل": ["Indicateurs de suivi et d'exploitation", "Follow-up & Operations Indicators"],
  "كافة المؤشرات التشغيلية مستقرة": ["Tous les indicateurs opérationnels sont stables", "All operational indicators are stable"],
  "نسبة حل المشاكل": ["Taux de résolution des tickets", "Issue Resolution Rate"],
  "تذاكر متجاوزة لوقت الاستجابة (SLA)": ["Tickets hors délai (SLA)", "SLA Breached Tickets"]
};

Object.assign(extraTranslations, {
  "العملاء (Clients)": ["Clients", "Clients"],
  "عرض دليل العملاء": ["Consulter le répertoire des clients", "View Client Directory"],
  "الاطلاع على قائمة العملاء والبحث فيها": ["Consulter et rechercher dans la liste des clients", "View and search the client list"],
  "إضافة عملاء جدد": ["Ajouter de nouveaux clients", "Add New Clients"],
  "تسجيل عملاء جدد في قاعدة البيانات": ["Enregistrer de nouveaux clients dans la base de données", "Register new clients in the database"],
  "تعديل بيانات العملاء": ["Modifier les informations des clients", "Edit Client Details"],
  "تحديث بيانات التواصل، الحالة والعنوان": ["Mettre à jour les coordonnées, le statut et l'adresse", "Update contact details, status, and address"],
  "حذف سجلات العملاء (حساسة)": ["Supprimer les dossiers clients (sensible)", "Delete Client Records (Sensitive)"],
  "إمكانية مسح سجلات العملاء نهائياً": ["Supprimer définitivement les dossiers clients", "Permanently delete client records"],
  "تصدير بيانات العملاء (CSV/JSON)": ["Exporter les données clients (CSV/JSON)", "Export Client Data (CSV/JSON)"],
  "تحميل وتصدير نسخ من بيانات العملاء": ["Télécharger et exporter des copies des données clients", "Download and export copies of client data"],
  "عرض البيانات الحساسة وأرقام الهاتف": ["Consulter les données sensibles et les numéros de téléphone", "View Sensitive Data and Phone Numbers"],
  "الاطلاع على تفاصيل الاتصال الحساسة للعملاء": ["Consulter les coordonnées sensibles des clients", "View sensitive client contact details"],
  "إدارة وتغيير حالة العميل": ["Gérer et modifier le statut du client", "Manage and Change Client Status"],
  "تغيير حالة العميل بين نشط، محتمل، ومتوقف": ["Modifier le statut du client : actif, prospect ou inactif", "Change client status between active, prospect, and inactive"],
  "عرض الخط الزمني للأنشطة": ["Consulter la chronologie des activités", "View Activity Timeline"],
  "استعراض تاريخ الأنشطة والتفاعلات اليومية": ["Consulter l'historique des activités et des interactions quotidiennes", "Review activity history and daily interactions"],
  "عرض سجل التواصل والمكالمات": ["Consulter l'historique des contacts et appels", "View Contact and Call History"],
  "الاطلاع على المكالمات والزيارات المسجلة": ["Consulter les appels et visites enregistrés", "View logged calls and visits"],
  "المخطط الزمني (Activity Timeline)": ["Chronologie des activités", "Activity Timeline"],
  "عرض المخطط الزمني وتقريره": ["Consulter la chronologie et son rapport", "View Timeline and Report"],
  "عرض سجل العمليات وتصفية الأنشطة وإعداد تقرير الإدارة": ["Consulter le journal, filtrer les activités et préparer un rapport de gestion", "View the activity log, filter activities, and prepare a management report"],
  "البرامج والتراخيص (Programs & Licenses)": ["Logiciels et licences", "Programs and Licenses"],
  "عرض البرامج والتراخيص": ["Consulter les logiciels et licences", "View Programs and Licenses"],
  "الاطلاع على البرامج المرخصة والأجهزة": ["Consulter les logiciels sous licence et les appareils", "View licensed software and devices"],
  "إضافة برامج ورخص جديدة": ["Ajouter des logiciels et licences", "Add Programs and Licenses"],
  "تسجيل رخص برامج جديدة للعملاء": ["Enregistrer de nouvelles licences logicielles pour les clients", "Register new software licenses for clients"],
  "تعديل بيانات التراخيص": ["Modifier les informations des licences", "Edit License Details"],
  "تحديث المنصة، عدد الأجهزة وتواريخ العقد": ["Mettre à jour la plateforme, le nombre d'appareils et les dates du contrat", "Update platform, device count, and contract dates"],
  "حذف البرامج والتراخيص": ["Supprimer les logiciels et licences", "Delete Programs and Licenses"],
  "إلغاء وحذف ترخيص البرنامج من حساب العميل": ["Annuler et supprimer une licence du compte client", "Cancel and delete a program license from the client account"],
  "عرض تفاصيل مفاتيح التراخيص": ["Consulter les détails des clés de licence", "View License Key Details"],
  "الاطلاع على مفاتيح التفعيل ورخص POS": ["Consulter les clés d'activation et licences POS", "View activation keys and POS licenses"],
  "إدارة التراخيص والتجديد": ["Gérer les licences et renouvellements", "Manage Licenses and Renewals"],
  "تجديد فترات التراخيص وتعديل صلاحيتها": ["Renouveler les licences et modifier leur validité", "Renew licenses and adjust their validity"],
  "عرض الأجهزة والمحطات المرخصة": ["Consulter les appareils et postes sous licence", "View Licensed Devices and Workstations"],
  "متابعة عدد المحطات والأجهزة المنصبة": ["Suivre le nombre de postes et appareils installés", "Track the number of installed workstations and devices"],
  "الدعم الفني والأعطال (Technical Issues)": ["Support technique et incidents", "Technical Support and Issues"],
  "عرض البلاغات والمشاكل التقنية": ["Consulter les signalements et problèmes techniques", "View Technical Reports and Issues"],
  "الاطلاع على قائمة المشاكل والتذاكر": ["Consulter la liste des problèmes et tickets", "View the list of issues and tickets"],
  "تسجيل بلاغ/مشكلة جديدة": ["Enregistrer un nouveau signalement ou problème", "Create a New Report or Issue"],
  "إنشاء تذكرة دعم فني أو بلاغ عطل": ["Créer un ticket de support ou signaler un incident", "Create a support ticket or report an issue"],
  "تعديل بيانات التذكرة": ["Modifier les informations du ticket", "Edit Ticket Details"],
  "تحديث وصف وتفاصيل المشكلة": ["Mettre à jour la description et les détails du problème", "Update the issue description and details"],
  "حذف التذاكر التقنية": ["Supprimer les tickets techniques", "Delete Technical Tickets"],
  "مسح سجل التذكرة أو البلاغ نهائياً": ["Supprimer définitivement le ticket ou signalement", "Permanently delete the ticket or report"],
  "تغيير حالة التذكرة": ["Modifier le statut du ticket", "Change Ticket Status"],
  "تحديث حالة المشكلة (مفتوح، قيد المعالجة، محلول، مغلق)": ["Mettre à jour le statut du problème (ouvert, en cours, résolu, fermé)", "Update issue status (open, in progress, resolved, closed)"],
  "تعديل أولوية المشكلة": ["Modifier la priorité du problème", "Change Issue Priority"],
  "تحديد درجة الإلحاح (عاجل، عالية، متوسطة، منخفضة)": ["Définir le niveau d'urgence (urgent, élevé, moyen, faible)", "Set urgency (urgent, high, medium, low)"],
  "تصنيف نوع العطل": ["Classer le type d'incident", "Classify Issue Type"],
  "تحديد نوع المشكلة (تقني، أداء، خطأ مستخدم...)": ["Définir le type de problème (technique, performance, erreur utilisateur...)", "Set issue type (technical, performance, user error...)"],
  "إضافة ملاحظات وحلول تقنية": ["Ajouter des notes et solutions techniques", "Add Technical Notes and Solutions"],
  "تدوين الحلول التقنية والملاحظات التشخيصية": ["Consigner les solutions techniques et notes de diagnostic", "Record technical solutions and diagnostic notes"],
  "حل وإصلاح المشكلة": ["Résoudre et corriger le problème", "Resolve and Fix Issue"],
  "تأكيد إصلاح العطل البرمجي": ["Confirmer la correction de l'incident logiciel", "Confirm the software issue is fixed"],
  "إعادة فتح المشكلة": ["Rouvrir le problème", "Reopen Issue"],
  "إعادة تنشيط تذكرة في حال تكرار العطل": ["Réactiver un ticket si le problème réapparaît", "Reopen a ticket if the issue recurs"],
  "الإغلاق النهائي للتذكرة": ["Clôturer définitivement le ticket", "Permanently Close Ticket"],
  "إغلاق وأرشفة البلاغ بعد التحقق": ["Clôturer et archiver le signalement après vérification", "Close and archive the report after verification"],
  "الميزات والمتطلبات (Features & Requirements)": ["Fonctionnalités et exigences", "Features and Requirements"],
  "عرض طلبات الميزات والمتطلبات": ["Consulter les demandes de fonctionnalités et exigences", "View Feature and Requirement Requests"],
  "استعراض مقترحات تطوير النظام": ["Consulter les propositions d'amélioration du système", "Review system improvement proposals"],
  "تسجيل ميزة/متطلب جديد": ["Enregistrer une fonctionnalité ou exigence", "Register a New Feature or Requirement"],
  "إضافة طلب تطوير ميزة جديدة من العميل": ["Ajouter une demande client pour une nouvelle fonctionnalité", "Add a client request for a new feature"],
  "تعديل المتطلب والمواصفات": ["Modifier l'exigence et ses spécifications", "Edit Requirement and Specifications"],
  "تحديث مواصفات الميزة المطلوبة": ["Mettre à jour les spécifications de la fonctionnalité demandée", "Update requested feature specifications"],
  "حذف متطلبات التطوير": ["Supprimer les exigences de développement", "Delete Development Requirements"],
  "إلغاء وحذف طلب الميزة نهائياً": ["Annuler et supprimer définitivement la demande de fonctionnalité", "Cancel and permanently delete the feature request"],
  "تحديث مسار تنفيذ الميزة": ["Mettre à jour l'avancement de la fonctionnalité", "Update Feature Implementation Progress"],
  "تغيير مسار التنفيذ (مقترح، قيد الدراسة، مخطط، منفذ)": ["Modifier l'avancement (proposé, à l'étude, planifié, réalisé)", "Change progress (proposed, under review, planned, implemented)"],
  "إضافة ملاحظات تحليلية للميزة": ["Ajouter des notes d'analyse à la fonctionnalité", "Add Feature Analysis Notes"],
  "تدوين ملاحظات تحليل الجدوى والتنفيذ": ["Consigner les notes d'analyse de faisabilité et de mise en œuvre", "Record feasibility and implementation analysis notes"],
  "سجلات التواصل (Contacts)": ["Historique des contacts", "Contact Records"],
  "عرض سجل الاتصالات والمواعيد": ["Consulter l'historique des appels et rendez-vous", "View Call and Appointment History"],
  "مراجعة المواعيد والاتصالات السابقة": ["Consulter les rendez-vous et contacts précédents", "Review previous appointments and contacts"],
  "تسجيل مكالمة أو زيارة": ["Enregistrer un appel ou une visite", "Log a Call or Visit"],
  "إضافة مدخل تواصل جديد مع التاريخ": ["Ajouter une nouvelle entrée de contact avec sa date", "Add a new contact entry with its date"],
  "تعديل مدخل التواصل": ["Modifier l'entrée de contact", "Edit Contact Entry"],
  "تعديل تفاصيل المكالمة أو الملاحظة": ["Modifier les détails de l'appel ou de la note", "Edit call or note details"],
  "حذف سجل تواصل": ["Supprimer l'entrée de contact", "Delete Contact Entry"],
  "مسح سجل مكالمة أو موعد": ["Supprimer l'historique d'un appel ou rendez-vous", "Delete a call or appointment record"],

  "المهام والمتابعات (Tasks & Follow-ups)": ["Tâches et suivis", "Tasks & Follow-ups"],
  "عرض المهام والمتابعات": ["Afficher les tâches et suivis", "View Tasks & Follow-ups"],
  "الاطلاع على المهام اليومية والمتأخرة وحالات المتابعة": ["Consulter les tâches quotidiennes, en retard et les statuts de suivi", "View daily, overdue tasks and follow-up status"],
  "إنشاء مهام متابعة جديدة": ["Créer de nouvelles tâches de suivi", "Create New Follow-up Tasks"],
  "إضافة مهام متابعة أو تحويل نتائج التواصل لمهام": ["Ajouter des tâches de suivi ou convertir les résultats de contact en tâches", "Add follow-up tasks or convert contact results into tasks"],
  "تعديل المهام وتحديث حالتها": ["Modifier les tâches et mettre à jour leur statut", "Edit Tasks & Update Status"],
  "تغيير حالة المهمة وتسجيل نتائج التنفيذ": ["Changer le statut de la tâche et enregistrer les résultats", "Change task status and log execution results"],
  "حذف المهام": ["Supprimer les tâches", "Delete Tasks"],
  "إلغاء وحذف مهام المتابعة": ["Annuler et supprimer les tâches de suivi", "Cancel and delete follow-up tasks"],
  "إسناد المهام للموظفين والأقسام": ["Assigner les tâches aux employés et départements", "Assign Tasks to Staff & Departments"],
  "تعيين المهام وتوزيعها بين الأقسام والموظفين": ["Assigner les tâches et les répartir entre départements et employés", "Assign tasks and distribute them among departments and staff"],

  "Backlog التطوير (Product Backlog)": ["Backlog de développement", "Product Backlog"],
  "عرض Backlog التطوير المركزي": ["Afficher le backlog de développement central", "View Central Product Backlog"],
  "الاطلاع على طلبات التطوير الموحدة وعدد العملاء المهتمين": ["Consulter les demandes de développement consolidées et le nombre de clients intéressés", "View consolidated feature requests and interested client counts"],
  "إنشاء عناصر Backlog موحدة": ["Créer des éléments de backlog consolidés", "Create Consolidated Backlog Items"],
  "تجميع وربط طلبات العملاء المتشابهة في عنصر تطوير واحد": ["Regrouper et lier les demandes similaires dans un seul élément", "Consolidate and link similar client requests into one item"],
  "تعديل أولوية ومسار Backlog": ["Modifier la priorité et la feuille de route du backlog", "Edit Backlog Priority & Roadmap"],
  "تحديث حالة التطوير والمطور المسؤول": ["Mettre à jour l'état de développement et le développeur assigné", "Update development status and assigned developer"],
  "حذف عناصر Backlog": ["Supprimer les éléments du backlog", "Delete Backlog Items"],
  "حذف عنصر من قائمة التطوير المركزية": ["Supprimer un élément de la liste centrale de développement", "Delete an item from the central product backlog"],

  "لوحة القيادة والتقارير (Dashboard & Reports)": ["Tableau de bord et rapports", "Dashboard and Reports"],
  "عرض لوحة القيادة والمؤشرات": ["Consulter le tableau de bord et les indicateurs", "View Dashboard and Metrics"],
  "الاطلاع على الإحصائيات والمؤشرات العامة": ["Consulter les statistiques et indicateurs généraux", "View general statistics and metrics"],
  "استعراض التقارير الإحصائية": ["Consulter les rapports statistiques", "View Statistical Reports"],
  "عرض تقارير التوزيع الجغرافي والولايات": ["Consulter les rapports de répartition géographique par wilaya", "View geographic and wilaya reports"],
  "تصدير التقارير الإحصائية": ["Exporter les rapports statistiques", "Export Statistical Reports"],
  "تصدير التقارير والرسوم البيانية": ["Exporter les rapports et graphiques", "Export reports and charts"],
  "التحليلات والذكاء الاصطناعي (Analytics & AI)": ["Analyses et intelligence artificielle", "Analytics and AI"],
  "استعراض التحليلات الذكية": ["Consulter les analyses intelligentes", "View Smart Analytics"],
  "عرض المؤشرات التحليلية المتقدمة": ["Consulter les indicateurs analytiques avancés", "View advanced analytics metrics"],
  "تحليل مخاطر انقطاع العملاء": ["Analyser le risque de perte de clients", "Analyze Customer Churn Risk"],
  "مراقبة تقييمات الصحة ومخاطر فقدان العملاء": ["Surveiller les scores de santé et le risque de perte de clients", "Monitor health scores and customer loss risk"],
  "رؤى المساعد الذكي (AI Copilot)": ["Analyses de l'assistant IA (AI Copilot)", "AI Copilot Insights"],
  "استخدام المساعد الصوتي والتحليلي الذكي": ["Utiliser l'assistant vocal et analytique intelligent", "Use the voice and analytics assistant"],
  "البحث والفلاتر (Search & Filters)": ["Recherche et filtres", "Search and Filters"],
  "البحث الشامل في النظام": ["Recherche globale dans le système", "Global System Search"],
  "البحث السريع في كافة البيانات": ["Rechercher rapidement dans toutes les données", "Search all data quickly"],
  "البحث في سجلات العملاء": ["Rechercher dans les dossiers clients", "Search Client Records"],
  "البحث المتخصص حسب النشاط والاسم": ["Rechercher par activité et nom", "Search by activity and name"],
  "استخدام الفلاتر المتقدمة": ["Utiliser les filtres avancés", "Use Advanced Filters"],
  "تطبيق معايير التصفية المتعددة والمركبة": ["Appliquer plusieurs critères de filtrage combinés", "Apply multiple combined filter criteria"],
  "التصفية الجغرافية بالولايات": ["Filtrer géographiquement par wilaya", "Filter Geographically by Wilaya"],
  "فرز العملاء جغرافياً حسب الولاية والبلدية": ["Trier les clients par wilaya et commune", "Sort clients by wilaya and municipality"],
  "التصفية حسب البرامج": ["Filtrer par logiciel", "Filter by Program"],
  "فرز العملاء حسب نوع البرنامج المرخص": ["Trier les clients selon le type de logiciel sous licence", "Sort clients by licensed program type"],
  "النسخ الاحتياطي والأرشيف (Backups)": ["Sauvegardes et archives", "Backups and Archive"],
  "عرض النسخ الاحتياطية وسجلات الأمان": ["Consulter les sauvegardes et journaux de sécurité", "View Backups and Security Logs"],
  "الاطلاع على قائمة النسخ وسجلات التدقيق": ["Consulter la liste des sauvegardes et les journaux d'audit", "View the backup list and audit logs"],
  "إنشاء نسخ احتياطية يدوية": ["Créer des sauvegardes manuelles", "Create Manual Backups"],
  "أخذ لقطة فورية لقاعدة البيانات": ["Créer un instantané de la base de données", "Take an immediate database snapshot"],
  "تحميل ملفات النسخ الاحتياطي": ["Télécharger les fichiers de sauvegarde", "Download Backup Files"],
  "تنزيل ملف .dum أو .json محلياً": ["Télécharger localement un fichier .dum ou .json", "Download a .dum or .json file locally"],
  "استرجاع واستيراد البيانات": ["Restaurer et importer les données", "Restore and Import Data"],
  "استعادة بيانات من نسخة سابقة": ["Restaurer les données d'une sauvegarde précédente", "Restore data from a previous backup"],
  "حذف النسخ الاحتياطية": ["Supprimer les sauvegardes", "Delete Backups"],
  "تنظيف ومسح النسخ القديمة": ["Nettoyer et supprimer les anciennes sauvegardes", "Clean up and delete old backups"],
  "المستخدمون والموظفون (Users & Staff)": ["Utilisateurs et employés", "Users and Staff"],
  "عرض دليل الموظفين والمستخدمين": ["Consulter le répertoire des employés et utilisateurs", "View Employee and User Directory"],
  "الاطلاع على فريق العمل والمناصب": ["Consulter l'équipe et les postes", "View the team and positions"],
  "إضافة موظف/مستخدم جديد": ["Ajouter un employé ou utilisateur", "Add an Employee or User"],
  "تسجيل حساب مستخدم جديد": ["Enregistrer un nouveau compte utilisateur", "Register a new user account"],
  "تعديل بيانات الموظفين والمناصب": ["Modifier les informations et postes des employés", "Edit Employee Details and Positions"],
  "تحديث المنصب والمسمى والمسؤول المباشر": ["Mettre à jour le poste, l'intitulé et le responsable direct", "Update position, job title, and direct manager"],
  "تعطيل وتنشيط الحسابات": ["Désactiver et activer les comptes", "Disable and Enable Accounts"],
  "إيقاف حساب موظف مؤقتاً أو إعادة تنشيطه": ["Suspendre temporairement ou réactiver un compte employé", "Temporarily suspend or reactivate an employee account"],
  "حذف حساب مستخدم (يتطلب كلمة سر المسؤول)": ["Supprimer un compte utilisateur (mot de passe administrateur requis)", "Delete User Account (Administrator Password Required)"],
  "مسح حساب موظف نهائياً مع التحقق الإلزامي من كلمة مرور المسؤول العام (Gérant)": ["Supprimer définitivement un compte employé après vérification obligatoire du mot de passe du gérant", "Permanently delete an employee account after verifying the administrator's password"],
  "الأقسام والهيكلة (Departments)": ["Départements et structure", "Departments and Structure"],
  "استعراض هيكل الأقسام الأربعة": ["Consulter la structure des quatre départements", "View the Four-Department Structure"],
  "الاطلاع على اختصاصات ومهام الأقسام": ["Consulter les fonctions et tâches des départements", "View department responsibilities and tasks"],
  "إضافة قسم جديد": ["Ajouter un département", "Add a Department"],
  "استحداث قسم إداري جديد": ["Créer un nouveau département administratif", "Create a new administrative department"],
  "تعديل مهام واختصاصات القسم": ["Modifier les tâches et fonctions du département", "Edit Department Tasks and Responsibilities"],
  "تحديث المسؤوليات وتفاصيل القسم": ["Mettre à jour les responsabilités et détails du département", "Update department responsibilities and details"],
  "حذف الأقسام": ["Supprimer les départements", "Delete Departments"],
  "حذف قسم إداري": ["Supprimer un département administratif", "Delete an administrative department"],
  "الصلاحيات والنظام (Permissions & Settings)": ["Autorisations et paramètres", "Permissions and Settings"],
  "عرض مصفوفة الصلاحيات (60+)": ["Consulter la matrice des autorisations (60+)", "View Permission Matrix (60+)"],
  "الاطلاع على تفاصيل مصفوفة الصلاحيات الممنوحة": ["Consulter le détail des autorisations accordées", "View granted permission matrix details"],
  "منح الصلاحيات للموظفين": ["Accorder des autorisations aux employés", "Grant Permissions to Employees"],
  "تفعيل صلاحيات إضافية للموظف": ["Activer des autorisations supplémentaires pour l'employé", "Enable additional employee permissions"],
  "سحب الصلاحيات من الموظفين": ["Retirer des autorisations aux employés", "Revoke Employee Permissions"],
  "تعطيل صلاحيات معينة لموظف": ["Désactiver certaines autorisations d'un employé", "Disable specific employee permissions"],
  "عرض إعدادات النظام": ["Consulter les paramètres système", "View System Settings"],
  "استعراض تفضيلات النظام واللغات": ["Consulter les préférences et langues du système", "View system preferences and languages"],
  "تعديل وضبط النظام": ["Modifier et configurer le système", "Edit and Configure System"],
  "تعديل الإعدادات العامة للنظام": ["Modifier les paramètres généraux du système", "Edit general system settings"],
  "الحساب والجلسات (Account & Sessions)": ["Compte et sessions", "Account and Sessions"],
  "عرض الملف الشخصي": ["Consulter le profil", "View Profile"],
  "الاطلاع على بيانات الجلسة النشطة": ["Consulter les informations de la session active", "View active session details"],
  "تغيير كلمة المرور الشخصية": ["Modifier le mot de passe personnel", "Change Personal Password"],
  "تحديث كلمة المرور الشخصية للمستخدم": ["Mettre à jour le mot de passe personnel de l'utilisateur", "Update the user's personal password"],
  "إدارة الجلسات وتبديل المستخدمين": ["Gérer les sessions et changer d'utilisateur", "Manage Sessions and Switch Users"],
  "التحكم في تسجيلات الدخول وبوابة التبديل": ["Gérer les connexions et le portail de changement d'utilisateur", "Manage sign-ins and the user-switching portal"],

  // Cosmetics & Beauty Activity and Sub-activities
  "منتوجات التجميل والكوسميتيك": ["Cosmétiques et produits de beauté", "Cosmetics & Beauty Products"],
  "محل مستحضرات تجميل وكوسميتيك": ["Magasin de cosmétiques et beauté", "Cosmetics and beauty shop"],
  "عطور وكوسميتيك بالجملة": ["Parfums et cosmétiques en gros", "Wholesale perfumes and cosmetics"],
  "توزيع منتجات العناية والتجميل": ["Distribution de produits de soin et beauté", "Distribution of care and beauty products"],
  "صالون حلاقة وتجميل": ["Salon de coiffure et d'esthétique", "Hair and beauty salon"],
  "شبه صيدلاني وكوسميتيك": ["Parapharmacie et cosmétique", "Parapharmacy and cosmetics"],
  "أخرى (كوسميتيك وتجميل)": ["Autres (cosmétiques & beauté)", "Other (cosmetics & beauty)"],
  "منتوجات التجميل والكوسميتيك بالجملة": ["Cosmétiques et produits de beauté en gros", "Wholesale cosmetics & beauty products"],
  "منتوجات التجميل والكوسميتيك بالتجزئة": ["Cosmétiques et produits de beauté au détail", "Retail cosmetics & beauty products"],
  "عطور ومستحضرات تجميل وكوسميتيك بالتجزئة": ["Cosmétiques et produits de beauté au détail", "Retail cosmetics & beauty products"],
  "عطور ومستحضرات تجميل وكوسميتيك بالجملة": ["Cosmétiques et produits de beauté en gros", "Wholesale cosmetics & beauty products"],
  "عطور وتجميل": ["Parfumerie et produits de beauté", "Perfumes & cosmetics"],

  // Versions
  "v15": ["v15", "v15"],
  "v16": ["v16", "v16"],
  "v18": ["v18", "v18"],
  "R+": ["R+", "R+"],
  "arabe": ["Arabe", "Arabic"],
  "V27": ["V27", "V27"],
  "V26": ["V26", "V26"],
  "V24": ["V24", "V24"],
  "V23": ["V23", "V23"],
  "V21": ["V21", "V21"],

  // Optional Commune and Form Helpers
  "اختر البلدية (اختياري)": ["Sélectionner la commune (facultatif)", "Select commune (optional)"],
  "البلدية": ["Commune", "Municipality / Commune"],
  "اختياري": ["facultatif", "optional"],
  "الولاية": ["Wilaya", "Wilaya"],
  "اختر الولاية": ["Sélectionner la wilaya", "Select wilaya"],
  "اختر البلدية": ["Sélectionner la commune", "Select commune"],
  "اختر النشاط": ["Sélectionner l'activité", "Select activity"],
  "اختر التخصص": ["Sélectionner la spécialité", "Select specialty"],

  // Licenses Explorer & Comparative Metrics
  "مستكشف التراخيص والبرامج حسب الإصدار والمنصة": ["Explorateur de licences et logiciels par version et plateforme", "Licenses & Software Explorer by Version & Platform"],
  "استعراض تفصيلي ومقارنة حية لتراخيص العملاء والمنصات (Desktop · Mobile · Web) والإصدارات في الـ CRM": ["Aperçu détaillé et comparaison en direct des licences clients et des plateformes (Desktop, Mobile, Web) et des versions dans le CRM", "Detailed overview and live comparison of client licenses and platforms (Desktop, Mobile, Web) and versions in CRM"],
  "كافة المنصات (الكل)": ["Toutes les plateformes", "All Platforms"],
  "برامج Desktop": ["Logiciels Desktop", "Desktop Software"],
  "تطبيقات Mobile": ["Applications Mobile", "Mobile Applications"],
  "منظومة Web": ["Système Web", "Web System"],
  "إجمالي التراخيص": ["Total licences", "Total Licenses"],
  "إجمالي الأجهزة": ["Total appareils", "Total Devices"],
  "استكشاف تراخيص وتوزيع المنصات": ["Explorateur de licences et plateformes", "Licenses & Platforms Explorer"],
  "مقارنة حية ودقيقة بين منصات Desktop و Mobile و Web وتفاصيل التراخيص حسب الإصدار والولاية.": ["Comparaison précise en temps réel entre Desktop, Mobile et Web avec licences par version et wilaya.", "Real-time comparison between Desktop, Mobile, and Web with licenses by version and wilaya."],
  "منصة Desktop": ["Plateforme Desktop", "Desktop Platform"],
  "منصة Mobile": ["Plateforme Mobile", "Mobile Platform"],
  "منصة Web": ["Plateforme Web", "Web Platform"],
  "المنصة الرائدة": ["Plateforme dominante", "Leading Platform"],
  "المتصدر": ["Leader", "Leader"],
  "👑 المتصدر": ["👑 Leader", "👑 Leader"],
  "اضغط لعرض تراخيص": ["Afficher les licences pour", "Show licenses for"],
  "فقط": ["uniquement", "only"],
  "عرض تفاصيل تراخيص": ["Afficher les détails des licences", "View license details for"],
  "عرض الجدول المفصل": ["Vue tableau détaillée", "Detailed Table View"],
  "عرض البطاقات المجمعة": ["Vue cartes groupées", "Grouped Cards View"],
  "تصفية المنصة:": ["Filtrer par plateforme :", "Filter by platform:"],
  "تصفية الإصدار:": ["Filtrer par version :", "Filter by version:"],
  "جميع الإصدارات": ["Toutes les versions", "All versions"],
  "ابحث: اسم العميل، الشركة، الولاية، أو الإصدار...": ["Rechercher : client, entreprise, wilaya ou version...", "Search: client, company, wilaya, or version..."],
  "العميل والمؤسسة": ["Client et Entreprise", "Client and Company"],
  "الولاية والهاتف": ["Wilaya et Téléphone", "Wilaya and Phone"],
  "البرنامج والنوع": ["Logiciel et Type", "Program and Type"],
  "حالة الترخيص": ["Statut de la licence", "License Status"],
  "إجراء": ["Action", "Action"],
  "عرض ↗": ["Voir ↗", "View ↗"],
  "عرض العميل ↗": ["Voir fiche client ↗", "View Client ↗"],
  "بدء التثبيت": ["Installation", "Installation Start"],
  "لا توجد تراخيص أو برامج مطابقة لخيارات الفلترة الحالية": ["Aucune licence ne correspond aux filtres actuels", "No licenses match the current filters"],
  "يرجى تغيير المنصة أو الإصدار أو مسح نص البحث": ["Veuillez modifier la plateforme, la version ou effacer la recherche", "Please change the platform, version, or clear the search query"],
  "إعادة تعيين الفلاتر": ["Réinitialiser les filtres", "Reset filters"],
  "تصدير التراخيص إلى ملف CSV": ["Exporter les licences en CSV", "Export licenses to CSV"],
  "عرض جدول تفصيلي منظم": ["Afficher un tableau détaillé", "Show detailed organized table"],
  "عرض بطاقات رحبة": ["Afficher des cartes spacieuses", "Show spacious cards"],
  "جدول": ["Tableau", "Table"],
  "بطاقات": ["Cartes", "Cards"],
  "يتم عرض": ["Affichage de", "Showing"],
  "ترخيصًا مسجلًا": ["licence(s) enregistrée(s)", "registered license(s)"],
  "مقارنة منصات التشغيل": ["Comparaison des plateformes", "Operating Platforms Comparison"],
  "ينتهي قريباً": ["Expire bientôt", "Expiring Soon"],
  "اضغط على أي منصة لعرض تراخيصها فقط": ["Cliquez sur une plateforme pour afficher ses licences uniquement", "Click any platform to view its licenses only"],
  "اضغط لفتح بطاقة العميل وإدارة برامجه وتراخيصه": ["Cliquez pour ouvrir la fiche client et gérer ses licences", "Click to open client profile and manage licenses"],
  "فتح بطاقة العميل": ["Ouvrir la fiche client", "Open client profile"],
  "مسح البحث": ["Effacer la recherche", "Clear search"],
  "بدون إصدار": ["Sans version", "No version"],
  "تطبيق لوحة القيادة (Tableau de bord)": ["Application Tableau de bord", "Dashboard Application"],
  "تطبيق VDD (Vendeur Distributeur)": ["Application VDD (Vendeur Distributeur)", "VDD App (Distributor Seller)"],
  "تطبيق التاجر (Commerçant)": ["Application Commerçant", "Merchant App"],
  "تجاري (Commercial)": ["Commercial", "Commercial"],
  "إنتاجي (Production)": ["Production", "Production"],
  "توزيع (Distribution)": ["Distribution", "Distribution"],
  "اختر الإصدار": ["Sélectionner la version", "Select version"],
  "إصدار البرنامج": ["Version du logiciel", "Software Version"],
  "المنصة": ["Plateforme", "Platform"],
  "تسجيل تحديث برنامج": ["Enregistrer une mise à jour", "Log Program Update"],
  "تسجيل تحديث ومزامنة إصدار برنامج": ["Enregistrer et synchroniser la version", "Log & Sync Software Version"],
  "تحديث الإصدار": ["Mettre à jour la version", "Update Version"],
  "مزامنة إصدار برنامج": ["Synchronisation de version", "Software Version Sync"],
  "مزامنة إصدار": ["Sync version", "Version Sync"],
  "سجل تحديثات الإصدارات": ["Historique des mises à jour de version", "Version Update History"],
  "آخر تحديث إصدار": ["Dernière mise à jour", "Last Version Update"],
  "البرنامج المستهدف للتحديث": ["Logiciel concerné", "Target Software"],
  "الإصدار الجديد المعتمد": ["Nouvelle version adoptée", "Target Version"],
  "اختر الإصدار الذي تم التحديث إليه...": ["Sélectionner la version installée...", "Select updated version..."],
  "نطاق المزامنة التلقائية لهذا البرنامج": ["Portée de la synchronisation automatique", "Automatic Synchronization Scope"],
  "سيتم اعتماد الإصدار الذي تختاره يدوياً": ["La version sélectionnée sera appliquée", "Selected version will be applied"],
  "يشمل جميع الأجهزة المرتبطة بـ": ["Inclut tous les appareils associés à", "Applies to all client devices linked to"],
  "لدى هذا العميل فقط": ["pour ce client uniquement", "for this client only"],
  "برامج أخرى ستبقى كما هي": ["autre(s) logiciel(s) resteront inchangés", "other software record(s) untouched"],
  "تاريخ التحديث": ["Date de mise à jour", "Update Date"],
  "ملاحظات التحديث": ["Notes de mise à jour", "Update Notes"],
  "مثال: تحديث ميداني على الخادم ومحطات العمل": ["Ex : mise à jour sur serveur et postes", "e.g. Server and workstation rollout"],
  "تأكيد ومزامنة الإصدار": ["Confirmer et synchroniser", "Confirm & Sync Version"],
  "الأجهزة المحدَّثة": ["Appareils mis à jour", "Updated Devices"],
  "السجلات": ["Enregistrements", "Records"],
  "سجلات": ["enregistrements", "records"],
  "أجهزة": ["appareils", "devices"],
  "لم يُحدد بعد": ["Non sélectionné", "Not selected yet"],
  "توزيع الإصدارات المعتمدة": ["Répartition par version", "Version Distribution"],
  "عرض التراخيص على الإصدار": ["Afficher les licences sur la version", "View licenses on version"],
  "لا توجد إصدارات مسجلة بعد": ["Aucune version enregistrée", "No versions recorded yet"],
  "تمت مزامنة الإصدار": ["Version synchronisée", "Synchronized version"],
  "الرجاء اختيار البرنامج الذي تم تحديثه *": ["Veuillez choisir le logiciel mis à jour *", "Please select the target software *"],
  "الرجاء اختيار الإصدار الذي تم تحديث العميل إليه *": ["Veuillez choisir la nouvelle version installée *", "Please select the updated software version *"],
  "لا توجد برامج قابلة لتحديث الإصدار لدى هذا العميل.": ["Aucun logiciel avec gestion de version pour ce client.", "No versionable software found for this client."],

  // Confirmed / Non-confirmed Client Status & Cleanup Classification
  "مؤكد": ["Confirmé", "Confirmed"],
  "غير مؤكد": ["Non confirmé", "Unconfirmed"],
  "عملاء مؤكدون": ["Clients confirmés", "Confirmed Clients"],
  "عملاء غير مؤكدين": ["Clients non confirmés", "Unconfirmed Clients"],
  "عميل مؤكد": ["client confirmé", "confirmed client"],
  "عميل غير مؤكد": ["client non confirmé", "unconfirmed client"],
  "بدون برامج": ["Sans logiciels", "No Software"],
  "تصفية وتصنيف الزبائن": ["Filtrer & classer les clients", "Filter & Classify Clients"],
  "تصفية وتصنيف": ["Classer les clients", "Classify Clients"],
  "تأكيد العميل": ["Confirmer le client", "Confirm Client"],
  "تحويل لغير مؤكد": ["Passer en non confirmé", "Mark Unconfirmed"],
  "النصيحة التلقائية: المتوازن": ["Recommandé : Équilibré", "Recommended: Balanced"],
  "الوضع المتوازن": ["Mode équilibré", "Balanced Mode"],
  "الوضع الصارم": ["Mode strict", "Strict Mode"],
  "تطبيق التصنيف على قاعدة البيانات": ["Appliquer le classement à la base", "Apply Classification to Database"],
  "تم تأكيد العميل وحفظ الحالة في السحابة.": ["Client confirmé et enregistré dans le cloud.", "Client confirmed and saved to cloud."],
  "تم تحويل العميل إلى غير مؤكد وحفظ الحالة في السحابة.": ["Client passé en non confirmé et enregistré.", "Client marked unconfirmed and saved."],
  "حالة التأكيد (مؤكد / غير مؤكد)": ["Statut de confirmation (Confirmé / Non confirmé)", "Confirmation Status (Confirmed / Unconfirmed)"],
  "بدون برامج أو تواصل": ["Sans logiciels ni contact", "No software or contact"],
  "حالات قديمة تحتاج تصفية": ["Anciens statuts à classer", "Legacy statuses to classify"],
  "سيتم تحديث": ["Seront mis à jour", "Will update"],
  "عميل بنجاح": ["client(s) avec succès", "client(s) successfully"],
  "حذف العملاء المتوقفين / غير المؤكدين": ["Supprimer les clients inactifs / non confirmés", "Delete Inactive / Unconfirmed Clients"],
  "عملاء غير مؤكدين أو متوقفين ولم يتم التواصل معهم منذ مدة": ["Clients non confirmés ou inactifs sans contact récent", "Unconfirmed or inactive clients without recent contact"],
  "تصنيف تلقائي مقترح": ["Classification automatique suggérée", "Suggested Automatic Classification"],
  "عميل بحاجة للتحديث": ["client(s) à mettre à jour", "client(s) to update"],
  "المتوازن (أي برنامج أو تواصل أو سجل = مؤكد)": ["Équilibré (tout logiciel, contact ou suivi = Confirmé)", "Balanced (any software, contact or record = Confirmed)"],
  "الصارم (يجب توفر برنامج وتواصل أو سجل لتأكيد العميل)": ["Strict (logiciel et contact ou suivi requis pour confirmer)", "Strict (software and contact or record required to confirm)"],
  "حالات قديمة": ["Anciens statuts", "Legacy statuses"],
  "تصنيف تلقائي للزبائن بين مؤكد وغير مؤكد مع حفظ نسخة احتياطية قبل التحديث": ["Classement automatique Confirmé / Non confirmé avec sauvegarde préalable", "Automatic Confirmed / Unconfirmed classification with snapshot backup"],
  "الحالي": ["Actuel", "Current"],
  "اختر قاعدة التصنيف:": ["Choisissez la règle de classement :", "Choose classification rule:"],
  "نتيجة المعاينة قبل التطبيق:": ["Aperçu avant application :", "Pre-apply preview:"],
  "سيتم تعديل": ["À modifier", "Will modify"],
  "سيتم تحويل إلى مؤكد": ["Passeront en Confirmé", "Will convert to Confirmed"],
  "سيتم تحويل إلى غير مؤكد": ["Passeront en Non confirmé", "Will convert to Unconfirmed"],
  "البرامج والتواصل": ["Logiciels & contacts", "Software & contacts"],
  "سجلات": ["enregistrements", "records"],
  "الحالة الحالية": ["Statut actuel", "Current status"],
  "الحالة الجديدة": ["Nouveau statut", "New status"],
  "عميل آخر مشمول بالتصنيف": ["autre(s) client(s) inclus", "more client(s) included"],
  "جميع العملاء مصنفون بالفعل وفق القاعدة المختارة.": ["Tous les clients sont déjà classés selon cette règle.", "All clients are already classified under this rule."],
  "جاري تطبيق التصنيف...": ["Application du classement...", "Applying classification..."],
  "اختياري لغير المؤكد": ["Optionnel si non confirmé", "Optional if unconfirmed"],
  "توزيع الحالة": ["Répartition des statuts", "Status distribution"],
  "تم تصنيف وتحديث": ["Classé et mis à jour", "Classified and updated"],

  // Weekly Client Activity Summary Report
  "تقرير النشاط الأسبوعي للعملاء": ["Rapport hebdomadaire d'activité clients", "Weekly Client Activity Report"],
  "تقرير النشاط الشهري للعملاء": ["Rapport mensuel d'activité clients", "Monthly Client Activity Report"],
  "تقرير النشاط السنوي للعملاء": ["Rapport annuel d'activité clients", "Yearly Client Activity Report"],
  "تقرير محفوظ من Firestore": ["Rapport enregistré depuis Firestore", "Saved Firestore Report"],
  "تزامن مباشر مع Firestore": ["Synchronisation en direct avec Firestore", "Live Firestore Sync"],
  "تزامن تلقائي مباشر مع CRM و Firestore": ["Synchronisation auto en temps réel avec le CRM et Firestore", "Real-time auto-sync with CRM & Firestore"],
  "جاري التزامن التلقائي مع Firestore...": ["Synchronisation auto vers Firestore...", "Auto-syncing to Firestore..."],
  "جاري إعادة المزامنة التلقائية مع السحابة...": ["Reconnexion et synchronisation auto avec le cloud...", "Auto-reconnecting and syncing with Cloud..."],
  "تزامن محلي (بانتظار الإنترنت)": ["Synchronisation locale (hors ligne)", "Local sync (offline)"],
  "وضع القراءة المؤقت": ["Mode lecture en cache", "Cached read mode"],
  "العودة للتزامن المباشر": ["Revenir au temps réel", "Return to Live Sync"],
  "التزامن المباشر": ["Temps réel", "Live Sync"],
  "نوع التقرير": ["Type de rapport", "Report Type"],
  "أسبوعي": ["Hebdomadaire", "Weekly"],
  "شهري": ["Mensuel", "Monthly"],
  "سنوي": ["Annuel", "Yearly"],
  "اختيار الفترة": ["Sélectionner la période", "Select Period"],
  "اختيار الأسبوع": ["Sélectionner la semaine", "Select Week"],
  "هذا الأسبوع": ["Cette semaine", "This Week"],
  "الأسبوع الماضي": ["La semaine dernière", "Last Week"],
  "قبل أسبوعين": ["Il y a 2 semaines", "2 Weeks Ago"],
  "قبل 3 أسابيع": ["Il y a 3 semaines", "3 Weeks Ago"],
  "هذا الشهر": ["Ce mois-ci", "This Month"],
  "الشهر الماضي": ["Le mois dernier", "Last Month"],
  "قبل شهرين": ["Il y a 2 mois", "2 Months Ago"],
  "قبل 3 أشهر": ["Il y a 3 mois", "3 Months Ago"],
  "قبل 6 أشهر": ["Il y a 6 mois", "6 Months Ago"],
  "هذه السنة": ["Cette année", "This Year"],
  "السنة الماضية": ["L'année dernière", "Last Year"],
  "قبل سنتين": ["Il y a 2 ans", "2 Years Ago"],
  "قبل 3 سنوات": ["Il y a 3 ans", "3 Years Ago"],
  "التقارير المحفوظة في Firestore": ["Rapports Firestore enregistrés", "Saved Firestore Reports"],
  "التقارير المحفوظة": ["Rapports enregistrés", "Saved Reports"],
  "توليد من Firestore": ["Générer depuis Firestore", "Generate from Firestore"],
  "جاري التوليد من Firestore...": ["Génération depuis Firestore...", "Generating from Firestore..."],
  "نسخ الملخص": ["Copier le résumé", "Copy Summary"],
  "إعادة المحاولة": ["Réessayer", "Retry"],
  "العملاء النشطون": ["Clients actifs", "Active Clients"],
  "إجمالي الأنشطة": ["Total des activités", "Total Activities"],
  "المكالمات والمتابعة": ["Appels et suivis", "Calls & Follow-ups"],
  "البرامج والأجهزة": ["Logiciels et appareils", "Software & Devices"],
  "التذاكر والميزات": ["Tickets et fonctionnalités", "Tickets & Features"],
  "مفتوحة / محلولة": ["ouverts / résolus", "opened / resolved"],
  "ترقية": ["mise à niveau", "upgrade"],
  "عن الأسبوع السابق": ["par rapport à la semaine précédente", "vs. previous week"],
  "عن الشهر السابق": ["par rapport au mois précédent", "vs. previous month"],
  "عن السنة السابقة": ["par rapport à l'année précédente", "vs. previous year"],
  "جديد هذا الأسبوع": ["nouveau cette semaine", "new this week"],
  "جديد هذا الشهر": ["nouveau ce mois-ci", "new this month"],
  "جديد هذه السنة": ["nouveau cette année", "new this year"],
  "التوزيع اليومي للنشاط (الأحد – السبت)": ["Répartition quotidienne (Dimanche – Samedi)", "Daily Activity Distribution (Sun – Sat)"],
  "التوزيع الأسبوعي للنشاط خلال الشهر": ["Répartition hebdomadaire du mois", "Weekly Breakdown This Month"],
  "التوزيع الشهري للنشاط خلال السنة": ["Répartition mensuelle de l'année", "Monthly Breakdown This Year"],
  "التوزيع الزمني للنشاط": ["Répartition temporelle de l'activité", "Timeline Activity Distribution"],
  "التوزيع اليومي للنشاط": ["Répartition quotidienne d'activité", "Daily Activity Distribution"],
  "أبرز خلاصات الأسبوع": ["Points clés de la semaine", "Weekly Key Highlights"],
  "أبرز خلاصات الشهر": ["Points clés du mois", "Monthly Key Highlights"],
  "أبرز خلاصات السنة": ["Points clés de l'année", "Yearly Key Highlights"],
  "مساهمة فريق العمل": ["Contribution de l'équipe", "Team Contribution"],
  "أكثر العملاء نشاطاً خلال الأسبوع": ["Clients les plus actifs de la semaine", "Most Active Clients This Week"],
  "أكثر العملاء نشاطاً خلال الشهر": ["Clients les plus actifs du mois", "Most Active Clients This Month"],
  "أكثر العملاء نشاطاً خلال السنة": ["Clients les plus actifs de l'année", "Most Active Clients This Year"],
  "لا توجد أنشطة مسجلة للعملاء خلال هذا الأسبوع.": ["Aucune activité client enregistrée pour cette semaine.", "No client activity recorded for this week."],
  "لا توجد أنشطة مسجلة للعملاء خلال هذا الشهر.": ["Aucune activité client enregistrée pour ce mois.", "No client activity recorded for this month."],
  "لا توجد أنشطة مسجلة للعملاء خلال هذه السنة.": ["Aucune activité client enregistrée pour cette année.", "No client activity recorded for this year."],
  "عرض الأسبوع الماضي": ["Afficher la semaine dernière", "View Last Week"],
  "عرض الشهر الماضي": ["Afficher le mois dernier", "View Last Month"],
  "عرض السنة الماضية": ["Afficher l'année dernière", "View Last Year"],
  "الأسبوع 1": ["Sem. 1", "Wk 1"],
  "الأسبوع 2": ["Sem. 2", "Wk 2"],
  "الأسبوع 3": ["Sem. 3", "Wk 3"],
  "الأسبوع 4": ["Sem. 4", "Wk 4"],
  "الأسبوع 5": ["Sem. 5", "Wk 5"],
  "جانفي": ["Jan", "Jan"],
  "فيفري": ["Fév", "Feb"],
  "مارس": ["Mar", "Mar"],
  "أفريل": ["Avr", "Apr"],
  "ماي": ["Mai", "May"],
  "جوان": ["Juin", "Jun"],
  "جويلية": ["Juil", "Jul"],
  "أوت": ["Août", "Aug"],
  "سبتمبر": ["Sep", "Sep"],
  "أكتوبر": ["Oct", "Oct"],
  "نوفمبر": ["Nov", "Nov"],
  "ديسمبر": ["Déc", "Dec"],
  "تحديث من Firestore": ["Actualiser depuis Firestore", "Refresh from Firestore"],
  "تذاكر": ["tickets", "tickets"],
  "نشاط": ["activité(s)", "activity"],
  "تم توليد التقرير الأسبوعي من بيانات Firestore بنجاح": ["Rapport hebdomadaire généré avec succès depuis Firestore", "Weekly report generated from Firestore successfully"],
  "تم توليد التقرير الشهري من بيانات Firestore بنجاح": ["Rapport mensuel généré avec succès depuis Firestore", "Monthly report generated from Firestore successfully"],
  "تم توليد التقرير السنوي من بيانات Firestore بنجاح": ["Rapport annuel généré avec succès depuis Firestore", "Yearly report generated from Firestore successfully"],
  "تعذر جلب بيانات التقرير الأسبوعي من Firestore": ["Impossible de charger le rapport hebdomadaire depuis Firestore", "Unable to fetch weekly report data from Firestore"],
  "تعذر تحديث التقرير من Firestore، تم عرض أحدث البيانات المتاحة": ["Actualisation Firestore indisponible, affichage des dernières données disponibles", "Firestore refresh unavailable, showing latest available data"],
  "تم نسخ ملخص التقرير الأسبوعي": ["Résumé du rapport hebdomadaire copié", "Weekly report summary copied"],
  "تعذر نسخ الملخص تلقائياً، يمكنك تصديره كملف": ["Copie automatique impossible, vous pouvez exporter le fichier", "Automatic copy failed, you can export as a file"],
  "تم تصدير التقرير الأسبوعي بصيغة Markdown": ["Rapport hebdomadaire exporté en Markdown", "Weekly report exported as Markdown"],
  "تم تصدير التقرير الأسبوعي بصيغة CSV": ["Rapport hebdomadaire exporté en CSV", "Weekly report exported as CSV"],
  "ليس لديك صلاحية توليد التقارير الأسبوعية": ["Vous n'avez pas la permission de générer des rapports hebdomadaires", "You do not have permission to generate weekly reports"],
  "ليس لديك صلاحية توليد التقارير": ["Vous n'avez pas la permission de générer des rapports", "You do not have permission to generate reports"],

  // Right-Side CRM Sidebar & Navigation Shell
  "القائمة الرئيسية": ["Menu principal", "Main Menu"],
  "التقارير والأدوات": ["Rapports & Outils", "Reports & Tools"],
  "التقرير الأسبوعي": ["Rapport hebdomadaire", "Weekly Report"],
  "إدارة الصلاحيات": ["Gestion des accès", "Permissions"],
  "ملف العميل": ["Fiche client", "Client Profile"],
  "طي القائمة": ["Réduire le menu", "Collapse sidebar"],
  "توسيع القائمة": ["Développer le menu", "Expand sidebar"],
  "فتح القائمة": ["Ouvrir le menu", "Open menu"],
  "إغلاق القائمة": ["Fermer le menu", "Close menu"],
  "المدير العام": ["Directeur Général", "General Manager"],
  "موظف": ["Collaborateur", "Staff"],

  // Credits & Receivables Module
  "الكريدي والمستحقات": ["Crédits & Créances", "Credits & Receivables"],
  "إدارة الكريدي والمستحقات": ["Gestion des crédits & créances", "Credits & Receivables Management"],
  "إدارة الكريدي والمستحقات المالية مع الزبائن": ["Gestion des crédits et créances clients", "Client Credits & Receivables Management"],
  "تتبع الدفعات المعلقة عبر CCP والحساب البنكي وEspèces، مواعيد الوعد بالسداد، وتاريخ كل تحصيل لحظياً مع السحابة": ["Suivez les paiements en attente par CCP, banque ou espèces, les échéances promises et chaque encaissement en temps réel", "Track pending CCP, bank, and cash payments, due dates, and every collection synced live"],
  "تسجيل كريدي جديد": ["Nouveau crédit", "New Credit"],
  "تصدير CSV": ["Exporter CSV", "Export CSV"],
  "إجمالي المستحقات المفتوحة": ["Total des créances ouvertes", "Total Open Receivables"],
  "ملف مفتوح": ["dossier(s) ouvert(s)", "open item(s)"],
  "مستحقات متأخرة عن الموعد": ["Créances en retard", "Overdue Receivables"],
  "مستحق متأخر": ["en retard", "overdue"],
  "عرض المتأخرة": ["Voir les retards", "View overdue"],
  "مستحقة اليوم": ["Échéance aujourd'hui", "Due Today"],
  "موعد تحصيل اليوم": ["échéance aujourd'hui", "due today"],
  "المحصّل الفعلي ونسبة التحصيل": ["Montant encaissé & taux", "Collected & Rate"],
  "نسبة التحصيل:": ["Taux d'encaissement :", "Collection rate:"],
  "مفتوحة (غير مسددة)": ["Ouvertes (non soldées)", "Open (Unpaid)"],
  "متأخرة السداد": ["En retard", "Overdue"],
  "مدفوعة جزئياً": ["Partiellement payées", "Partially Paid"],
  "مسددة بالكامل": ["Soldées", "Fully Paid"],
  "ملغاة": ["Annulées", "Cancelled"],
  "كل الزبائن": ["Tous les clients", "All Clients"],
  "كل طرق الدفع": ["Tous les moyens", "All Payment Methods"],
  "CCP / بريدي موب": ["CCP / BaridiMob", "CCP / BaridiMob"],
  "حساب بنكي": ["Compte bancaire", "Bank Account"],
  "نقداً (Espèces)": ["Espèces", "Cash (Espèces)"],
  "شيك": ["Chèque", "Cheque"],
  "تحويل / أخرى": ["Virement / Autre", "Transfer / Other"],
  "ترتيب: الأشد استعجالاً وتأخراً": ["Trier : Urgence & Retard", "Sort: Urgency & Overdue"],
  "ترتيب: الأكبر مبلغاً متبقياً": ["Trier : Solde le plus élevé", "Sort: Highest Remaining"],
  "ترتيب: أحدث تاريخ خدمة": ["Trier : Service le plus récent", "Sort: Latest Service Date"],
  "ترتيب: اسم الزبون": ["Trier : Nom du client", "Sort: Client Name"],
  "تحصيل": ["Encaisser", "Collect"],
  "تحصيل دفعة": ["Encaisser un paiement", "Record Payment"],
  "تفاصيل وسجل الدفعات": ["Détails & historique", "Details & Payments"],
  "مهمة متابعة": ["Tâche de suivi", "Follow-up Task"],
  "الكريدي": ["Crédits", "Credits"],
  "كريدي متبقي": ["Crédit restant", "Credit Due"],
  "سجل الكريدي والمستحقات للزبون": ["Crédits et créances du client", "Client Credits & Receivables"],
  "تسجيل كريدي لهذا الزبون": ["Ajouter un crédit client", "Add Client Credit"],
  "غير مدفوع": ["Non payé", "Unpaid"],
  "مدفوع جزئياً": ["Partiellement payé", "Partially Paid"],
  "مسدد": ["Soldé", "Paid"],
  "مسدد بالكامل": ["Soldé", "Paid in Full"],
  "مستحق اليوم": ["Échéance aujourd'hui", "Due Today"],
  "ملغى": ["Annulé", "Cancelled"],
  "تسديد كامل المتبقي": ["Solder le reste", "Pay Full Remaining"],
  "تأكيد وتسجيل الكريدي": ["Confirmer et enregistrer", "Confirm & Save Credit"],
  "تأكيد وتحديث الرصيد": ["Confirmer l'encaissement", "Confirm Payment"],
  "متابعة الكريدي والمستحقات المالية": ["Suivi des crédits & créances", "Credits & Receivables Watch"],
  "إدارة الكريدي": ["Gérer les crédits", "Manage Credits"],
  "الكريدي والمستحقات المالية": ["Crédits et créances", "Credits & Receivables"],
  "الأداء الشهري: الكريدي المسجّل مقابل التحصيل": ["Performance mensuelle : Crédits enregistrés vs Encaissements", "Monthly Performance: Credits Billed vs Collected"],
  "آخر 6 أشهر — تتبع التدفقات النقدية المستلمة مقارنة بالخدمات المؤجلة": ["6 derniers mois — Suivi des encaissements par rapport aux services à crédit", "Last 6 months — Cash inflows compared against credit services"],
  "كريدي مسجّل": ["Crédit enregistré", "Billed Credit"],
  "تحصيل فعلي": ["Encaissement réel", "Actual Collection"],
  "مسجّل (6 أشهر):": ["Enregistré (6 mois) :", "Billed (6 mos):"],
  "محصّل (6 أشهر):": ["Encaissé (6 mois) :", "Collected (6 mos):"],
  "هيكل المحفظة وأعمار الديون": ["Structure du portefeuille & Âge des créances", "Portfolio Mix & Receivables Aging"],
  "نسبة الاسترداد وتصنيف المستحقات المفتوحة حسب التأخير": ["Taux de recouvrement et classement des créances ouvertes par retard", "Recovery rate and open receivables aging breakdown"],
  "أعمار المستحقات المفتوحة": ["Âge des créances ouvertes", "Open Receivables Aging"],
  "متأخر +15 يوم": ["En retard +15 j", "Overdue 15+ days"],
  "متأخر 1–14 يوم": ["En retard 1–14 j", "Overdue 1–14 days"],
  "مستحق خلال 7 أيام": ["Échéance sous 7 j", "Due within 7 days"],
  "ضمن الموعد / مفتوح": ["Dans les délais / Ouvert", "On Schedule / Open"],
  "توزيع المستحقات حسب قناة الدفع": ["Répartition par moyen de paiement", "Receivables by Payment Method"],
  "اضغط على أي قناة لتصفية السجلات أدناه": ["Cliquez sur un moyen pour filtrer les dossiers ci-dessous", "Click any channel to filter records below"],
  "أعلى الزبائن ذمة مالية": ["Principaux clients débiteurs", "Top Debtor Clients"],
  "الزبائن ذوو أكبر مبالغ مفتوحة حالياً": ["Clients ayant les plus gros soldes ouverts", "Clients with highest open balances"],
  "— ابحث واختر الزبون بالاسم أو الولاية —": ["— Rechercher et sélectionner un client par nom ou wilaya —", "— Search & select client by name or province —"],
  "ابحث باسم الزبون، الشركة، الولاية، أو الهاتف...": ["Rechercher par nom, entreprise, wilaya ou téléphone...", "Search by name, company, province, or phone..."],
  "كل الولايات": ["Toutes les wilayas", "All Provinces"],
  "لا يوجد زبون مطابق للبحث أو الولاية المختارة": ["Aucun client ne correspond à la recherche ou wilaya", "No client matches the current search or province"],
  "تاريخ الوعد بالسداد أو الاستحقاق (اختياري)": ["Date d'échéance ou promesse de paiement (facultatif)", "Promised / Due Date (optional)"],
  "تفاصيل الخدمة، البرنامج، أو العمل المنجز (اختياري)": ["Détails du service, logiciel ou travail effectué (facultatif)", "Service, Software, or Work Details (optional)"],
  "رقم الريب CCP / الحساب البنكي / المرجع المُرسل للزبون (اختياري)": ["N° CCP / RIB / Référence envoyée au client (facultatif)", "CCP / RIB / Reference Sent to Client (optional)"],
  "ملاحظات إضافية أو شروط السداد (اختياري)": ["Notes complémentaires ou conditions (facultatif)", "Additional Notes or Payment Terms (optional)"],
  "تغيير": ["Changer", "Change"]
});

Object.assign(extraTranslations, CRM_EXTRA_TRANSLATIONS);

const locationTranslations = {};
if (Array.isArray(locationsData)) {
  for (const w of locationsData) {
    if (w.name_ar && w.name_fr) {
      locationTranslations[w.name_ar] = [w.name_fr, w.name_fr];
    }
    if (Array.isArray(w.aliases)) {
      for (const alias of w.aliases) {
        if (alias && w.name_fr) locationTranslations[alias] = [w.name_fr, w.name_fr];
      }
    }
    if (Array.isArray(w.communes)) {
      for (const c of w.communes) {
        if (c.name_ar && c.name_fr) {
          locationTranslations[c.name_ar] = [c.name_fr, c.name_fr];
        }
      }
    }
  }
}

const frFullDict = {
  ...frDict,
  ...Object.fromEntries(Object.entries(extraTranslations).map(([key, values]) => [key, values[0]])),
  ...Object.fromEntries(Object.entries(locationTranslations).map(([key, values]) => [key, values[0]]))
};
const enFullDict = {
  ...enDict,
  ...Object.fromEntries(Object.entries(extraTranslations).map(([key, values]) => [key, values[1]])),
  ...Object.fromEntries(Object.entries(locationTranslations).map(([key, values]) => [key, values[1]]))
};

function createUniqueReverseDictionary(dictionary) {
  const reverse = new Map();
  const ambiguousValues = new Set();
  for (const [key, value] of Object.entries(dictionary)) {
    if (ambiguousValues.has(value)) continue;
    if (reverse.has(value) && reverse.get(value) !== key) {
      reverse.delete(value);
      ambiguousValues.add(value);
    } else {
      reverse.set(value, key);
    }
  }
  return reverse;
}

const frReverseDict = createUniqueReverseDictionary(frFullDict);
const enReverseDict = createUniqueReverseDictionary(enFullDict);
const literalUiTranslations = {
  "PROGILIC CRM • USER ACCESS PORTAL": {
    ar: "بوابة مستخدمي PROGILIC CRM",
    fr: "PORTAIL D'ACCÈS UTILISATEUR PROGILIC CRM",
    en: "PROGILIC CRM • USER ACCESS PORTAL"
  },
  "PROGILIC CRM · USER ACCESS PORTAL": {
    ar: "بوابة مستخدمي PROGILIC CRM",
    fr: "PORTAIL D'ACCÈS UTILISATEUR PROGILIC CRM",
    en: "PROGILIC CRM • USER ACCESS PORTAL"
  },
  "USER ACCESS PORTAL": {
    ar: "بوابة المستخدمين",
    fr: "PORTAIL D'ACCÈS UTILISATEUR",
    en: "USER ACCESS PORTAL"
  }
};
const phraseKeys = {
  fr: Object.keys(frFullDict).filter(key => key && /[\u0600-\u06FF]/.test(key)).sort((a, b) => b.length - a.length),
  en: Object.keys(enFullDict).filter(key => key && /[\u0600-\u06FF]/.test(key)).sort((a, b) => b.length - a.length)
};
const sourcePhraseEntries = {
  fr: [...enReverseDict.entries()].sort(([a], [b]) => b.length - a.length),
  en: [...frReverseDict.entries()].sort(([a], [b]) => b.length - a.length),
  ar: [...new Map([...frReverseDict, ...enReverseDict]).entries()].sort(([a], [b]) => b.length - a.length)
};

function getDictionary(lang) {
  if (lang === 'fr') return frFullDict;
  if (lang === 'en') return enFullDict;
  return {};
}

function translateExactUiText(text, lang) {
  if (literalUiTranslations[text]) return literalUiTranslations[text][lang] || text;
  const literalSource = Object.values(literalUiTranslations)
    .find(translations => Object.values(translations).includes(text));
  if (literalSource) return literalSource[lang] || text;
  const dictionary = getDictionary(lang);
  if (dictionary[text]) return dictionary[text];
  const sourceArabicKey = lang === 'fr'
    ? enReverseDict.get(text)
    : lang === 'en'
      ? frReverseDict.get(text)
      : frReverseDict.get(text) || enReverseDict.get(text);
  if (!sourceArabicKey) return text;
  if (lang === 'fr') return frFullDict[sourceArabicKey] || text;
  if (lang === 'en') return enFullDict[sourceArabicKey] || text;
  return sourceArabicKey;
}

function translateStructuredString(str, lang, depth = 0) {
  if (!str || lang === 'ar' || depth > 2) return str;
  const dictionary = getDictionary(lang);

  // Prefix matching like "تاريخ التقرير: 12" or "آخر تحديث: ..."
  const dynamicPrefix = Object.keys(dictionary)
    .filter(key => (key.endsWith(': ') || key.endsWith(':')) && str.startsWith(key))
    .sort((a, b) => b.length - a.length)[0];
  if (dynamicPrefix) {
    const rest = str.slice(dynamicPrefix.length);
    const trimmedRest = rest.trim();
    const translatedRest = trimmedRest && /[\u0600-\u06FF]/.test(trimmedRest)
      ? t(trimmedRest)
      : trimmedRest;
    const spacer = dictionary[dynamicPrefix].endsWith(' ') || !translatedRest ? '' : ' ';
    return dictionary[dynamicPrefix] + spacer + translatedRest;
  }

  // Composite labels delimited by " · " or " — " or " | "
  for (const sep of [' · ', ' — ', ' | ']) {
    if (str.includes(sep)) {
      const parts = str.split(sep);
      if (parts.length >= 2 && parts.length <= 5) {
        const translatedParts = parts.map(part => {
          const p = part.trim();
          if (!p || !/[\u0600-\u06FF]/.test(p)) return p;
          const exact = translateExactUiText(p, lang);
          if (exact !== p) return exact;
          const dyn = translateDynamicText(p, lang);
          if (dyn) return dyn;
          const cached = autoTransCache[lang]?.get(p);
          if (cached) return cached;
          return p;
        });
        const joined = translatedParts.join(sep);
        if (joined !== str) return joined;
      }
    }
  }

  return str;
}

export function t(str) {
  if (!str) return '';
  const lang = S.lang || 'ar';
  const exactTranslation = translateExactUiText(str, lang);
  if (exactTranslation !== str) return exactTranslation;
  if (lang === 'ar') return str;

  const dictionary = getDictionary(lang);
  if (dictionary[str]) return dictionary[str];

  const dynamicTranslation = translateDynamicText(str, lang);
  if (dynamicTranslation) return dynamicTranslation;

  if (autoTransCache[lang]?.has(str)) {
    return autoTransCache[lang].get(str);
  }

  const structured = translateStructuredString(str, lang, 0);
  if (structured !== str) return structured;

  return str;
}

function translateDynamicText(str, lang) {
  if (lang === 'ar') return str;

  const importMatch = str.match(/^تم استيراد (\d+) عميل بنجاح من ملف (.+)!$/);
  if (importMatch) {
    return lang === 'fr'
      ? `${importMatch[1]} client(s) importé(s) avec succès depuis le fichier ${importMatch[2]} !`
      : `Successfully imported ${importMatch[1]} client(s) from ${importMatch[2]}!`;
  }
  const reportMatch = str.match(/^التقرير يعرض (\d+) عملية مطابقة؛ استخدم تصدير CSV لتنزيل تفاصيل هذه العمليات\.$/);
  if (reportMatch) {
    return lang === 'fr'
      ? `Le rapport affiche ${reportMatch[1]} opération(s) correspondante(s) ; exportez le CSV pour télécharger les détails.`
      : `The report shows ${reportMatch[1]} matching activities; export CSV to download their details.`;
  }
  const employeesMatch = str.match(/^المعروض: (\d+) من إجمالي (\d+) موظف$/);
  if (employeesMatch) {
    return lang === 'fr'
      ? `Affichés : ${employeesMatch[1]} sur ${employeesMatch[2]} employés`
      : `Showing ${employeesMatch[1]} of ${employeesMatch[2]} employees`;
  }
  const userCountMatch = str.match(/^(\d+) مستخدم مسجل$/);
  if (userCountMatch) {
    return lang === 'fr'
      ? `${userCountMatch[1]} utilisateur(s) enregistré(s)`
      : `${userCountMatch[1]} registered user(s)`;
  }
  const contactGapMatch = str.match(/^غياب تواصل لـ (\d+) يوم — يستدعي المتابعة العاجلة\.?$/);
  if (contactGapMatch) {
    return lang === 'fr'
      ? `Absence de contact pendant ${contactGapMatch[1]} jours — un suivi urgent est nécessaire.`
      : `No contact for ${contactGapMatch[1]} days — urgent follow-up is needed.`;
  }
  const partnerCountMatch = str.match(/^📋 دليل الشركاء والمتابعة \((\d+)\)$/);
  if (partnerCountMatch) {
    return lang === 'fr'
      ? `📋 Répertoire des partenaires et suivi (${partnerCountMatch[1]})`
      : `📋 Partner Directory and Follow-up (${partnerCountMatch[1]})`;
  }
  const resultsMatch = str.match(/^المطابق: (\d+) عميل$/);
  if (resultsMatch) {
    return lang === 'fr'
      ? `${resultsMatch[1]} client(s) correspondant(s)`
      : `${resultsMatch[1]} matching client(s)`;
  }
  const pageSizeMatch = str.match(/^(\d+) \/ صفحة$/);
  if (pageSizeMatch) return `${pageSizeMatch[1]} / page`;
  const licensedSoftwareMatch = str.match(/^(\d+) برنامج مرخص$/);
  if (licensedSoftwareMatch) {
    return lang === 'fr'
      ? `${licensedSoftwareMatch[1]} logiciel(s) sous licence`
      : `${licensedSoftwareMatch[1]} licensed software item(s)`;
  }
  const deviceCountMatch = str.match(/^💻 (\d+) أجهزة$/);
  if (deviceCountMatch) {
    return lang === 'fr'
      ? `💻 ${deviceCountMatch[1]} appareil(s)`
      : `💻 ${deviceCountMatch[1]} device(s)`;
  }
  const clientPercentMatch = str.match(/^(\d+) عميل \((\d+)%\)$/);
  if (clientPercentMatch) {
    return lang === 'fr'
      ? `${clientPercentMatch[1]} client(s) (${clientPercentMatch[2]} %)`
      : `${clientPercentMatch[1]} client(s) (${clientPercentMatch[2]}%)`;
  }
  const geographicMatch = str.match(/^🗺️ Geographic Distribution \((\d+) ولاية\)$/);
  if (geographicMatch) {
    return lang === 'fr'
      ? `🗺️ Répartition géographique (${geographicMatch[1]} wilaya(s))`
      : `🗺️ Geographic Distribution (${geographicMatch[1]} wilayas)`;
  }
  const activeRateMatch = str.match(/^✓ ([\d.]+)% نسبة تشغيل نشطة$/);
  if (activeRateMatch) {
    return lang === 'fr'
      ? `✓ Taux d'activité : ${activeRateMatch[1]} %`
      : `✓ Active Rate: ${activeRateMatch[1]}%`;
  }
  const averageDevicesMatch = str.match(/^بمعدل ([\d.]+) جهاز\/عميل$/);
  if (averageDevicesMatch) {
    return lang === 'fr'
      ? `Moyenne : ${averageDevicesMatch[1]} appareil(s)/client`
      : `Average: ${averageDevicesMatch[1]} device(s)/client`;
  }
  const installedLicensesMatch = str.match(/^التراخيص المنصبة \((\d+)\)$/);
  if (installedLicensesMatch) {
    return lang === 'fr'
      ? `Licences installées (${installedLicensesMatch[1]})`
      : `Installed Licenses (${installedLicensesMatch[1]})`;
  }
  const clientsMatch = str.match(/^العملاء \((\d+)\)$/);
  if (clientsMatch) return lang === 'fr' ? `Clients (${clientsMatch[1]})` : `Clients (${clientsMatch[1]})`;
  const clientCountMatch = str.match(/^(\d+) عميل$/);
  if (clientCountMatch) return `${clientCountMatch[1]} client(s)`;
  const licenseCountMatch = str.match(/^(\d+) ترخيص$/);
  if (licenseCountMatch) {
    return lang === 'fr'
      ? `${licenseCountMatch[1]} licence(s)`
      : `${licenseCountMatch[1]} license(s)`;
  }
  const deployedLicenseMatch = str.match(/^(\d+) ترخيص منشور$/);
  if (deployedLicenseMatch) {
    return lang === 'fr'
      ? `${deployedLicenseMatch[1]} licence(s) déployée(s)`
      : `${deployedLicenseMatch[1]} deployed license(s)`;
  }
  const licensesDisplayMatch = str.match(/^يتم عرض (\d+) من أصل (\d+) ترخيصًا مسجلًا$/);
  if (licensesDisplayMatch) {
    return lang === 'fr'
      ? `Affichage de ${licensesDisplayMatch[1]} sur ${licensesDisplayMatch[2]} licence(s) enregistrée(s)`
      : `Showing ${licensesDisplayMatch[1]} of ${licensesDisplayMatch[2]} registered license(s)`;
  }
  const clickPlatMatch = str.match(/^اضغط لعرض تراخيص (.+) فقط$/);
  if (clickPlatMatch) {
    return lang === 'fr'
      ? `Cliquez pour afficher les licences ${clickPlatMatch[1]} uniquement`
      : `Click to view ${clickPlatMatch[1]} licenses only`;
  }
  const viewPlatMatch = str.match(/^عرض تفاصيل تراخيص (.+)$/);
  if (viewPlatMatch) {
    return lang === 'fr'
      ? `Afficher les détails des licences ${viewPlatMatch[1]}`
      : `View license details for ${viewPlatMatch[1]}`;
  }
  const devicesUnitMatch = str.match(/^(\d+) أجهزة$/);
  if (devicesUnitMatch) {
    return lang === 'fr'
      ? `${devicesUnitMatch[1]} appareil(s)`
      : `${devicesUnitMatch[1]} device(s)`;
  }

  // Relative timestamps & durations
  const relMinMatch = str.match(/^(?:منذ|قبل) (\d+) د(?:قيقة)?$/);
  if (relMinMatch) {
    return lang === 'fr' ? `Il y a ${relMinMatch[1]} min` : `${relMinMatch[1]}m ago`;
  }
  const relHourMatch = str.match(/^(?:منذ|قبل) (\d+) (?:س|ساعة)$/);
  if (relHourMatch) {
    return lang === 'fr' ? `Il y a ${relHourMatch[1]} h` : `${relHourMatch[1]}h ago`;
  }
  const relDayMatch = str.match(/^(?:منذ|قبل) (\d+) يوم$/);
  if (relDayMatch) {
    return lang === 'fr' ? `Il y a ${relDayMatch[1]} j` : `${relDayMatch[1]}d ago`;
  }
  const parenDaysMatch = str.match(/^\(منذ (\d+) يوم\)$/);
  if (parenDaysMatch) {
    return lang === 'fr' ? `(il y a ${parenDaysMatch[1]} j)` : `(${parenDaysMatch[1]}d ago)`;
  }

  // Notifications & Push center dynamic labels
  const unreadBellMatch = str.match(/^(\d+) إشعار غير مقروء — فتح مركز الإشعارات$/);
  if (unreadBellMatch) {
    return lang === 'fr'
      ? `${unreadBellMatch[1]} notification(s) non lue(s) — Ouvrir le centre de notifications`
      : `${unreadBellMatch[1]} unread notification(s) — Open Notification Center`;
  }
  const activeAlertsBellMatch = str.match(/^(\d+) تنبيه نشط — فتح مركز الإشعارات$/);
  if (activeAlertsBellMatch) {
    return lang === 'fr'
      ? `${activeAlertsBellMatch[1]} alerte(s) active(s) — Ouvrir le centre de notifications`
      : `${activeAlertsBellMatch[1]} active alert(s) — Open Notification Center`;
  }
  const allChipMatch = str.match(/^الكل \((\d+)\)$/);
  if (allChipMatch) return lang === 'fr' ? `Tout (${allChipMatch[1]})` : `All (${allChipMatch[1]})`;
  const unreadChipMatch = str.match(/^غير مقروء \((\d+)\)$/);
  if (unreadChipMatch) return lang === 'fr' ? `Non lus (${unreadChipMatch[1]})` : `Unread (${unreadChipMatch[1]})`;
  const devicesLinkedMatch = str.match(/^💻 الأجهزة المرتبطة بحسابك \((\d+)\)$/);
  if (devicesLinkedMatch) {
    return lang === 'fr'
      ? `💻 Appareils liés à votre compte (${devicesLinkedMatch[1]})`
      : `💻 Devices Linked to Your Account (${devicesLinkedMatch[1]})`;
  }
  const boundPermMatch = str.match(/^مربوط بصلاحيات: (.+) · (\d+) غير مقروء$/);
  if (boundPermMatch) {
    return lang === 'fr'
      ? `Lié aux accès : ${boundPermMatch[1]} · ${boundPermMatch[2]} non lu(s)`
      : `Scoped to permissions: ${boundPermMatch[1]} · ${boundPermMatch[2]} unread`;
  }
  const pushOnDeviceMatch = str.match(/^الإشعارات الفورية مفعلة على هذا الجهاز \((.+)\)$/);
  if (pushOnDeviceMatch) {
    return lang === 'fr'
      ? `Notifications push activées sur cet appareil (${pushOnDeviceMatch[1]})`
      : `Push notifications enabled on this device (${pushOnDeviceMatch[1]})`;
  }
  const pushNeedsSyncMatch = str.match(/^الجهاز بحاجة لمزامنة الإشعارات الفورية \((.+)\)$/);
  if (pushNeedsSyncMatch) {
    return lang === 'fr'
      ? `L'appareil nécessite une synchronisation push (${pushNeedsSyncMatch[1]})`
      : `Device needs push synchronization (${pushNeedsSyncMatch[1]})`;
  }
  const deviceStatusHeaderMatch = str.match(/^📲 حالة هذا الجهاز \((.+)\)$/);
  if (deviceStatusHeaderMatch) {
    return lang === 'fr'
      ? `📲 État de cet appareil (${deviceStatusHeaderMatch[1]})`
      : `📲 Device Status (${deviceStatusHeaderMatch[1]})`;
  }
  const permsCountMatch = str.match(/^(\d+) صلاحية$/);
  if (permsCountMatch) {
    return lang === 'fr' ? `${permsCountMatch[1]} permission(s)` : `${permsCountMatch[1]} permission(s)`;
  }
  const grantAllCountMatch = str.match(/^منح الكل \((\d+)\)$/);
  if (grantAllCountMatch) {
    return lang === 'fr' ? `Tout accorder (${grantAllCountMatch[1]})` : `Grant All (${grantAllCountMatch[1]})`;
  }
  const noPermSearchMatch = str.match(/^لا توجد صلاحيات مطابقة لعبارة البحث "(.+)"$/);
  if (noPermSearchMatch) {
    return lang === 'fr'
      ? `Aucune permission ne correspond à « ${noPermSearchMatch[1]} »`
      : `No permissions match "${noPermSearchMatch[1]}"`;
  }
  const clientIdFallbackMatch = str.match(/^عميل #(\d+)$/);
  if (clientIdFallbackMatch) {
    return lang === 'fr' ? `Client #${clientIdFallbackMatch[1]}` : `Client #${clientIdFallbackMatch[1]}`;
  }

  // Alerts, Customer Health, Intelligence & Reports dynamic patterns
  const noContactClientMatch = str.match(/^لم يتم التواصل مع (.+) منذ (\d+) يوم$/);
  if (noContactClientMatch) {
    return lang === 'fr'
      ? `Aucun contact avec ${noContactClientMatch[1]} depuis ${noContactClientMatch[2]} j`
      : `No contact with ${noContactClientMatch[1]} for ${noContactClientMatch[2]} days`;
  }
  const slaBreachMatch = str.match(/^تجاوز SLA \(([\d.]+)سا \/ ([\d.]+)سا\): (.+)$/);
  if (slaBreachMatch) {
    return lang === 'fr'
      ? `Dépassement SLA (${slaBreachMatch[1]}h / ${slaBreachMatch[2]}h) : ${slaBreachMatch[3]}`
      : `SLA Breached (${slaBreachMatch[1]}h / ${slaBreachMatch[2]}h): ${slaBreachMatch[3]}`;
  }
  const urgentIssuePrefixMatch = str.match(/^مشكلة عاجلة: (.+)$/);
  if (urgentIssuePrefixMatch) {
    return lang === 'fr'
      ? `Incident urgent : ${urgentIssuePrefixMatch[1]}`
      : `Urgent Issue: ${urgentIssuePrefixMatch[1]}`;
  }
  const lastUsageMatch = str.match(/^آخر استخدام للبرنامج منذ (\d+) يوم \((.+)\)$/);
  if (lastUsageMatch) {
    return lang === 'fr'
      ? `Dernière utilisation du logiciel il y a ${lastUsageMatch[1]} j (${lastUsageMatch[2]})`
      : `Last software usage ${lastUsageMatch[1]} days ago (${lastUsageMatch[2]})`;
  }
  const contractExpClientMatch = str.match(/^عقد الدعم التقني منتهي: (.+)$/);
  if (contractExpClientMatch) {
    return lang === 'fr'
      ? `Contrat de support expiré : ${contractExpClientMatch[1]}`
      : `Support contract expired: ${contractExpClientMatch[1]}`;
  }
  const renewalClientMatch = str.match(/^موعد تجديد العقد\/الخدمة خلال (\d+) يوم: (.+)$/);
  if (renewalClientMatch) {
    return lang === 'fr'
      ? `Renouvellement prévu dans ${renewalClientMatch[1]} j : ${renewalClientMatch[2]}`
      : `Contract renewal due in ${renewalClientMatch[1]} day(s): ${renewalClientMatch[2]}`;
  }
  const lowCsatClientMatch = str.match(/^انخفاض تقييم رضا (.+) \(([\d.]+)\/5\)$/);
  if (lowCsatClientMatch) {
    return lang === 'fr'
      ? `Baisse de satisfaction pour ${lowCsatClientMatch[1]} (${lowCsatClientMatch[2]}/5)`
      : `Low satisfaction rating for ${lowCsatClientMatch[1]} (${lowCsatClientMatch[2]}/5)`;
  }
  const slaOpenRiskMatch = str.match(/^(\d+) تذكرة مفتوحة تجاوزت مدة SLA$/);
  if (slaOpenRiskMatch) {
    return lang === 'fr'
      ? `${slaOpenRiskMatch[1]} ticket(s) ouvert(s) hors délai SLA`
      : `${slaOpenRiskMatch[1]} open ticket(s) breached SLA`;
  }
  const urgentOpenRiskMatch = str.match(/^(\d+) مشكلة عاجلة قيد المعالجة$/);
  if (urgentOpenRiskMatch) {
    return lang === 'fr'
      ? `${urgentOpenRiskMatch[1]} incident(s) urgent(s) en traitement`
      : `${urgentOpenRiskMatch[1]} urgent issue(s) in progress`;
  }
  const repeatRiskMatch = str.match(/^(\d+) مشكلات متكررة تؤثر على الاستقرار$/);
  if (repeatRiskMatch) {
    return lang === 'fr'
      ? `${repeatRiskMatch[1]} incident(s) récurrent(s) affectant la stabilité`
      : `${repeatRiskMatch[1]} repeated issue(s) affecting stability`;
  }
  const lowCsatRiskMatch = str.match(/^تقييم رضا منخفض \(([\d.]+) \/ 5\)$/);
  if (lowCsatRiskMatch) {
    return lang === 'fr'
      ? `Note de satisfaction faible (${lowCsatRiskMatch[1]} / 5)`
      : `Low satisfaction score (${lowCsatRiskMatch[1]} / 5)`;
  }
  const noContactRiskMatch = str.match(/^لا يوجد تواصل منذ (\d+) يوم$/);
  if (noContactRiskMatch) {
    return lang === 'fr'
      ? `Aucun contact depuis ${noContactRiskMatch[1]} j`
      : `No contact for ${noContactRiskMatch[1]} days`;
  }
  const lowUsageRiskMatch = str.match(/^تراجع أو انقطاع في استعمال البرنامج منذ (\d+) يوم$/);
  if (lowUsageRiskMatch) {
    return lang === 'fr'
      ? `Baisse ou arrêt d'utilisation depuis ${lowUsageRiskMatch[1]} j`
      : `Decline or pause in usage for ${lowUsageRiskMatch[1]} days`;
  }
  const renewalSoonMatch = str.match(/^موعد التجديد قريب \((\d+) يوم\)$/);
  if (renewalSoonMatch) {
    return lang === 'fr'
      ? `Renouvellement imminent (${renewalSoonMatch[1]} j)`
      : `Renewal due soon (${renewalSoonMatch[1]} days)`;
  }
  const progDevMatch = str.match(/^(\d+) برامج · (\d+) جهاز$/);
  if (progDevMatch) {
    return lang === 'fr'
      ? `${progDevMatch[1]} logiciel(s) · ${progDevMatch[2]} appareil(s)`
      : `${progDevMatch[1]} program(s) · ${progDevMatch[2]} device(s)`;
  }
  const crossCaseMatch = str.match(/^(\d+) حالة \/ (\d+) عملاء$/);
  if (crossCaseMatch) {
    return lang === 'fr'
      ? `${crossCaseMatch[1]} cas / ${crossCaseMatch[2]} clients`
      : `${crossCaseMatch[1]} case(s) / ${crossCaseMatch[2]} clients`;
  }
  const autoConfLowMatch = str.match(/^⚠ درجة الثقة في التشخيص منخفضة جداً \((\d+)%\) — يستوجب إعادة الفحص$/);
  if (autoConfLowMatch) {
    return lang === 'fr'
      ? `⚠ Indice de confiance très faible (${autoConfLowMatch[1]} %) — réexamen nécessaire`
      : `⚠ Very low diagnostic confidence (${autoConfLowMatch[1]}%) — re-check needed`;
  }
  const usesProgsMatch = str.match(/^يستخدم (\d+) برامج — ارتباط قوي بالمنصة$/);
  if (usesProgsMatch) {
    return lang === 'fr'
      ? `Utilise ${usesProgsMatch[1]} logiciels — fort engagement sur la plateforme`
      : `Uses ${usesProgsMatch[1]} programs — strong platform adoption`;
  }
  const urgUnresolvedMatch = str.match(/^يعاني من (\d+) مشكلة عاجلة لم تُحل بعد$/);
  if (urgUnresolvedMatch) {
    return lang === 'fr'
      ? `Rencontre ${urgUnresolvedMatch[1]} incident(s) urgent(s) non résolu(s)`
      : `Has ${urgUnresolvedMatch[1]} unresolved urgent issue(s)`;
  }
  const openProcMatch = str.match(/^لديه (\d+) مشكلة مفتوحة قيد المعالجة$/);
  if (openProcMatch) {
    return lang === 'fr'
      ? `A ${openProcMatch[1]} incident(s) ouvert(s) en cours`
      : `Has ${openProcMatch[1]} open issue(s) in progress`;
  }
  const structRepeatMatch = str.match(/^(\d+) مشاكل تتكرر باستمرار تشير إلى خلل بنيوي$/);
  if (structRepeatMatch) {
    return lang === 'fr'
      ? `${structRepeatMatch[1]} incidents récurrents indiquant un défaut structurel`
      : `${structRepeatMatch[1]} recurring issues indicating a structural defect`;
  }
  const hiReqsEngagedMatch = str.match(/^طلب (\d+) ميزات ذات تأثير عالٍ — عميل مشارك ومهتم بالتطوير$/);
  if (hiReqsEngagedMatch) {
    return lang === 'fr'
      ? `A demandé ${hiReqsEngagedMatch[1]} fonctionnalités à fort impact — client très engagé`
      : `Requested ${hiReqsEngagedMatch[1]} high-impact features — engaged client`;
  }
  const pendReqsExpectMatch = str.match(/^لديه (\d+) طلب قيد الانتظار — يتوقع ردوداً$/);
  if (pendReqsExpectMatch) {
    return lang === 'fr'
      ? `A ${pendReqsExpectMatch[1]} demande(s) en attente de réponse`
      : `Has ${pendReqsExpectMatch[1]} pending request(s) awaiting feedback`;
  }
  const hiReqOppMatch = str.match(/^(\d+) طلب ذو تأثير عالٍ — فرصة لتوسيع التراخيص$/);
  if (hiReqOppMatch) {
    return lang === 'fr'
      ? `${hiReqOppMatch[1]} demande(s) à fort impact — opportunité d'extension des licences`
      : `${hiReqOppMatch[1]} high-impact request(s) — license expansion opportunity`;
  }
  const featOppConvMatch = str.match(/^(\d+) مشكلة قابلة للتحويل لميزة — قيمة منتج مضافة$/);
  if (featOppConvMatch) {
    return lang === 'fr'
      ? `${featOppConvMatch[1]} incident(s) convertible(s) en fonctionnalité produit`
      : `${featOppConvMatch[1]} issue(s) convertible to product feature`;
  }
  const impactLevelInline = str.match(/^تأثير (عالي|متوسط|منخفض)$/);
  if (impactLevelInline) {
    const translatedLevel = translateExactUiText(impactLevelInline[1], lang);
    return lang === 'fr' ? `Impact ${translatedLevel}` : `${translatedLevel} Impact`;
  }

  return '';
}

const protectedContentSelector = [
  'input', 'textarea', '[contenteditable="true"]',
  'code', 'pre',
  '.client-name', '.staff-name', '.staff-position', '.staff-supervisor',
  '[data-user-content="true"]', '[data-no-translate="true"]', '[translate="no"]'
].join(',');

const protectedAttrSelector = [
  'input:focus', 'textarea:focus', '[contenteditable="true"]:focus',
  'code', 'pre',
  '.client-name', '.staff-name', '.staff-position', '.staff-supervisor',
  '[data-user-content="true"]', '[data-no-translate="true"]', '[translate="no"]'
].join(',');

// In-memory + persistent bounded cache for online translations
const MAX_AUTO_TRANS_CACHE = 1500;
const autoTransCache = {
  fr: new Map(),
  en: new Map()
};

function initAutoTransCache() {
  if (typeof localStorage === 'undefined') return;
  for (const lang of ['fr', 'en']) {
    try {
      const raw = localStorage.getItem(`crm_auto_trans_${lang}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        for (const [k, v] of Object.entries(parsed)) {
          if (k && v) autoTransCache[lang].set(k, v);
        }
      }
    } catch (e) {}
  }
}
initAutoTransCache();

const persistTimers = { fr: null, en: null };
function setCachedTranslation(lang, source, translated) {
  if (!autoTransCache[lang] || !source || !translated) return;
  const map = autoTransCache[lang];
  if (map.size >= MAX_AUTO_TRANS_CACHE && !map.has(source)) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(source, translated);
  persistAutoTransCache(lang);
}

function persistAutoTransCache(lang) {
  if (typeof localStorage === 'undefined') return;
  if (persistTimers[lang]) clearTimeout(persistTimers[lang]);
  persistTimers[lang] = setTimeout(() => {
    try {
      const map = autoTransCache[lang];
      if (map) {
        const obj = Object.fromEntries(map.entries());
        localStorage.setItem(`crm_auto_trans_${lang}`, JSON.stringify(obj));
      }
    } catch (e) {}
  }, 500);
}

// Micro-batched online translation via /api/translate with Google GTX fallback
const pendingRequests = new Map();
const batchQueues = {
  fr: new Map(), // text -> Array<{ resolve }>
  en: new Map()
};
const batchTimers = { fr: null, en: null };

async function fallbackSingleGtx(text, targetLang) {
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
    const response = await fetch(url);
    if (!response.ok) return text;
    const data = await response.json();
    if (Array.isArray(data) && Array.isArray(data[0])) {
      const full = data[0].map(seg => seg?.[0] || '').join('').trim();
      return full || text;
    }
    return text;
  } catch {
    return text;
  }
}

async function flushBatchQueue(targetLang) {
  batchTimers[targetLang] = null;
  const queue = batchQueues[targetLang];
  if (!queue || queue.size === 0) return;

  const entries = Array.from(queue.entries());
  queue.clear();

  // Chunk into batches of 40 strings for /api/translate
  for (let i = 0; i < entries.length; i += 40) {
    const chunk = entries.slice(i, i + 40);
    const texts = chunk.map(([text]) => text);
    let results = null;

    try {
      const canCallBackend = typeof fetch === 'function' && (
        typeof window === 'undefined' ||
        !window.location ||
        window.location.protocol === 'http:' ||
        window.location.protocol === 'https:' ||
        texts.length > 0
      );
      if (canCallBackend) {
        const res = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ texts, targetLang, sourceLang: 'auto' })
        });
        if (res && res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.translations) && data.translations.length === texts.length) {
            results = data.translations;
          }
        }
      }
    } catch {
      // Fallback below
    }

    if (!results) {
      // Concurrency-limited fallback (4 at a time) to direct GTX when backend route is unavailable
      results = new Array(texts.length);
      let cursor = 0;
      const workerCount = Math.min(4, texts.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < texts.length) {
          const idx = cursor++;
          results[idx] = await fallbackSingleGtx(texts[idx], targetLang);
        }
      });
      await Promise.allSettled(workers);
    }

    let updatedLiveCache = false;
    chunk.forEach(([origText, waiters], idx) => {
      const translated = String(results[idx] || '').trim() || origText;
      if (translated && translated !== origText && !/[\u0600-\u06FF]/.test(translated)) {
        setCachedTranslation(targetLang, origText, translated);
        updatedLiveCache = true;
      } else if (translated && translated !== origText) {
        setCachedTranslation(targetLang, origText, translated);
        updatedLiveCache = true;
      }
      pendingRequests.delete(`${targetLang}:${origText}`);
      for (const resolve of waiters) resolve(translated);
    });

    if (updatedLiveCache && S.lang === targetLang && typeof document !== 'undefined' && document.body) {
      localizeRenderedDom(document.body, { queueOnline: false });
    }
  }
}

export function fetchMachineTranslation(text, targetLang) {
  if (!text || typeof text !== 'string') return Promise.resolve(text);
  const trimmed = text.trim();
  if (!trimmed || !/[\u0600-\u06FF]/.test(trimmed)) return Promise.resolve(text);
  if (targetLang === 'ar' || !autoTransCache[targetLang]) return Promise.resolve(text);

  if (autoTransCache[targetLang].has(trimmed)) {
    return Promise.resolve(autoTransCache[targetLang].get(trimmed));
  }

  const cacheKey = `${targetLang}:${trimmed}`;
  if (pendingRequests.has(cacheKey)) {
    return pendingRequests.get(cacheKey);
  }

  const promise = new Promise((resolve) => {
    const queue = batchQueues[targetLang];
    if (!queue.has(trimmed)) queue.set(trimmed, []);
    queue.get(trimmed).push(resolve);

    if (!batchTimers[targetLang]) {
      batchTimers[targetLang] = setTimeout(() => {
        flushBatchQueue(targetLang);
      }, 20);
    }
  });

  pendingRequests.set(cacheKey, promise);
  return promise;
}

function replaceKnownPhrases(text, dictionary, lang) {
  const keys = phraseKeys[lang] || [];
  let result = text;
  for (const key of keys) {
    if (!result.includes(key)) continue;
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const phrase = new RegExp(`(^|[^\\u0600-\\u06FF])${escapedKey}(?=$|[^\\u0600-\\u06FF])`, 'g');
    result = result.replace(phrase, (_, prefix) => prefix + dictionary[key]);
  }
  return result;
}

function replaceKnownSourcePhrases(text, lang) {
  const entries = sourcePhraseEntries[lang] || [];
  const targetDictionary = getDictionary(lang);
  let result = text;
  for (const [key, arabicKey] of entries) {
    if (!key || !result.includes(key)) continue;
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const phrase = new RegExp(`(^|[^\\p{L}\\p{N}])${escapedKey}(?=$|[^\\p{L}\\p{N}])`, 'gu');
    result = result.replace(phrase, (_, prefix) => {
      return prefix + (lang === 'ar' ? arabicKey : targetDictionary[arabicKey] || key);
    });
  }
  return result;
}

function localizeDigits(text, lang) {
  const targetDigits = lang === 'ar' ? '٠١٢٣٤٥٦٧٨٩' : '0123456789';
  return text.replace(/[0-9\u0660-\u0669\u06F0-\u06F9]/g, digit => {
    const code = digit.charCodeAt(0);
    const value = code >= 0x06F0 ? code - 0x06F0 : code >= 0x0660 ? code - 0x0660 : code - 0x30;
    return targetDigits[value];
  });
}

function translateRenderedText(text, dictionary, lang) {
  const exactTranslation = translateExactUiText(text, lang);
  if (exactTranslation !== text) return exactTranslation;

  const dynamicTranslation = translateDynamicText(text, lang);
  if (dynamicTranslation) return dynamicTranslation;

  if (lang !== 'ar' && autoTransCache[lang]?.has(text)) {
    return autoTransCache[lang].get(text);
  }

  const structured = translateStructuredString(text, lang, 0);
  if (structured !== text) return structured;

  const phraseReplaced = replaceKnownSourcePhrases(
    replaceKnownPhrases(text, dictionary, lang),
    lang
  );
  // Avoid mangling an Arabic sentence into broken half-Arabic / half-Latin when online translation can translate the full sentence cleanly
  if (lang !== 'ar' && /[\u0600-\u06FF]/.test(text) && /[\u0600-\u06FF]/.test(phraseReplaced)) {
    // Allow structured prefix+suffix (already handled above), otherwise keep original clean Arabic for online batch translation
    return text;
  }
  return phraseReplaced;
}

let isLocalizingDom = false;

export function localizeRenderedDom(root, options = {}) {
  if (!root || !root.ownerDocument) return;
  const queueOnline = options.queueOnline !== false;
  const lang = S.lang || 'ar';
  const direction = lang === 'ar' ? 'rtl' : 'ltr';
  const doc = root.ownerDocument;

  isLocalizingDom = true;
  try {
    doc.documentElement.lang = lang;
    doc.documentElement.dir = direction;
    if (doc.body) doc.body.dir = direction;
    root.dir = direction;

    if (lang === 'ar') {
      for (const element of root.querySelectorAll('[data-i18n-direction]')) {
        element.style.direction = element.dataset.i18nDirection;
        delete element.dataset.i18nDirection;
      }
      for (const element of root.querySelectorAll('[data-i18n-align]')) {
        element.style.textAlign = element.dataset.i18nAlign;
        delete element.dataset.i18nAlign;
      }
    }

    const dictionary = getDictionary(lang);
    const walker = doc.createTreeWalker(root, doc.defaultView.NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);

    const pendingTexts = new Set();

    for (const node of textNodes) {
      const element = node.parentElement;
      if (!element) continue;
      if (element.closest('style, script, code, pre')) continue;
      if (element.closest(protectedContentSelector)) continue;

      if (lang === 'ar') {
        const base = node.__crm_orig !== undefined ? node.__crm_orig : node.nodeValue;
        let arText = base;
        const trimmedBase = base.trim();
        if (trimmedBase && !/[\u0600-\u06FF]/.test(trimmedBase)) {
          const translated = translateRenderedText(trimmedBase, dictionary, 'ar');
          if (translated && translated !== trimmedBase) {
            const start = base.indexOf(trimmedBase);
            arText = base.slice(0, start) + translated + base.slice(start + trimmedBase.length);
          }
        }
        const arTrimmed = arText.trim();
        if (
          arTrimmed &&
          !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(arTrimmed) &&
          !/^https?:\/\//i.test(arTrimmed)
        ) {
          if (node.__crm_orig === undefined) {
            node.__crm_orig = base;
          }
          arText = arText.replace(/(?<![a-zA-Z0-9_.-])([0-9]+)(?![a-zA-Z0-9_.-])/g, m => localizeDigits(m, 'ar'));
        }
        node.nodeValue = arText;
        continue;
      }

      if (node.__crm_orig === undefined) {
        node.__crm_orig = node.nodeValue;
      }

      const original = node.__crm_orig;
      const trimmed = original.trim();
      if (!trimmed) continue;

      if (/^[0-9\s.,/:\-+%#$€£¥]+$/.test(trimmed)) continue;
      if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(trimmed)) continue;
      if (/^https?:\/\//i.test(trimmed)) continue;

      const translated = translateRenderedText(trimmed, dictionary, lang);
      const localized = localizeDigits(translated, lang);

      if (localized !== trimmed) {
        const start = original.indexOf(trimmed);
        node.nodeValue = original.slice(0, start) + localized + original.slice(start + trimmed.length);
      }

      // Always queue for full online batch translation whenever any Arabic text remains
      if (queueOnline && /[\u0600-\u06FF]/.test(localized)) {
        pendingTexts.add(trimmed);
      }
    }

    // Localize Attributes: placeholder, title, aria-label
    for (const element of root.querySelectorAll('[title], [placeholder], [aria-label]')) {
      if (element.matches('input:focus, textarea:focus')) continue;
      if (element.closest(protectedAttrSelector)) continue;

      for (const attribute of ['title', 'placeholder', 'aria-label']) {
        const attrKey = `data-crm-orig-${attribute}`;
        if (lang === 'ar') {
          const savedOrig = element.getAttribute(attrKey);
          if (savedOrig !== null) {
            element.setAttribute(attribute, savedOrig);
            element.removeAttribute(attrKey);
          }
          continue;
        }

        const value = element.getAttribute(attribute);
        if (!value) continue;
        if (!element.hasAttribute(attrKey)) {
          element.setAttribute(attrKey, value);
        }

        const origVal = element.getAttribute(attrKey).trim();
        if (!origVal) continue;
        const translated = localizeDigits(translateRenderedText(origVal, dictionary, lang), lang);
        if (translated !== origVal) {
          element.setAttribute(attribute, translated);
        }
        if (queueOnline && /[\u0600-\u06FF]/.test(translated)) {
          pendingTexts.add(origVal);
        }
      }
    }

    // Localize <select> <option> text content
    for (const opt of root.querySelectorAll('option')) {
      if (lang === 'ar') {
        if (opt.dataset.crmOrigText !== undefined) {
          opt.textContent = opt.dataset.crmOrigText;
          delete opt.dataset.crmOrigText;
        }
        continue;
      }

      if (!opt.dataset.crmOrigText) {
        opt.dataset.crmOrigText = opt.textContent;
      }

      const origText = opt.dataset.crmOrigText.trim();
      if (!origText) continue;

      const translated = localizeDigits(translateRenderedText(origText, dictionary, lang), lang);
      if (translated !== origText) {
        opt.textContent = translated;
      }
      if (queueOnline && /[\u0600-\u06FF]/.test(translated)) {
        pendingTexts.add(origText);
      }
    }

    if (lang === 'ar') {
      for (const element of root.querySelectorAll('[data-i18n-dir]')) {
        element.setAttribute('dir', element.dataset.i18nDir);
        delete element.dataset.i18nDir;
      }
    } else {
      for (const element of root.querySelectorAll('[dir="rtl"]')) {
        element.dataset.i18nDir = 'rtl';
        element.setAttribute('dir', 'ltr');
      }
    }

    if (lang !== 'ar') {
      for (const element of root.querySelectorAll('[style]')) {
        if (element.style.direction === 'rtl') {
          element.dataset.i18nDirection = 'rtl';
          element.style.direction = 'ltr';
        }
        if (element.style.textAlign === 'right') {
          element.dataset.i18nAlign = 'right';
          element.style.textAlign = 'left';
        }
      }
    }

    if (queueOnline && lang !== 'ar' && pendingTexts.size > 0) {
      for (const text of pendingTexts) {
        fetchMachineTranslation(text, lang);
      }
    }
  } finally {
    isLocalizingDom = false;
  }
}

export function scheduleOnlineTranslationSweep(root) {
  if (typeof document === 'undefined') return;
  const lang = S.lang || 'ar';
  if (lang === 'ar') return;
  const targetRoot = root || document.getElementById('app') || document.body;
  if (!targetRoot) return;
  localizeRenderedDom(targetRoot, { queueOnline: true });
}

// Global Mutation Observer to automatically translate dynamically injected DOM components (modals, rows, toasts)
let transObserver = null;
let transDebounce = null;

export function initTranslationObserver() {
  if (typeof window === 'undefined' || !window.document) return;
  if (transObserver) return;

  transObserver = new MutationObserver((mutations) => {
    if (isLocalizingDom || S.lang === 'ar') return;
    let hasRelevantMutations = false;
    for (const m of mutations) {
      if (m.type === 'childList' && m.addedNodes.length > 0) {
        hasRelevantMutations = true;
        break;
      }
    }
    if (!hasRelevantMutations) return;

    if (transDebounce) clearTimeout(transDebounce);
    transDebounce = setTimeout(() => {
      if (S.lang !== 'ar' && document.body) {
        localizeRenderedDom(document.body, { queueOnline: true });
      }
    }, 50);
  });

  const target = document.body || document.documentElement;
  if (target) {
    transObserver.observe(target, { childList: true, subtree: true });
  }
}

if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTranslationObserver);
  } else {
    setTimeout(initTranslationObserver, 50);
  }
}

export function setLanguage(lang) {
  if (!SUPPORTED_LANGUAGES.includes(lang)) return;
  for (const otherLang of ['fr', 'en']) {
    if (otherLang !== lang) {
      if (batchTimers[otherLang]) {
        clearTimeout(batchTimers[otherLang]);
        batchTimers[otherLang] = null;
      }
      if (batchQueues[otherLang]?.size) {
        for (const [text, waiters] of batchQueues[otherLang].entries()) {
          pendingRequests.delete(`${otherLang}:${text}`);
          for (const resolve of waiters) resolve(text);
        }
        batchQueues[otherLang].clear();
      }
    }
  }
  S.lang = lang;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('crm_lang', lang);
    }
  } catch (e) {}
  applyLanguageToDocument(lang);
  if (typeof window !== 'undefined' && window.R) window.R();
  if (typeof document !== 'undefined' && document.body) {
    localizeRenderedDom(document.body, { queueOnline: true });
  }
}

export function applyLanguageToDocument(lang = S.lang || 'ar') {
  if (typeof document === 'undefined') return;
  const direction = lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.dir = direction;
  document.documentElement.lang = lang;
  if (document.body) document.body.dir = direction;

  const metadata = {
    ar: {
      title: 'إدارة العملاء والذكاء التجاري — PROGILIC CRM v3',
      description: 'نظام لإدارة العملاء والبرامج والتراخيص والدعم الفني مع تقارير ومزامنة آمنة.'
    },
    fr: {
      title: 'CRM clients et intelligence commerciale — PROGILIC CRM v3',
      description: 'Gestion des clients, logiciels, licences et support avec rapports et synchronisation sécurisée.'
    },
    en: {
      title: 'Client CRM and Business Intelligence — PROGILIC CRM v3',
      description: 'Manage clients, software, licenses, and support with reports and secure synchronization.'
    }
  }[SUPPORTED_LANGUAGES.includes(lang) ? lang : 'ar'];

  document.title = metadata.title;
  for (const selector of ['meta[name="description"]', 'meta[property="og:description"]']) {
    const element = document.head?.querySelector(selector);
    if (element) element.setAttribute('content', metadata.description);
  }
  const openGraphTitle = document.head?.querySelector('meta[property="og:title"]');
  if (openGraphTitle) openGraphTitle.setAttribute('content', metadata.title);
}

export function toggleLanguage() {
  const current = S.lang || 'ar';
  const order = ['ar', 'fr', 'en'];
  const next = order[(order.indexOf(current) + 1) % order.length];
  setLanguage(next);
}

