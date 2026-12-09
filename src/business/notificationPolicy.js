/**
 * Permission-Synchronized Notification Policy Engine for PROGILIC CRM v3
 *
 * Shared isomorphic module (browser + Node server + Vitest):
 * - Maps every CRM activity/event to exact canonical RBAC permissions
 * - Evaluates per-staff notification eligibility (active permission ALWAYS overrides user preference)
 * - Enforces sensitive PII redaction (clients.view_sensitive) and lock-screen privacy
 * - Prevents duplicate/bulk-sync notification storms (crm-sync, restore, import)
 */

export const NOTIFICATION_CATEGORIES = [
  {
    id: 'credits',
    label: 'الكريدي والمستحقات المالية',
    labelFr: 'Crédits & Créances',
    labelEn: 'Credits & Receivables',
    desc: 'إشعارات تسجيل الديون، تحصيل الدفعات، تعديل المبالغ، وتنبيهات الاستحقاق',
    requiredPerm: 'credits.view',
    sensitivityPerm: 'clients.view_sensitive',
    icon: '💳',
    defaultEnabled: true
  },
  {
    id: 'clients',
    label: 'العملاء والملفات',
    labelFr: 'Clients & Dossiers',
    labelEn: 'Clients & Profiles',
    desc: 'إضافة عملاء جدد، تعديل البيانات، تغيير الحالة، وتحديد الموقع GPS',
    requiredPerm: 'clients.view',
    sensitivityPerm: 'clients.view_sensitive',
    icon: '👥',
    defaultEnabled: true
  },
  {
    id: 'tasks',
    label: 'المهام والمتابعات',
    labelFr: 'Tâches & Suivis',
    labelEn: 'Tasks & Follow-ups',
    desc: 'المهام المسندة إليك، تحديثات الحالة، وإنجاز المهام اليومية',
    requiredPerm: 'tasks.view',
    icon: '✅',
    defaultEnabled: true
  },
  {
    id: 'issues',
    label: 'الدعم الفني والأعطال',
    labelFr: 'Support Technique & Tickets',
    labelEn: 'Support & Technical Issues',
    desc: 'بلاغات الأعطال الجديدة، الحالات العاجلة، وحل وإغلاق التذاكر',
    requiredPerm: 'issues.view',
    icon: '🐛',
    defaultEnabled: true
  },
  {
    id: 'programs',
    label: 'البرامج والتراخيص',
    labelFr: 'Logiciels & Licences',
    labelEn: 'Programs & Licenses',
    desc: 'تسجيل تراخيص برامج جديدة، ترقية الإصدارات، وتعديل المحطات',
    requiredPerm: 'programs.view',
    icon: '📦',
    defaultEnabled: true
  },
  {
    id: 'requirements',
    label: 'طلبات الميزات والتطوير',
    labelFr: 'Demandes & Fonctionnalités',
    labelEn: 'Feature Requests & Backlog',
    desc: 'مقترحات تطوير النظام الجديدة وتغييرات مسار التنفيذ',
    requiredPerm: 'features.view',
    secondaryPerm: 'backlog.view',
    icon: '💡',
    defaultEnabled: true
  },
  {
    id: 'contacts',
    label: 'سجل التواصل والمكالمات',
    labelFr: 'Historique de Contacts',
    labelEn: 'Contacts & Call Logs',
    desc: 'تسجيل مكالمات أو زيارات ميدانية جديدة مع العملاء',
    requiredPerm: 'contacts.view_history',
    secondaryPerm: 'clients.view_contact_history',
    sensitivityPerm: 'clients.view_sensitive',
    icon: '📞',
    defaultEnabled: true
  },
  {
    id: 'admin',
    label: 'الإدارة والأمان والنسخ الاحتياطي',
    labelFr: 'Administration & Sécurité',
    labelEn: 'Governance, Backups & Security',
    desc: 'إدارة الموظفين، تعديل الصلاحيات، النسخ الاحتياطي، واستيراد/تصفية البيانات',
    requiredPerm: 'users.view',
    anyOfPerms: ['users.view', 'permissions.view', 'backup.view', 'system.purge'],
    icon: '👑',
    defaultEnabled: true
  }
];

