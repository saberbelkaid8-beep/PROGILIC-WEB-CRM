import { normalizeClientStatus } from '../business/clientStatus.js';
import { truncateUtf8Bytes } from '../utils/utf8.js';

export function validateClient(c) {
  const data = { ...c };
  const validBT = [
    "تجارة تجزئة", "تجارة جملة", "منتوجات التغليف والتعليب والحلويات", "مطاعم وفنادق",
    "خدمات ومهن حرة", "شركة خدمات", "إنتاج وصناعة", "صناعة / تصنيع",
    "صحة وصيدلة", "تعليم وتكوين", "بناء وعقارات", "نقل ولوجستيك",
    "زراعة وأغذية", "تقنية ومعلوماتية", "مالية وتأمين", "أخرى"
  ];

  const rawPrograms = Array.isArray(data.programs) ? data.programs.filter(Boolean).map(validateProgram) : [];
  const rawIssues = Array.isArray(data.issues) ? data.issues.filter(Boolean) : [];
  const rawReqs = Array.isArray(data.requirements) ? data.requirements.filter(Boolean) : [];
  const rawContacts = Array.isArray(data.contactHistory) ? data.contactHistory.filter(Boolean) : [];

  const openIssues = rawIssues.filter(i => i.status === 'مفتوح' || i.status === 'قيد المعالجة' || i.status === 'جديد');
  const defaultIssuesByPriority = {
    عاجل: openIssues.filter(i => i.priority === 'عاجل' || i.priority === 'عاجلة').length,
    عالية: openIssues.filter(i => i.priority === 'عالية').length,
    متوسطة: openIssues.filter(i => i.priority === 'متوسطة').length,
    منخفضة: openIssues.filter(i => i.priority === 'منخفضة' || !i.priority).length
  };
  const issuesByPriority = (data.issuesByPriority && typeof data.issuesByPriority === 'object')
    ? {
        عاجل: Number(data.issuesByPriority['عاجل'] || 0),
        عالية: Number(data.issuesByPriority['عالية'] || 0),
        متوسطة: Number(data.issuesByPriority['متوسطة'] || 0),
        منخفضة: Number(data.issuesByPriority['منخفضة'] || 0)
      }
    : defaultIssuesByPriority;

  const defaultReqsByStatus = {
    مقترح: rawReqs.filter(r => r.status === 'مقترح' || !r.status).length,
    'قيد الدراسة': rawReqs.filter(r => r.status === 'قيد الدراسة').length,
    مخطط: rawReqs.filter(r => r.status === 'مخطط').length,
    منفذ: rawReqs.filter(r => r.status === 'منفذ').length
  };
  const reqsByStatus = (data.reqsByStatus && typeof data.reqsByStatus === 'object')
    ? {
        مقترح: Number(data.reqsByStatus['مقترح'] || 0),
        'قيد الدراسة': Number(data.reqsByStatus['قيد الدراسة'] || 0),
        مخطط: Number(data.reqsByStatus['مخطط'] || 0),
        منفذ: Number(data.reqsByStatus['منفذ'] || 0)
      }
    : defaultReqsByStatus;

  const programNames = Array.isArray(data.programNames)
    ? data.programNames.filter(Boolean).map(n => truncateUtf8Bytes(String(n), 100))
    : rawPrograms.map(p => p.programName).filter(Boolean);

  const programsCount = data.programsCount !== undefined ? Number(data.programsCount) || 0 : rawPrograms.length;
  const installationsCount = data.installationsCount !== undefined
    ? Number(data.installationsCount) || 0
    : rawPrograms.reduce((acc, p) => acc + (Number(p.installationsCount) || 1), 0);
  const openIssuesCount = data.openIssuesCount !== undefined ? Number(data.openIssuesCount) || 0 : openIssues.length;
  const urgentIssuesCount = data.urgentIssuesCount !== undefined
    ? Number(data.urgentIssuesCount) || 0
    : (issuesByPriority['عاجل'] || 0) + (issuesByPriority['عالية'] || 0);
  const solvedIssuesCount = data.solvedIssuesCount !== undefined
    ? Number(data.solvedIssuesCount) || 0
    : rawIssues.filter(i => i.status === 'محلول' || i.status === 'مغلق').length;
  const requirementsCount = data.requirementsCount !== undefined ? Number(data.requirementsCount) || 0 : rawReqs.length;
  const contactsCount = data.contactsCount !== undefined ? Number(data.contactsCount) || 0 : rawContacts.length;

  const rawVersionHistory = Array.isArray(data.versionHistory)
    ? data.versionHistory
        .filter(h => h && typeof h === 'object')
        .slice(0, 100)
        .map(h => ({
          id: truncateUtf8Bytes(String(h.id || `vh_${Date.now()}`), 80),
          programKey: truncateUtf8Bytes(String(h.programKey || ''), 100),
          programLabel: truncateUtf8Bytes(String(h.programLabel || ''), 120),
          platform: truncateUtf8Bytes(String(h.platform || ''), 30),
          previousVersion: truncateUtf8Bytes(String(h.previousVersion || ''), 50),
          previousVersions: Array.isArray(h.previousVersions) ? h.previousVersions.map(v => truncateUtf8Bytes(String(v), 30)).slice(0, 20) : [],
          newVersion: truncateUtf8Bytes(String(h.newVersion || ''), 30),
          updateDate: truncateUtf8Bytes(String(h.updateDate || ''), 20),
          updatedAt: truncateUtf8Bytes(String(h.updatedAt || ''), 40),
          employeeName: truncateUtf8Bytes(String(h.employeeName || ''), 100),
          employeeId: truncateUtf8Bytes(String(h.employeeId || ''), 80),
          affectedDevices: Math.max(0, Number(h.affectedDevices) || 0),
          affectedProgramsCount: Math.max(0, Number(h.affectedProgramsCount) || 0),
          programIds: Array.isArray(h.programIds) ? h.programIds.slice(0, 100) : [],
          note: truncateUtf8Bytes(String(h.note || ''), 500)
        }))
    : [];

  const validSupportContractStatuses = ['ساري', 'قيد التجديد', 'منتهي', 'غير محدد'];
  const supportContractStatus = validSupportContractStatuses.includes(data.supportContractStatus)
    ? data.supportContractStatus
    : '';
  const renewalDate = truncateUtf8Bytes(data.renewalDate || '', 20);

  const doc = {
    id: Number(data.id) || Date.now(),
    version: Math.max(1, Number(data.version) || 1),
    fullName: truncateUtf8Bytes(data.fullName || 'بدون اسم', 100) || 'بدون اسم',
    phone: truncateUtf8Bytes(data.phone || '', 30),
    gmailAccount: truncateUtf8Bytes(data.gmailAccount || '', 254),
    company: truncateUtf8Bytes(data.company || '', 100),
    wilaya: truncateUtf8Bytes(data.wilaya || '', 50),
    commune: truncateUtf8Bytes(data.commune || '', 50),
    location: truncateUtf8Bytes(data.location || '', 100),
    businessType: validBT.includes(data.businessType) ? data.businessType : (data.businessType ? truncateUtf8Bytes(String(data.businessType), 50) : 'أخرى'),
    businessField: truncateUtf8Bytes(data.businessField || '', 50),
    status: normalizeClientStatus(data.status),
    startDate: truncateUtf8Bytes(data.startDate || '', 20),
    endDate: truncateUtf8Bytes(data.endDate || '', 20),
    renewalDate,
    ...(supportContractStatus ? { supportContractStatus } : {}),
    lastContact: truncateUtf8Bytes(data.lastContact || '', 20),
    notes: truncateUtf8Bytes(data.notes || '', 1000),
    gps: (data.gps && typeof data.gps === 'object') ? { lat: typeof data.gps.lat === 'number' ? data.gps.lat : null, lng: typeof data.gps.lng === 'number' ? data.gps.lng : null } : { lat: null, lng: null },
    score: typeof data.score === 'number' ? Math.max(0, Math.min(100, Math.round(data.score))) : 100,
    openIssuesCount,
    urgentIssuesCount,
    solvedIssuesCount,
    issuesByPriority,
    requirementsCount,
    reqsByStatus,
    programsCount,
    installationsCount,
    contactsCount,
    programNames,
    programs: rawPrograms,
    versionHistory: rawVersionHistory,
    updatedAt: data.updatedAt ? String(data.updatedAt) : new Date().toISOString()
  };
  if (Array.isArray(data.versionUpdates)) {
    doc.versionUpdates = data.versionUpdates
      .filter(u => u && typeof u === 'object')
      .slice(0, 100)
      .map(u => ({
        ...u,
        id: truncateUtf8Bytes(String(u.id || ''), 80),
        toVersion: truncateUtf8Bytes(String(u.toVersion || ''), 30)
      }));
  }
  if (data.programsPurgedAt) {
    doc.programsPurgedAt = truncateUtf8Bytes(String(data.programsPurgedAt), 40);
  }
  return doc;
}

