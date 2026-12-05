// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as webpush from 'web-push';
import {
  buildNotificationFromActivity,
  evaluateStaffNotificationEligibility,
  filterNotificationsForStaff,
  getAllowedNotificationCategoriesForStaff,
  redactSensitiveNotificationText
} from '../../src/business/notificationPolicy.js';
import {
  handleNotificationDeepLink,
  parseInitialDeepLinkFromUrl,
  getOrCreatePushDeviceId,
  detectDeviceInfo,
  getCurrentDevicePrefs
} from '../../src/business/notificationService.js';
import {
  S,
  setCurrentUser,
  setCurrentStaffUser,
  setStaffUsers,
  setClients,
  updateState,
  hasPermission
} from '../../src/state/store.js';

describe('Comprehensive Notification Lifecycle & Deep-Link RBAC', () => {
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
    fullName: 'أمين الصندوق',
    permissions: {
      'credits.view': true,
      'credits.create': true,
      'clients.view': true,
      'clients.view_sensitive': false,
      'tasks.view': false,
      'issues.view': false,
      'dashboard.view': true
    }
  };

  const techStaff = {
    id: 'staff-tech',
    role: 'employee',
    status: 'نشط',
    fullName: 'مسؤول الصيانة',
    permissions: {
      'credits.view': false,
      'clients.view': true,
      'clients.view_sensitive': true,
      'issues.view': true,
      'tasks.view': true,
      'tasks.assign': false,
      'dashboard.view': true
    }
  };

  beforeEach(() => {
    localStorage.clear();
    setCurrentUser({ uid: 'tenant-test-all', email: 'director@progilic.dz', role: 'gerant', isEmployee: false });
    setStaffUsers([gerant, accountant, techStaff], 'tenant-test-all');
    setClients([
      { id: 501, fullName: 'مؤسسة الرمال الذهبية', phone: '0550998877', status: 'مؤكد' },
      { id: 502, fullName: 'صيدلية النور', phone: '0661223344', status: 'نشط' }
    ]);
    updateState({
      view: 'dashboard',
      tab: 'overview',
      selId: null,
      notifications: [],
      pushDevices: []
    });
  });

  it('correctly categorizes all 8 domain activity types into official notification categories', () => {
    const activities = [
      { type: 'CREDIT_ADDED', expectedCat: 'credits', expectedPerm: 'credits.view' },
      { type: 'CREDIT_PAYMENT_RECORDED', expectedCat: 'credits', expectedPerm: 'credits.view' },
      { type: 'CLIENT_CREATED', expectedCat: 'clients', expectedPerm: 'clients.view' },
      { type: 'TASK_ADDED', expectedCat: 'tasks', expectedPerm: 'tasks.view' },
      { type: 'ISSUE_ADDED', expectedCat: 'issues', expectedPerm: 'issues.view' },
      { type: 'PROGRAM_ADDED', expectedCat: 'programs', expectedPerm: 'programs.view' },
      { type: 'REQUIREMENT_ADDED', expectedCat: 'requirements', expectedPerm: 'features.view' },
      { type: 'CONTACT_ADDED', expectedCat: 'contacts', expectedPerm: 'contacts.view_history' },
      { type: 'BACKUP_CREATED', expectedCat: 'admin', expectedPerm: 'backup.view' }
    ];

    for (const item of activities) {
      const notif = buildNotificationFromActivity({
        id: `act_${item.type}`,
        type: item.type,
        title: `حدث تجريبي ${item.type}`,
        description: 'وصف تفصيلي للحدث',
        source: 'online-crm',
        userId: 'gerant',
        userName: 'المدير'
      }, 'tenant-test-all');

      expect(notif).not.toBeNull();
      expect(notif.category).toBe(item.expectedCat);
      expect(notif.requiredPerm).toBe(item.expectedPerm);
    }
  });

  it('marks priority as urgent for urgent issues and backup restores', () => {
    const urgentIssue = buildNotificationFromActivity({
      id: 'act-iss-urg',
      type: 'ISSUE_ADDED',
      title: 'عطل مفاجئ',
      description: 'حالة عاجلة جدا في النظام',
      source: 'online-crm',
      userId: 'staff-tech',
      meta: { priority: 'عاجل' }
    }, 'tenant-test-all');

    expect(urgentIssue.priority).toBe('urgent');

    const backupRestore = buildNotificationFromActivity({
      id: 'act-bkp-res',
      type: 'BACKUP_RESTORED',
      title: 'استرجاع نسخة احتياطية',
      description: 'تم استرجاع النظام',
      source: 'online-crm',
      userId: 'gerant'
    }, 'tenant-test-all');

    expect(backupRestore.priority).toBe('urgent');
  });

  it('safely performs deep-link navigation to client detail view when permitted', async () => {
    setCurrentStaffUser(techStaff, 'tenant-test-all');
    expect(hasPermission('clients.view')).toBe(true);

    const handled = await handleNotificationDeepLink({
      view: 'detail',
      clientId: 501,
      tab: 'issues'
    });

    expect(handled).toBe(true);
    expect(S.selId).toBe(501);
    expect(S.view).toBe('detail');
    expect(S.tab).toBe('issues');
  });

  it('enforces RBAC on deep-link: blocks non-permitted views and falls back safely', async () => {
    // Tech staff cannot view credits
    setCurrentStaffUser(techStaff, 'tenant-test-all');
    expect(hasPermission('credits.view')).toBe(false);

    const handledCredits = await handleNotificationDeepLink({
      view: 'credits'
    });

    // Should NOT open credits screen
    expect(S.view).not.toBe('credits');
    expect(S.view).toBe('dashboard');

    // Accountant has credits.view -> succeeds
    setCurrentStaffUser(accountant, 'tenant-test-all');
    expect(hasPermission('credits.view')).toBe(true);

    const handledAccCredits = await handleNotificationDeepLink({
      view: 'credits'
    });
    expect(handledAccCredits).toBe(true);
    expect(S.view).toBe('credits');
  });

  it('parses deep-link query parameters from window location search cleanly', () => {
    delete window.location;
    window.location = new URL('https://progilic-web-crm.pages.dev/?notifView=credits&notifClientId=502&notifTab=overview&notifId=ntf_test_99');

    const parsed = parseInitialDeepLinkFromUrl();
    expect(parsed).not.toBeNull();
    expect(parsed.view).toBe('credits');
    expect(parsed.clientId).toBe(502);
    expect(parsed.tab).toBe('overview');
    expect(parsed.notifId).toBe('ntf_test_99');
  });

  it('generates consistent and valid push device IDs in localStorage', () => {
    const id1 = getOrCreatePushDeviceId();
    expect(id1).toMatch(/^dev_[a-zA-Z0-9_-]+$/);
    const id2 = getOrCreatePushDeviceId();
    expect(id2).toBe(id1);
  });

  it('detects device platform and standalone status gracefully', () => {
    const info = detectDeviceInfo();
    expect(info).toHaveProperty('platform');
    expect(info).toHaveProperty('browser');
    expect(info).toHaveProperty('deviceLabel');
    expect(typeof info.isStandalone).toBe('boolean');
  });
});