export const DEFAULT_NOTIFICATION_PREFS = {
  credits: true,
  clients: true,
  tasks: true,
  issues: true,
  programs: true,
  requirements: true,
  contacts: true,
  admin: true,
  muteSensitiveOnLockScreen: true,
  soundEnabled: true
};

const DOT_TO_CAMEL_FALLBACK = {
  'clients.view': 'canViewClients',
  'clients.create': 'canAddClients',
  'clients.edit': 'canEditClients',
  'clients.delete': 'canDeleteClients',
  'clients.export': 'canExportData',
  'programs.view': 'canManagePrograms',
  'programs.manage_licenses': 'canManageLicenses',
  'issues.view': 'canManageIssues',
  'features.view': 'canManageRequirements',
  'contacts.view_history': 'canManageContacts',
  'dashboard.view': 'canViewDashboard',
  'analytics.view': 'canAccessAi',
  'users.view': 'canManageEmployees',
  'permissions.view': 'canManageEmployees',
  'backup.view': 'canManageBackups'
};

export function isGerantStaff(staff) {
  if (!staff || typeof staff !== 'object') return false;
  if (staff.status === 'معطل' || staff.status === 'inactive') return false;
  return (
    String(staff.role || '').toUpperCase() === 'GERANT' ||
    staff.id === 'gerant' ||
    staff.id === 'gerant-1'
  );
}

/**
 * Mirrors store.js hasPermission() deterministically for any staff object (client or server).
 */
export function staffHasPermission(staff, permKey) {
  if (!staff || typeof staff !== 'object') return false;
  if (staff.status === 'معطل' || staff.status === 'inactive') return false;
  if (isGerantStaff(staff)) return true;
  if (!permKey) return false;

  const perms = staff.permissions || {};
  if (typeof perms[permKey] === 'boolean') {
    return perms[permKey];
  }

  const legacyKey = DOT_TO_CAMEL_FALLBACK[permKey];
  if (legacyKey && typeof perms[legacyKey] === 'boolean') {
    return perms[legacyKey];
  }
  return false;
}

export function getAllowedNotificationCategoriesForStaff(staff) {
  if (!staff) return [];
  return NOTIFICATION_CATEGORIES.filter((cat) => {
    if (staffHasPermission(staff, cat.requiredPerm)) return true;
    if (cat.secondaryPerm && staffHasPermission(staff, cat.secondaryPerm)) return true;
    if (Array.isArray(cat.anyOfPerms) && cat.anyOfPerms.some((p) => staffHasPermission(staff, p))) return true;
    return false;
  });
}