export function validateProgram(p) {
  const objId = Number(p.id) || (Date.now() + Math.floor(Math.random() * 9999));
  const allowedVersions = [
    "V27", "V26", "V25", "V24", "V23", "V22", "V21", "v18", "v16", "v15", "R+", "arabe",
    "V18", "V16", "V15", "r+", "Arabe"
  ];
  const rawVer = String(p.version || '').trim();
  const normalizedVer = allowedVersions.includes(rawVer) ? rawVer : truncateUtf8Bytes(rawVer, 20);
  const out = {
    id: objId,
    versionNum: Math.max(1, Number(p.versionNum) || 1),
    programName: truncateUtf8Bytes(p.programName || p.product || 'غير محدد', 100) || 'غير محدد',
    platform: ["Desktop", "Mobile", "Web", "Hybrid"].includes(p.platform) ? p.platform : "Desktop",
    type: truncateUtf8Bytes(String(p.type || "أخرى"), 100) || 'أخرى',
    version: normalizedVer,
    installationsCount: Math.max(1, Number(p.installationsCount) || 1),
    startDate: truncateUtf8Bytes(p.startDate || '', 20),
    endDate: truncateUtf8Bytes(p.endDate || '', 20)
  };
  if (p.previousVersion !== undefined && p.previousVersion !== null) {
    out.previousVersion = truncateUtf8Bytes(String(p.previousVersion), 50);
  }
  if (p.lastVersionUpdate !== undefined && p.lastVersionUpdate !== null) {
    out.lastVersionUpdate = truncateUtf8Bytes(String(p.lastVersionUpdate), 20);
  }
  return out;
}

