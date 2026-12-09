// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { ActivityType } from '../../src/business/timelineService.js';
import {
  ACTIVITY_RULE_MAP,
  buildNotificationFromActivity,
  evaluateStaffNotificationEligibility,
  getNotificationRuleForActivityType,
  isKnownActivityType,
  redactSensitiveNotificationText
} from '../../src/business/notificationPolicy.js';
import { ALL_PERMISSIONS } from '../../src/constants/index.js';
import { ACTOR_EMIT_PERMS_BY_EVENT, canStaffEmitActivityType } from '../../server/pushCore.js';

describe('Push Notification 35-Event RBAC Parity & Scenarios A-G', () => {
  const allPermsSet = new Set(ALL_PERMISSIONS);
  const allActivityTypes = Object.values(ActivityType);

  it('maintains 1:1 parity across all 35 ActivityTypes between ActivityType, notificationPolicy, pushCore, and ALL_PERMISSIONS', () => {
    expect(allActivityTypes.length).toBe(35);

    for (const type of allActivityTypes) {
      expect(isKnownActivityType(type), `${type} must be recognized by isKnownActivityType`).toBe(true);

      const rule = ACTIVITY_RULE_MAP[type];
      expect(rule, `${type} missing in ACTIVITY_RULE_MAP`).toBeDefined();
      expect(allPermsSet.has(rule.requiredPerm), `${type}.requiredPerm (${rule.requiredPerm}) missing in ALL_PERMISSIONS`).toBe(true);
      if (rule.secondaryPerm) {
        expect(allPermsSet.has(rule.secondaryPerm), `${type}.secondaryPerm (${rule.secondaryPerm}) missing in ALL_PERMISSIONS`).toBe(true);
      }
      if (rule.sensitivityPerm) {
        expect(allPermsSet.has(rule.sensitivityPerm), `${type}.sensitivityPerm (${rule.sensitivityPerm}) missing in ALL_PERMISSIONS`).toBe(true);
      }

      const emitPerms = ACTOR_EMIT_PERMS_BY_EVENT[type];
      expect(Array.isArray(emitPerms) && emitPerms.length > 0, `${type} missing in ACTOR_EMIT_PERMS_BY_EVENT`).toBe(true);

      for (const perm of emitPerms) {
        expect(allPermsSet.has(perm), `${type} emit perm "${perm}" does not exist in ALL_PERMISSIONS`).toBe(true);
        expect(
          perm.endsWith('.view') || perm.includes('.view_'),
          `${type} emit perm "${perm}" must NOT be a read/view-only permission`
        ).toBe(false);
      }
    }

    expect(Object.keys(ACTIVITY_RULE_MAP).sort()).toEqual([...allActivityTypes].sort());
    expect(Object.keys(ACTOR_EMIT_PERMS_BY_EVENT).sort()).toEqual([...allActivityTypes].sort());
  });

  it('fails closed on unknown or unmapped activity types across client and server', () => {
    const gerant = { id: 'gerant', role: 'GERANT', status: 'نشط', permissions: {} };

    expect(isKnownActivityType('UNKNOWN_FOO')).toBe(false);
    expect(getNotificationRuleForActivityType('UNKNOWN_FOO').known).toBe(false);
    expect(
      buildNotificationFromActivity(
        { id: 'act_unknown', type: 'UNKNOWN_FOO', title: 'Unknown Event', description: 'Test', userId: 'gerant' },
        'tenant-1'
      )
    ).toBeNull();
    expect(canStaffEmitActivityType(gerant, 'UNKNOWN_FOO')).toBe(false);
    expect(canStaffEmitActivityType(gerant, '')).toBe(false);
  });

  it('verifies delivery Scenarios A through G cleanly', () => {
    const gerant = { id: 'gerant', role: 'GERANT', status: 'نشط', permissions: {} };
    const ahmed = {
      id: 'staff_ahmed',
      role: 'employee',
      status: 'نشط',
      permissions: { 'clients.view': true, 'clients.edit': true, 'clients.view_sensitive': true }
    };
    const colleague = {
      id: 'staff_colleague',
      role: 'employee',
      status: 'نشط',
      permissions: { 'clients.view': true, 'credits.view': true, 'clients.view_sensitive': false }
    };
    const viewOnlyFinance = {
      id: 'staff_viewer',
      role: 'employee',
      status: 'نشط',
      permissions: { 'credits.view': true, 'clients.view': true }
    };
    const taskAssignee = {
      id: 'staff_assignee',
      role: 'employee',
      status: 'نشط',
      permissions: { 'tasks.view': true, 'tasks.assign': false }
    };
    const taskSupervisor = {
      id: 'staff_supervisor',
      role: 'employee',
      status: 'نشط',
      permissions: { 'tasks.view': true, 'tasks.assign': true }
    };
    const techUnassigned = {
      id: 'staff_other_task',
      role: 'employee',
      status: 'نشط',
      permissions: { 'tasks.view': true, 'tasks.assign': false, 'credits.view': false }
    };
    const disabledStaff = {
      id: 'staff_disabled',
      role: 'employee',
      status: 'معطل',
      permissions: { 'clients.view': true, 'credits.view': true }
    };

    // Scenario A: Actor Self-Exclusion + Authorized Colleague Delivery
    const clientEditNotif = buildNotificationFromActivity({
      id: 'act_a',
      type: ActivityType.CLIENT_EDITED,
      clientId: 101,
      clientName: 'مؤسسة الشفاء',
      title: 'تعديل عميل',
      description: 'تحديث العنوان',
      userId: 'staff_ahmed',
      userName: 'أحمد'
    }, 't1');
    expect(evaluateStaffNotificationEligibility(ahmed, clientEditNotif).eligible).toBe(false);
    expect(evaluateStaffNotificationEligibility(ahmed, clientEditNotif).reason).toBe('actor_excluded');
    expect(evaluateStaffNotificationEligibility(colleague, clientEditNotif).eligible).toBe(true);

    // Scenario B: Credit & Receivables Isolation + View-Only Cannot Emit
    expect(canStaffEmitActivityType(viewOnlyFinance, ActivityType.CREDIT_ADDED)).toBe(false);
    const creditNotif = buildNotificationFromActivity({
      id: 'act_b',
      type: ActivityType.CREDIT_ADDED,
      clientId: 101,
      clientName: 'مؤسسة الشفاء',
      title: 'كريدي 50,000 دج',
      description: '50,000 دج | هاتف 0550112233',
      userId: 'gerant',
      userName: 'المدير العام',
      meta: { creditId: 'crd_1' }
    }, 't1');
    expect(evaluateStaffNotificationEligibility(viewOnlyFinance, creditNotif).eligible).toBe(true);
    expect(evaluateStaffNotificationEligibility(techUnassigned, creditNotif, { credits: true }).reason).toBe('missing_permission');

    // Scenario C: Targeted Task Assignment Routing
    const taskNotif = buildNotificationFromActivity({
      id: 'act_c',
      type: ActivityType.TASK_ADDED,
      title: 'مهمة متابعة جديدة',
      description: 'الاتصال بالزبون',
      userId: 'staff_ahmed',
      userName: 'أحمد',
      meta: { taskId: 'tsk_1', assignedStaffId: 'staff_assignee' }
    }, 't1');
    expect(evaluateStaffNotificationEligibility(taskAssignee, taskNotif).eligible).toBe(true);
    expect(evaluateStaffNotificationEligibility(taskSupervisor, taskNotif).eligible).toBe(true);
    expect(evaluateStaffNotificationEligibility(techUnassigned, taskNotif).reason).toBe('not_task_assignee');

    // Scenario D: Permission Precedence Over Preferences + Muting When Permitted
    expect(evaluateStaffNotificationEligibility(colleague, creditNotif, { credits: false }).reason).toBe('muted_by_preference');
    expect(evaluateStaffNotificationEligibility(techUnassigned, creditNotif, { credits: true }).reason).toBe('missing_permission');

    // Scenario E: Sensitive Data Redaction & Lock-Screen Redaction
    const evalNoSens = evaluateStaffNotificationEligibility(colleague, creditNotif, { muteSensitiveOnLockScreen: false }, { forLockScreen: false });
    expect(evalNoSens.eligible).toBe(true);
    expect(evalNoSens.redactSensitive).toBe(true);
    expect(creditNotif.safeBody).not.toContain('50,000');
    expect(creditNotif.safeBody).not.toContain('0550112233');
    expect(redactSensitiveNotificationText('هاتف 0550112233 بريد a@b.dz مبلغ 12,000 دج')).not.toContain('0550112233');

    const colCreditNotif = buildNotificationFromActivity({
      id: 'act_b_col',
      type: ActivityType.CREDIT_ADDED,
      clientId: 101,
      clientName: 'مؤسسة الشفاء',
      title: 'كريدي 50,000 دج',
      description: '50,000 دج | هاتف 0550112233',
      userId: 'staff_colleague',
      userName: 'زميل',
      meta: { creditId: 'crd_2' }
    }, 't1');
    const evalGerantLock = evaluateStaffNotificationEligibility(gerant, colCreditNotif, { muteSensitiveOnLockScreen: true }, { forLockScreen: true });
    expect(evalGerantLock.eligible).toBe(true);
    expect(evalGerantLock.redactSensitive).toBe(true);

    // Scenario F: Disabled staff always excluded
    expect(evaluateStaffNotificationEligibility(disabledStaff, clientEditNotif).reason).toBe('disabled_staff');

    // Scenario G: Bulk crm-sync / migration never produces notifications
    expect(buildNotificationFromActivity({ id: 's1', type: ActivityType.CLIENT_CREATED, source: 'crm-sync', userId: 'gerant' }, 't1')).toBeNull();
    expect(buildNotificationFromActivity({ id: 'm1', type: ActivityType.CLIENT_CREATED, source: 'migration', userId: 'gerant' }, 't1')).toBeNull();
  });
});