export const ACTIVITY_RULE_MAP = {
  // Credits
  CREDIT_ADDED: { category: 'credits', requiredPerm: 'credits.view', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'credits', deepLinkTab: '', priority: 'high' },
  CREDIT_UPDATED: { category: 'credits', requiredPerm: 'credits.view', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'credits', deepLinkTab: '', priority: 'normal' },
  CREDIT_PAYMENT_RECORDED: { category: 'credits', requiredPerm: 'credits.view', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'credits', deepLinkTab: '', priority: 'high' },
  CREDIT_DELETED: { category: 'credits', requiredPerm: 'credits.view', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'credits', deepLinkTab: '', priority: 'high' },

  // Clients
  CLIENT_CREATED: { category: 'clients', requiredPerm: 'clients.view', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'detail', deepLinkTab: 'overview', priority: 'normal' },
  CLIENT_EDITED: { category: 'clients', requiredPerm: 'clients.view', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'detail', deepLinkTab: 'overview', priority: 'normal' },
  CLIENT_DELETED: { category: 'clients', requiredPerm: 'clients.view', secondaryPerm: 'clients.delete', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'list', deepLinkTab: '', priority: 'high' },
  CLIENTS_STATUS_CLASSIFIED: { category: 'clients', requiredPerm: 'clients.view', secondaryPerm: 'clients.cleanup', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'list', deepLinkTab: '', priority: 'normal' },
  GPS_CAPTURED: { category: 'clients', requiredPerm: 'clients.view', secondaryPerm: 'clients.gps', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'detail', deepLinkTab: 'overview', priority: 'normal' },

  // Programs
  PROGRAM_ADDED: { category: 'programs', requiredPerm: 'programs.view', deepLinkView: 'detail', deepLinkTab: 'programs', priority: 'normal' },
  PROGRAM_EDITED: { category: 'programs', requiredPerm: 'programs.view', deepLinkView: 'detail', deepLinkTab: 'programs', priority: 'normal' },
  PROGRAM_VERSION_UPDATED: { category: 'programs', requiredPerm: 'programs.view', deepLinkView: 'detail', deepLinkTab: 'programs', priority: 'normal' },
  PROGRAM_DELETED: { category: 'programs', requiredPerm: 'programs.view', deepLinkView: 'detail', deepLinkTab: 'programs', priority: 'high' },

  // Issues
  ISSUE_ADDED: { category: 'issues', requiredPerm: 'issues.view', deepLinkView: 'detail', deepLinkTab: 'issues', priority: 'high' },
  ISSUE_EDITED: { category: 'issues', requiredPerm: 'issues.view', deepLinkView: 'detail', deepLinkTab: 'issues', priority: 'normal' },
  ISSUE_RESOLVED: { category: 'issues', requiredPerm: 'issues.view', deepLinkView: 'detail', deepLinkTab: 'issues', priority: 'normal' },
  ISSUE_DELETED: { category: 'issues', requiredPerm: 'issues.view', deepLinkView: 'detail', deepLinkTab: 'issues', priority: 'high' },

  // Requirements / Backlog
  REQUIREMENT_ADDED: { category: 'requirements', requiredPerm: 'features.view', secondaryPerm: 'backlog.view', deepLinkView: 'detail', deepLinkTab: 'requirements', priority: 'normal' },
  REQUIREMENT_EDITED: { category: 'requirements', requiredPerm: 'features.view', secondaryPerm: 'backlog.view', deepLinkView: 'detail', deepLinkTab: 'requirements', priority: 'normal' },
  REQUIREMENT_DELETED: { category: 'requirements', requiredPerm: 'features.view', secondaryPerm: 'backlog.view', deepLinkView: 'detail', deepLinkTab: 'requirements', priority: 'normal' },

  // Contacts
  CONTACT_ADDED: { category: 'contacts', requiredPerm: 'contacts.view_history', secondaryPerm: 'clients.view_contact_history', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'detail', deepLinkTab: 'contacts', priority: 'normal' },
  CONTACT_DELETED: { category: 'contacts', requiredPerm: 'contacts.view_history', secondaryPerm: 'clients.view_contact_history', sensitivityPerm: 'clients.view_sensitive', deepLinkView: 'detail', deepLinkTab: 'contacts', priority: 'normal' },

  // Tasks
  TASK_ADDED: { category: 'tasks', requiredPerm: 'tasks.view', deepLinkView: 'tasks', deepLinkTab: '', priority: 'high', routeToAssignee: true },
  TASK_UPDATED: { category: 'tasks', requiredPerm: 'tasks.view', deepLinkView: 'tasks', deepLinkTab: '', priority: 'normal', routeToAssignee: true },
  TASK_COMPLETED: { category: 'tasks', requiredPerm: 'tasks.view', deepLinkView: 'tasks', deepLinkTab: '', priority: 'normal', routeToAssignee: true },
  TASK_DELETED: { category: 'tasks', requiredPerm: 'tasks.view', deepLinkView: 'tasks', deepLinkTab: '', priority: 'normal', routeToAssignee: true },

  // Backups / Governance / Security
  BACKUP_CREATED: { category: 'admin', requiredPerm: 'backup.view', deepLinkView: 'dashboard', deepLinkTab: '', priority: 'normal' },
  BACKUP_RESTORED: { category: 'admin', requiredPerm: 'backup.view', deepLinkView: 'dashboard', deepLinkTab: '', priority: 'urgent' },
  BACKUP_DELETED: { category: 'admin', requiredPerm: 'backup.view', deepLinkView: 'dashboard', deepLinkTab: '', priority: 'high' },
  DATA_IMPORTED: { category: 'admin', requiredPerm: 'backup.view', secondaryPerm: 'data.import', deepLinkView: 'list', deepLinkTab: '', priority: 'high' },
  DATA_EXPORTED: { category: 'admin', requiredPerm: 'backup.view', deepLinkView: 'dashboard', deepLinkTab: '', priority: 'normal' },

  STAFF_ADDED: { category: 'admin', requiredPerm: 'users.view', secondaryPerm: 'permissions.view', deepLinkView: 'employees', deepLinkTab: '', priority: 'high' },
  STAFF_EDITED: { category: 'admin', requiredPerm: 'permissions.view', secondaryPerm: 'users.view', deepLinkView: 'employees', deepLinkTab: '', priority: 'normal' },
  STAFF_DELETED: { category: 'admin', requiredPerm: 'users.view', secondaryPerm: 'permissions.view', deepLinkView: 'employees', deepLinkTab: '', priority: 'urgent' },

  SYSTEM_PURGE: { category: 'admin', requiredPerm: 'system.purge', deepLinkView: 'dashboard', deepLinkTab: '', priority: 'urgent' }
};