export function validateIssue(i) {
  const objId = Number(i.id) || (Date.now() + Math.floor(Math.random() * 9999));
  const out = {
    id: objId,
    version: Math.max(1, Number(i.version) || 1),
    title: truncateUtf8Bytes(i.title || 'بدون عنوان', 200) || 'بدون عنوان',
    type: ["خطأ تقني", "أداء", "استفسار", "طلب ميزة", "خطأ مستخدم", "أخرى"].includes(i.type) ? i.type : "أخرى",
    priority: ["عاجل", "عاجلة", "عالية", "متوسطة", "منخفضة"].includes(i.priority) ? (i.priority === 'عاجلة' ? 'عاجل' : i.priority) : "متوسطة",
    status: ["مفتوح", "جديد", "قيد المعالجة", "محلول", "مغلق"].includes(i.status) ? i.status : "مفتوح",
    repeatCount: Number(i.repeatCount) || 1,
    featureOpp: Boolean(i.featureOpp),
    source: ["نظام", "عميل", "سوء استخدام", "شبكة", "غير محدد"].includes(i.source) ? i.source : "غير محدد",
    confidence: typeof i.confidence === 'number' ? i.confidence : 50,
    date: truncateUtf8Bytes(i.date || '', 20),
    notes: truncateUtf8Bytes(i.notes || '', 1000),
    solution: truncateUtf8Bytes(i.solution || '', 1000)
  };
  if (i.resolvedDate) {
    out.resolvedDate = truncateUtf8Bytes(String(i.resolvedDate), 20);
  }
  return out;
}

export function validateRequirement(r) {
  const objId = Number(r.id) || (Date.now() + Math.floor(Math.random() * 9999));
  return {
    id: objId,
    version: Math.max(1, Number(r.version) || 1),
    title: truncateUtf8Bytes(r.title || 'بدون عنوان', 200) || 'بدون عنوان',
    priority: ["عاجل", "عالية", "متوسطة", "منخفضة"].includes(r.priority) ? r.priority : "متوسطة",
    status: ["مقترح", "قيد الدراسة", "مخطط", "منفذ", "مرفوض"].includes(r.status) ? r.status : "مقترح",
    impact: ["عالي", "متوسط", "منخفض"].includes(r.impact) ? r.impact : "متوسط",
    type: truncateUtf8Bytes(r.type || '', 100),
    date: truncateUtf8Bytes(r.date || '', 20),
    notes: truncateUtf8Bytes(r.notes || '', 1000)
  };
}

export function validateContact(ch) {
  const objId = Number(ch.id) || (Date.now() + Math.floor(Math.random() * 9999));
  return {
    id: objId,
    version: Math.max(1, Number(ch.version) || 1),
    note: truncateUtf8Bytes(ch.note || 'تواصل بدون ملاحظة', 2000) || 'تواصل بدون ملاحظة',
    date: truncateUtf8Bytes((ch.date || new Date().toISOString().split('T')[0]), 20)
  };
}

export function validateBackup(backup, uid) {
  if (!backup || typeof backup !== 'object' || !Array.isArray(backup.clients)) {
    throw new Error('بنية النسخة الاحتياطية غير صالحة أو لا تحتوي على قائمة عملاء.');
  }
  const normalizedClients = backup.clients.filter(Boolean).map((c) => {
    const base = validateClient(c);
    base.programs = Array.isArray(c.programs) ? c.programs.filter(Boolean).map(validateProgram) : [];
    base.issues = Array.isArray(c.issues) ? c.issues.filter(Boolean).map(validateIssue) : [];
    base.requirements = Array.isArray(c.requirements) ? c.requirements.filter(Boolean).map(validateRequirement) : [];
    base.contactHistory = Array.isArray(c.contactHistory) ? c.contactHistory.filter(Boolean).map(validateContact) : [];
    return base;
  });
  return {
    id: String(backup.id || `backup_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128),
    uid: String(uid || backup.uid || ''),
    timestamp: String(backup.timestamp || new Date().toISOString()),
    reason: truncateUtf8Bytes(String(backup.reason || 'نسخة احتياطية سحابية'), 120),
    clientCount: normalizedClients.length,
    nid: Number(backup.nid) || 100,
    stats: (backup.stats && typeof backup.stats === 'object') ? { ...backup.stats } : null,
    clients: normalizedClients
  };
}
