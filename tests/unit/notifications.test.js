// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildNotificationFromActivity,
  evaluateStaffNotificationEligibility,
  filterNotificationsForStaff,
  getAllowedNotificationCategoriesForStaff,
  redactSensitiveNotificationText
} from '../../src/business/notificationPolicy.js';
import {
  sanitizePushDeviceForFirestore,
  sanitizeNotificationForFirestore
} from '../../src/firebase/service.js';
import {
  setCurrentUser,
  setCurrentStaffUser,
  setStaffUsers,
  updateState
} from '../../src/state/store.js';
import {
  renderNotificationCenterModal,
  renderNotificationSettingsModal
} from '../../src/presentation/render-notifications.js';

describe('Permission-Synchronized Push Notification Policy, Sanitization & UI', () => {
  const gerant = {
    id: 'gerant',
    role: 'GERANT',
    status: 'نشط',
    fullName: 'المدير العام',
    permissions: {}
  };

  const accountant = {
    id: 'staff-acc',
    role: 'employee',
    status: 'نشط',
    fullName: 'محاسبة الكريدي',
    permissions: {
      'credits.view': true,
      'clients.view': true,
      'clients.view_sensitive': false,
      'tasks.view': false,
      'issues.view': false
    }
  };

  const techStaff = {
    id: 'staff-tech',
    role: 'employee',
    status: 'نشط',
    fullName: 'تقني الدعم',
    permissions: {
      'credits.view': false,
      'clients.view': true,
      'clients.view_sensitive': true,
      'issues.view': true,
      'tasks.view': true,
      'tasks.assign': false
    }
  };

  const disabledStaff = {
    id: 'staff-off',
    role: 'employee',
    status: 'معطل',
    fullName: 'موظف معطل',
    permissions: {
      'credits.view': true,
      'clients.view': true
    }
  };

  beforeEach(() => {
    localStorage.clear();
    setCurrentUser({ uid: 'tenant-ntf-1', email: 'admin@progilic.dz', role: 'gerant', isEmployee: false });
    setStaffUsers([gerant, accountant, techStaff, disabledStaff], 'tenant-ntf-1');
    setCurrentStaffUser(techStaff, 'tenant-ntf-1');
    updateState({
      notifications: [],
      pushDevices: [],
      notifFilter: 'all',
      notifCategoryFilter: 'all',
      pushPermissionState: 'default',
      pushSubscribedOnDevice: false
    });
  });

  it('prevents notification storms for bulk crm-sync and migration sources', () => {
    const syncAct = {
      id: 'act-sync-1',
      type: 'CLIENT_CREATED',
      title: 'مزامنة عميل',
      description: 'مزامنة خلفية',
      source: 'crm-sync',
      userId: 'gerant'
    };
    const migAct = { ...syncAct, id: 'act-mig-1', source: 'migration' };
    expect(buildNotificationFromActivity(syncAct, 'tenant-ntf-1')).toBeNull();
    expect(buildNotificationFromActivity(migAct, 'tenant-ntf-1')).toBeNull();
  });

  it('enforces exact RBAC parity: blocks credit notifications for staff without credits.view even if personal pref is true', () => {
    const creditNotif = buildNotificationFromActivity({
      id: 'act-crd-1',
      clientId: 101,
      clientName: 'مؤسسة الأمل',
      type: 'CREDIT_ADDED',
      title: 'تسجيل كريدي جديد: 45,000 دج',
      description: 'المبلغ: 45,000 دج | هاتف: 0555123456 | CCP: 002145789654',
      source: 'online-crm',
      userId: 'gerant',
      userName: 'المدير العام',
      meta: { creditId: 'crd_1' }
    }, 'tenant-ntf-1');

    expect(creditNotif.category).toBe('credits');
    expect(creditNotif.requiredPerm).toBe('credits.view');

    // Tech staff lacks credits.view -> blocked even if user preference enables credits
    const techEval = evaluateStaffNotificationEligibility(techStaff, creditNotif, { credits: true });
    expect(techEval.eligible).toBe(false);
    expect(techEval.reason).toBe('missing_permission');

    // Accountant has credits.view -> allowed, and sensitive financial/phone details redacted due to clients.view_sensitive=false
    const accEval = evaluateStaffNotificationEligibility(accountant, creditNotif, { credits: true });
    expect(accEval.eligible).toBe(true);
    expect(accEval.redactSensitive).toBe(true);

    // Disabled staff -> always blocked
    const offEval = evaluateStaffNotificationEligibility(disabledStaff, creditNotif, { credits: true });
    expect(offEval.eligible).toBe(false);
    expect(offEval.reason).toBe('disabled_staff');

    // Actor excluded from their own action unless allowSelf
    const selfEval = evaluateStaffNotificationEligibility(gerant, creditNotif, { credits: true });
    expect(selfEval.eligible).toBe(false);
    expect(selfEval.reason).toBe('actor_excluded');
  });

  it('immediately revokes visibility in filterNotificationsForStaff and preferences when CRM permission is removed', () => {
    const creditNotif = buildNotificationFromActivity({
      id: 'act-crd-2',
      clientId: 101,
      clientName: 'شركة الشفاء',
      type: 'CREDIT_PAYMENT_RECORDED',
      title: 'تحصيل دفعة مالية',
      description: 'تحصيل مبلغ 20,000 دج',
      source: 'online-crm',
      userId: 'gerant',
      userName: 'المدير العام'
    }, 'tenant-ntf-1');

    // Initially accountant sees it
    expect(filterNotificationsForStaff([creditNotif], accountant)).toHaveLength(1);
    expect(getAllowedNotificationCategoriesForStaff(accountant).some((c) => c.id === 'credits')).toBe(true);

    // Permission revoked live
    const revokedAccountant = {
      ...accountant,
      permissions: { ...accountant.permissions, 'credits.view': false }
    };
    expect(filterNotificationsForStaff([creditNotif], revokedAccountant)).toHaveLength(0);
    expect(getAllowedNotificationCategoriesForStaff(revokedAccountant).some((c) => c.id === 'credits')).toBe(false);
  });

  it('routes targeted task notifications only to assigned staff, task supervisors, and gerant', () => {
    const taskNotif = buildNotificationFromActivity({
      id: 'act-task-1',
      clientId: 202,
      clientName: 'متجر السلام',
      type: 'TASK_ADDED',
      title: 'إنشاء مهمة متابعة: اتصال بالعميل',
      description: 'متابعة عرض السعر',
      source: 'online-crm',
      userId: 'gerant',
      userName: 'المدير العام',
      meta: { taskId: 'task_99', assignedStaffId: 'staff-tech', department: 'technique' }
    }, 'tenant-ntf-1');

    const otherTechWithTasksView = {
      id: 'staff-other-tech',
      role: 'employee',
      status: 'نشط',
      permissions: { 'tasks.view': true, 'tasks.assign': false }
    };
    const supervisorWithAssign = {
      id: 'staff-sup',
      role: 'employee',
      status: 'نشط',
      permissions: { 'tasks.view': true, 'tasks.assign': true }
    };

    expect(evaluateStaffNotificationEligibility(techStaff, taskNotif).eligible).toBe(true);
    expect(evaluateStaffNotificationEligibility(supervisorWithAssign, taskNotif).eligible).toBe(true);
    expect(evaluateStaffNotificationEligibility(otherTechWithTasksView, taskNotif).eligible).toBe(false);
    expect(evaluateStaffNotificationEligibility(otherTechWithTasksView, taskNotif).reason).toBe('not_task_assignee');
  });

  it('redacts Algerian phones, emails, and CCP/RIB strings when lock-screen privacy is enabled', () => {
    const raw = 'اتصل بالعميل 0550112233 أو +213 661 22 33 44 أو بريد test@progilic.dz حساب 00799999001234567890';
    const redacted = redactSensitiveNotificationText(raw);
    expect(redacted).not.toContain('0550112233');
    expect(redacted).not.toContain('661 22 33 44');
    expect(redacted).not.toContain('test@progilic.dz');
    expect(redacted).not.toContain('00799999001234567890');

    const clientNotif = buildNotificationFromActivity({
      id: 'act-cli-1',
      clientId: 303,
      clientName: 'مؤسسة النجاح',
      type: 'CLIENT_CREATED',
      title: 'إضافة عميل جديد',
      description: raw,
      source: 'online-crm',
      userId: 'gerant',
      userName: 'المدير العام'
    }, 'tenant-ntf-1');

    // Lock screen redacts even when staff has clients.view_sensitive
    const lockEval = evaluateStaffNotificationEligibility(techStaff, clientNotif, { muteSensitiveOnLockScreen: true }, { forLockScreen: true });
    expect(lockEval.eligible).toBe(true);
    expect(lockEval.redactSensitive).toBe(true);
  });

  it('sanitizes pushDevices and notification documents strictly for Firestore schema', () => {
    const cleanDevice = sanitizePushDeviceForFirestore({
      id: 'dev test/123',
      staffId: 'staff-tech',
      staffName: 'تقني الدعم',
      active: true,
      platform: 'Android',
      permissionState: 'invalid-enum',
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
        keys: { p256dh: 'k1', auth: 'k2' }
      },
      prefs: { credits: true, muteSensitiveOnLockScreen: false }
    }, 'tenant-ntf-1');

    expect(cleanDevice.id).toBe('dev_test_123');
    expect(cleanDevice.uid).toBe('tenant-ntf-1');
    expect(cleanDevice.permissionState).toBe('default');
    expect(cleanDevice.endpoint).toBe('https://fcm.googleapis.com/fcm/send/abc');
    expect(cleanDevice.prefs.muteSensitiveOnLockScreen).toBe(false);

    const cleanNotif = sanitizeNotificationForFirestore({
      id: 'ntf/1',
      category: 'unknown-cat',
      priority: 'extreme',
      title: 'تنبيه جديد',
      body: 'تفاصيل التنبيه',
      safeBody: 'تنبيه آمن'
    }, 'tenant-ntf-1');

    expect(cleanNotif.id).toBe('ntf_1');
    expect(cleanNotif.category).toBe('system');
    expect(cleanNotif.priority).toBe('normal');
  });

  it('renders only RBAC-permitted categories and notifications in Notification Center & Settings modals', () => {
    const creditNotif = buildNotificationFromActivity({
      id: 'act-crd-ui',
      clientId: 101,
      clientName: 'عميل سري',
      type: 'CREDIT_ADDED',
      title: 'إشعار كريدي سري',
      description: 'مبلغ 100000 دج',
      source: 'online-crm',
      userId: 'gerant',
      userName: 'المدير العام'
    }, 'tenant-ntf-1');

    const issueNotif = buildNotificationFromActivity({
      id: 'act-iss-ui',
      clientId: 101,
      clientName: 'عميل الدعم',
      type: 'ISSUE_ADDED',
      title: 'بلاغ عطل طارئ في النظام',
      description: 'توقف المزامنة',
      source: 'online-crm',
      userId: 'gerant',
      userName: 'المدير العام'
    }, 'tenant-ntf-1');

    updateState({ notifications: [creditNotif, issueNotif] });

    // Tech staff has issues.view & tasks.view, NOT credits.view
    // In-CRM notification feed is removed: both center alias and settings modal show external push preferences only
    const centerHtml = renderNotificationCenterModal();
    expect(centerHtml).not.toContain('بلاغ عطل طارئ في النظام');
    expect(centerHtml).not.toContain('إشعار كريدي سري');
    expect(centerHtml).toContain('الدعم الفني والأعطال');
    expect(centerHtml).not.toContain('الكريدي والمستحقات المالية');

    const settingsHtml = renderNotificationSettingsModal();
    expect(settingsHtml).toContain('الدعم الفني والأعطال');
    expect(settingsHtml).toContain('المهام والمتابعات');
    expect(settingsHtml).not.toContain('الكريدي والمستحقات المالية');
    expect(settingsHtml).not.toContain('← مركز الإشعارات');
  });

  it('excludes actor across ALL of their devices while delivering to multiple devices of authorized colleagues', () => {
    const editNotif = buildNotificationFromActivity({
      id: '1796507938795-hu2r3890',
      clientId: 555,
      clientName: 'KINAN Abdelkader',
      type: 'CLIENT_EDITED',
      title: 'تعديل بيانات العميل',
      description: 'تم تعديل: ملاحظات (الجديد: "تم الاتصال").',
      source: 'online-crm',
      userId: 'staff-tech',
      userName: 'أحمد'
    }, 'tenant-ntf-1');

    // Actor (staff-tech) must be excluded across ALL their devices (PC + Mobile) and Notification Center
    const actorPcEval = evaluateStaffNotificationEligibility(techStaff, editNotif, { clients: true }, { allowSelf: false, forLockScreen: true });
    const actorPhoneEval = evaluateStaffNotificationEligibility(techStaff, editNotif, { clients: true }, { allowSelf: false, forLockScreen: false });
    expect(actorPcEval.eligible).toBe(false);
    expect(actorPcEval.reason).toBe('actor_excluded');
    expect(actorPhoneEval.eligible).toBe(false);
    expect(actorPhoneEval.reason).toBe('actor_excluded');
    expect(filterNotificationsForStaff([editNotif], techStaff)).toHaveLength(0);

    // Authorized colleague (accountant has clients.view) receives across all their devices
    const colleagueDevice1 = evaluateStaffNotificationEligibility(accountant, editNotif, { clients: true }, { allowSelf: false, forLockScreen: true });
    const colleagueDevice2 = evaluateStaffNotificationEligibility(accountant, editNotif, { clients: true }, { allowSelf: false, forLockScreen: true });
    expect(colleagueDevice1.eligible).toBe(true);
    expect(colleagueDevice2.eligible).toBe(true);

    // Gerant (not the actor here) also sees it in Notification Center
    const visibleForGerant = filterNotificationsForStaff([editNotif], gerant);
    expect(visibleForGerant).toHaveLength(1);
    expect(visibleForGerant[0].title).toBe('تعديل بيانات العميل');
  });

  it('never defaults missing actor identity to gerant and redacts monetary amounts & phones', () => {
    const missingActorNotif = buildNotificationFromActivity({
      id: 'act-no-actor',
      clientId: 12,
      clientName: 'عميل',
      type: 'TASK_ADDED',
      title: 'متابعة تحصيل كريدي: عميل (45,000 دج)',
      description: 'هاتف: 0555112233 | المتبقي: 45,000 دج',
      source: 'online-crm',
      userId: '',
      userName: ''
    }, 'tenant-ntf-1');

    expect(missingActorNotif.actorStaffId).toBe('unknown_actor');
    expect(missingActorNotif.actorStaffId).not.toBe('gerant');
    expect(missingActorNotif.sensitivityPerm).toBe('clients.view_sensitive');
    expect(missingActorNotif.safeBody).not.toContain('45,000');
    expect(missingActorNotif.safeBody).not.toContain('0555112233');

    const cleanNotif = sanitizeNotificationForFirestore({
      id: 'ntf_no_actor',
      title: 'تنبيه',
      body: 'تفاصيل'
    }, 'tenant-ntf-1');
    expect(cleanNotif.actorStaffId).toBe('unknown_actor');
    expect(cleanNotif.actorStaffId).not.toBe('gerant');

    // Canonical clients.view_contact_history also grants contacts notifications
    const contactOnlyStaff = {
      id: 'staff-ch',
      role: 'employee',
      status: 'نشط',
      permissions: { 'clients.view_contact_history': true }
    };
    const contactNotif = buildNotificationFromActivity({
      id: 'act-ch-1',
      type: 'CONTACT_ADDED',
      title: 'تسجيل مكالمة',
      description: 'مكالمة متابعة',
      userId: 'staff-tech'
    }, 'tenant-ntf-1');
    expect(evaluateStaffNotificationEligibility(contactOnlyStaff, contactNotif).eligible).toBe(true);
  });

  it('removes in-CRM bell unread badges and opens external push settings directly', async () => {
    const { subscribe } = await import('../../src/state/store.js');
    const { R } = await import('../../src/presentation/render-core.js');
    subscribe(R);
    document.body.innerHTML = '<div id="app"></div>';
    setCurrentUser({ uid: 'tenant-ntf-1', email: 'admin@progilic.dz', emailVerified: true, role: 'gerant', isEmployee: false });
    setCurrentStaffUser(gerant, 'tenant-ntf-1');
    updateState({
      view: 'dashboard',
      showStaffPortal: false,
      notifications: [
        { id: 'n-unread', category: 'clients', requiredPerm: 'clients.view', readByStaffIds: [], dismissedByStaffIds: [] }
      ]
    });
    R();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const bellBtn = document.querySelector('.bell-btn');
    expect(bellBtn).toBeTruthy();
    expect(bellBtn.getAttribute('onclick')).toBe('openNotificationSettings()');
    expect(bellBtn.querySelector('.bell-count')).toBeNull();
    expect(bellBtn.querySelector('.bell-dot')).toBeNull();
  });
});