export function isKnownActivityType(type) {
  const key = String(type || '').toUpperCase().trim();
  return Boolean(key && ACTIVITY_RULE_MAP[key]);
}

export function getNotificationRuleForActivityType(type) {
  const key = String(type || '').toUpperCase().trim();
  if (key && ACTIVITY_RULE_MAP[key]) {
    return { ...ACTIVITY_RULE_MAP[key], known: true };
  }
  return {
    category: 'system',
    requiredPerm: 'dashboard.view',
    deepLinkView: 'dashboard',
    deepLinkTab: '',
    priority: 'normal',
    known: false
  };
}

/**
 * Redacts phone numbers, email addresses, and RIB/CCP strings from text when
 * the viewer lacks sensitive data permissions or lock-screen privacy mode is enabled.
 */
export function redactSensitiveNotificationText(text, fallbackSafe = '') {
  const raw = String(text || '').trim();
  if (!raw && fallbackSafe) return String(fallbackSafe).slice(0, 500);
  if (!raw) return 'تحديث جديد في PROGILIC CRM';

  let out = raw;
  // Redact email addresses
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[بريد محمي]');
  // Redact monetary amounts (e.g. 45,000 دج, +20000 DA, 1500.50 DZD)
  out = out.replace(/(?:[+-]?\d[\d.,\s]*\s*(?:دج|DA|DZD)(?=$|[\s.,،؛:()\]|])|(?:دج|DA|DZD)\s*[+-]?\d[\d.,\s]*)/gi, '[مبلغ محمي]');
  // Redact phone / CCP / RIB long digit sequences (8+ digits or Algerian 05/06/07/02 numbers)
  out = out.replace(/(?:\+?213[\s-]?\d[\d\s-]{6,14}|\b0[235679]\d(?:[\s.-]?\d{2,3}){3,4}\b|\b\d{8,24}\b)/g, '••••••');
  return out.slice(0, 500);
}

/**
 * Core Eligibility Gate:
 * Evaluates whether a specific staff member (with their live RBAC permissions & device prefs)
 * is allowed to receive a given notification descriptor.
 */
export function evaluateStaffNotificationEligibility(staff, notif, devicePrefs = null, options = {}) {
  if (!staff || typeof staff !== 'object') {
    return { eligible: false, reason: 'missing_staff', redactSensitive: true };
  }
  if (staff.status === 'معطل' || staff.status === 'inactive') {
    return { eligible: false, reason: 'disabled_staff', redactSensitive: true };
  }
  if (!notif || typeof notif !== 'object') {
    return { eligible: false, reason: 'missing_notification', redactSensitive: true };
  }

  const staffId = String(staff.id || '');
  const actorStaffId = String(notif.actorStaffId || '');
  if (!options.allowSelf && actorStaffId && staffId && staffId === actorStaffId) {
    return { eligible: false, reason: 'actor_excluded', redactSensitive: false };
  }

  const gerant = isGerantStaff(staff);
  const reqPerm = notif.requiredPerm || '';
  const secPerm = notif.secondaryPerm || '';

  // Strict RBAC gate: active CRM permission is mandatory unless GERANT
  const hasRequired = gerant || (reqPerm ? staffHasPermission(staff, reqPerm) : true);
  const hasSecondary = Boolean(secPerm && staffHasPermission(staff, secPerm));
  if (!hasRequired && !hasSecondary) {
    return { eligible: false, reason: 'missing_permission', redactSensitive: true };
  }

  // Scope routing for targeted events (e.g., assigned tasks)
  const targetStaffIds = Array.isArray(notif.targetStaffIds)
    ? notif.targetStaffIds.map((x) => String(x)).filter(Boolean)
    : [];
  if (notif.category === 'tasks' && targetStaffIds.length > 0) {
    const isTargeted = targetStaffIds.includes(staffId);
    const isAssignerOrSupervisor = gerant || staffHasPermission(staff, 'tasks.assign');
    if (!isTargeted && !isAssignerOrSupervisor) {
      return { eligible: false, reason: 'not_task_assignee', redactSensitive: false };
    }
  }

  // Personal category preference (can only mute an already-permitted category)
  const prefs = { ...DEFAULT_NOTIFICATION_PREFS, ...(devicePrefs || {}) };
  const cat = notif.category || 'system';
  if (cat !== 'system' && prefs[cat] === false && !options.ignorePreferences) {
    return { eligible: false, reason: 'muted_by_preference', redactSensitive: false };
  }

  const sensitivityPerm = notif.sensitivityPerm || '';
  const hasSensitiveAccess = !sensitivityPerm || gerant || staffHasPermission(staff, sensitivityPerm);
  const lockScreenPrivacy = options.forLockScreen === true && prefs.muteSensitiveOnLockScreen !== false;

  return {
    eligible: true,
    reason: 'authorized',
    redactSensitive: !hasSensitiveAccess || lockScreenPrivacy
  };
}

/**
 * Converts a live CRM activity event into a sanitized NotificationItem payload.
 * Returns null for bulk/historical sync sources (crm-sync, migration) so users are never spammed.
 */
export function buildNotificationFromActivity(activity, tenantId, options = {}) {
  if (!activity || !activity.type) return null;

  const source = String(activity.source || '').toLowerCase();
  if (source === 'crm-sync' || source === 'migration') {
    return null;
  }

  const type = String(activity.type).toUpperCase().trim();
  const rule = getNotificationRuleForActivityType(type);
  if (!rule.known) {
    return null;
  }
  const meta = activity.meta || {};

  const actorStaffId = String(meta.actorStaffId || activity.userId || '').trim() || 'unknown_actor';
  const actorName = String(activity.userName || 'مستخدم CRM').slice(0, 100);
  const clientId = activity.clientId !== null && activity.clientId !== undefined && Number.isFinite(Number(activity.clientId))
    ? Number(activity.clientId)
    : null;
  const clientName = String(activity.clientName || meta.clientName || '').trim().slice(0, 100);

  let priority = rule.priority || 'normal';
  const rawPrio = String(meta.priority || activity.description || '');
  if (type === 'ISSUE_ADDED' && (rawPrio.includes('عاجل') || rawPrio.includes('عاجلة'))) {
    priority = 'urgent';
  }

  const targetStaffIds = [];
  if (meta.assignedStaffId) targetStaffIds.push(String(meta.assignedStaffId));
  if (Array.isArray(meta.targetStaffIds)) {
    meta.targetStaffIds.forEach((id) => {
      const s = String(id || '').trim();
      if (s && !targetStaffIds.includes(s)) targetStaffIds.push(s);
    });
  }

  const safeTitle = String(activity.title || 'تحديث جديد في PROGILIC CRM').trim().slice(0, 200);
  const rawBody = `${actorName}: ${String(activity.description || safeTitle).trim()}`.slice(0, 500);

  const containsSensitivePayload = Boolean(
    rule.sensitivityPerm ||
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(`${safeTitle} ${rawBody}`) ||
    /(?:\+?213[\s-]?\d[\d\s-]{6,14}|\b0[235679]\d(?:[\s.-]?\d{2,3}){3,4}\b|\b\d{8,24}\b)/.test(`${safeTitle} ${rawBody}`) ||
    /\d[\d.,\s]*\s*(?:دج|DA|DZD)/i.test(`${safeTitle} ${rawBody}`)
  );

  let safeBody = '';
  if (rule.category === 'credits') {
    safeBody = `${actorName} قام بتحديث سجل مالي${clientName ? ` للعميل (${clientName})` : ''}`.slice(0, 500);
  } else {
    safeBody = redactSensitiveNotificationText(rawBody, `${actorName}: ${safeTitle}`);
  }

  const effectiveSensitivityPerm = rule.sensitivityPerm || (containsSensitivePayload ? 'clients.view_sensitive' : '');

  const activityId = activity.id ? String(activity.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) : '';

  const entityId = String(
    meta.creditId || meta.taskId || meta.issueId || meta.programId || meta.reqId || meta.contactId || meta.backupId || meta.targetStaffId || ''
  ).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);

  const notifId = String(
    options.notificationId ||
    (activityId ? `ntf_${activityId}` : `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`)
  )
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);

  // Deduplicate identical network retries of the exact same activity while allowing distinct consecutive actions
  const idempotencyKey = String(
    options.idempotencyKey || activity.id || `${type}_${entityId || clientId || 'global'}_${actorStaffId}_${Date.now()}`
  ).slice(0, 160);

  let deepLinkView = rule.deepLinkView || 'dashboard';
  if (deepLinkView === 'detail' && !clientId) {
    deepLinkView = 'list';
  }

  return {
    id: notifId,
    uid: String(tenantId || activity.actorUid || ''),
    activityId,
    idempotencyKey,
    type,
    category: rule.category,
    requiredPerm: rule.requiredPerm,
    ...(rule.secondaryPerm ? { secondaryPerm: rule.secondaryPerm } : {}),
    ...(effectiveSensitivityPerm ? { sensitivityPerm: effectiveSensitivityPerm } : {}),
    actorStaffId,
    actorName,
    targetStaffIds,
    targetDepartment: String(meta.department || '').slice(0, 60),
    title: safeTitle,
    body: rawBody,
    safeBody,
    deepLinkView,
    deepLinkTab: String(rule.deepLinkTab || '').slice(0, 40),
    clientId,
    entityId,
    priority,
    readByStaffIds: [],
    dismissedByStaffIds: [],
    createdAt: String(activity.timestamp || new Date().toISOString()).slice(0, 40)
  };
}

/**
 * Live RBAC filter for rendering notifications inside the CRM Notification Center.
 * Immediately hides any notification whose category/permission was revoked from staffMember.
 */
export function filterNotificationsForStaff(notifications, staffMember, options = {}) {
  if (!Array.isArray(notifications) || !staffMember) return [];
  const staffId = String(staffMember.id || '');
  const result = [];

  for (const n of notifications) {
    if (!n) continue;
    const dismissed = Array.isArray(n.dismissedByStaffIds) ? n.dismissedByStaffIds.map(String) : [];
    if (dismissed.includes(staffId)) continue;

    const evalRes = evaluateStaffNotificationEligibility(staffMember, n, null, {
      ignorePreferences: true,
      allowSelf: Boolean(options.includeOwnActions),
      forLockScreen: false
    });
    if (!evalRes.eligible) continue;

    const readBy = Array.isArray(n.readByStaffIds) ? n.readByStaffIds.map(String) : [];
    result.push({
      ...n,
      displayTitle: evalRes.redactSensitive ? redactSensitiveNotificationText(n.title) : n.title,
      displayBody: evalRes.redactSensitive ? (n.safeBody || redactSensitiveNotificationText(n.body)) : n.body,
      isRead: readBy.includes(staffId)
    });
  }

  return result.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}
