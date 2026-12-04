import { describe, it, expect, beforeEach, vi } from 'vitest';
import { S, setCurrentUser, setCurrentStaffUser, hasPermission, isGerant, setStaffUsers } from '../../src/state/store.js';
import { ALL_PERMISSIONS, PERMISSION_GROUPS, createDefaultGerant } from '../../src/constants/index.js';

vi.mock('../../src/firebase/service.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    saveEmployeeForTenant: vi.fn().mockResolvedValue(true),
    deleteEmployeeForTenant: vi.fn().mockResolvedValue(true),
    saveTenantActivity: vi.fn().mockResolvedValue('act-mock')
  };
});

describe('Permissions Enforcement & Control System', () => {
  beforeEach(() => {
    localStorage.clear();
    setCurrentUser(null);
    setCurrentStaffUser(null);
    S.staffUsers = [];
    S.showStaffPortal = false;
  });

  it('ALL_PERMISSIONS and PERMISSION_GROUPS should define all granular permissions', () => {
    expect(ALL_PERMISSIONS.length).toBeGreaterThanOrEqual(70);
    
    // Check that every single permission in the 9 groups belongs to ALL_PERMISSIONS
    let groupPermCount = 0;
    PERMISSION_GROUPS.forEach(group => {
      expect(group.permissions.length).toBeGreaterThan(0);
      group.permissions.forEach(p => {
        expect(ALL_PERMISSIONS).toContain(p.key);
        expect(p.label).toBeTruthy();
        expect(p.desc).toBeTruthy();
        groupPermCount++;
      });
    });
    expect(groupPermCount).toBe(ALL_PERMISSIONS.length);
  });

  it('President / Gérant should have all granular permissions automatically enabled', () => {
    const gerant = createDefaultGerant('tenant-test', 'الرئيس (Gérant)');
    setCurrentUser({ uid: 'tenant-test', email: 'boss@progilic.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser(gerant);

    expect(isGerant()).toBe(true);
    ALL_PERMISSIONS.forEach(perm => {
      expect(hasPermission(perm)).toBe(true);
    });
  });

  it('Staff user permissions should be dynamically granted and revoked ("كي تنحي وكي تدير تخدم")', () => {
    const staffUser = {
      id: 'emp-101',
      name: 'كريم تجاري',
      username: 'karim',
      position: 'مسؤول مبيعات',
      department: 'القسم التجاري',
      role: 'employee',
      permissions: {
        'clients.view': true,
        'clients.create': true,
        'clients.export': false, // Explicitly revoked
        'programs.delete': false  // Explicitly revoked
      }
    };

    setCurrentUser({ uid: 'tenant-test', email: 'boss@progilic.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser(staffUser);

    expect(isGerant()).toBe(false);
    
    // When granted:
    expect(hasPermission('clients.view')).toBe(true);
    expect(hasPermission('clients.create')).toBe(true);
    
    // When revoked:
    expect(hasPermission('clients.export')).toBe(false);
    expect(hasPermission('programs.delete')).toBe(false);
    expect(hasPermission('clients.delete')).toBe(false);
    expect(hasPermission('backup.create')).toBe(false);

    // Dynamic grant: President grants clients.export and backup.create
    staffUser.permissions['clients.export'] = true;
    staffUser.permissions['backup.create'] = true;
    setCurrentStaffUser({ ...staffUser });

    expect(hasPermission('clients.export')).toBe(true);
    expect(hasPermission('backup.create')).toBe(true);

    // Dynamic revoke: President revokes clients.create
    staffUser.permissions['clients.create'] = false;
    setCurrentStaffUser({ ...staffUser });

    expect(hasPermission('clients.create')).toBe(false);
  });

  it('should grant and revoke global timeline access independently', async () => {
    const { setView } = await import('../../src/business/actions/uiActions.js');
    const employee = {
      id: 'timeline-employee',
      name: 'موظف',
      role: 'employee',
      permissions: { 'timeline.view': false }
    };
    setCurrentUser({ uid: 'tenant-test', role: 'gerant', isEmployee: false });
    setCurrentStaffUser(employee);
    S.view = 'list';

    setView('global-timeline');
    expect(S.view).toBe('list');

    employee.permissions['timeline.view'] = true;
    setCurrentStaffUser({ ...employee, permissions: { ...employee.permissions } });
    expect(hasPermission('timeline.view')).toBe(true);
    setView('global-timeline');
    expect(S.view).toBe('global-timeline');

    employee.permissions['timeline.view'] = false;
    setCurrentStaffUser({ ...employee, permissions: { ...employee.permissions } });
    expect(hasPermission('timeline.view')).toBe(false);
    setView('global-timeline');
    expect(S.view).toBe('global-timeline');
  });

  it('grantStaffGroupPermissions should grant and revoke entire category batches', async () => {
    await import('../../src/business/actions/staffActions.js');

    const gerant = createDefaultGerant('tenant-test', 'الرئيس');
    setCurrentUser({ uid: 'tenant-test', email: 'boss@progilic.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser(gerant);

    const employee = {
      id: 'emp-tech-1',
      name: 'فني الصيانة',
      role: 'employee',
      permissions: {}
    };

    setStaffUsers([gerant, employee], 'tenant-test');

    // Grant all issues permissions (group: 'issues')
    await window.grantStaffGroupPermissions('emp-tech-1', 'issues', true);
    
    const updatedStaff = S.staffUsers.find(s => s.id === 'emp-tech-1');
    expect(updatedStaff.permissions['issues.view']).toBe(true);
    expect(updatedStaff.permissions['issues.create']).toBe(true);
    expect(updatedStaff.permissions['issues.resolve']).toBe(true);
    expect(updatedStaff.permissions['issues.delete']).toBe(true);
    // Unrelated groups should not be granted
    expect(updatedStaff.permissions['backup.create']).toBeFalsy();

    // Revoke all issues permissions
    await window.grantStaffGroupPermissions('emp-tech-1', 'issues', false);
    const revokedStaff = S.staffUsers.find(s => s.id === 'emp-tech-1');
    expect(revokedStaff.permissions['issues.view']).toBeFalsy();
    expect(revokedStaff.permissions['issues.create']).toBeFalsy();
    expect(revokedStaff.permissions['issues.resolve']).toBeFalsy();
  });

  it('openModal should block unauthorized modal popups when permission is missing', async () => {
    const { openModal } = await import('../../src/business/actions/uiActions.js');

    const restrictedStaff = {
      id: 'emp-restricted',
      name: 'موظف مقيد',
      role: 'employee',
      permissions: {
        'clients.create': false,
        'programs.create': false,
        'issues.create': true // only allowed to report issues
      }
    };

    setCurrentUser({ uid: 'tenant-test', email: 'boss@progilic.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser(restrictedStaff);

    // Try to open addClient modal without permission -> blocked!
    S.modal = null;
    openModal('addClient');
    expect(S.modal).toBeNull();

    // Try to open addProgram modal without permission -> blocked!
    S.modal = null;
    openModal('addProgram');
    expect(S.modal).toBeNull();

    // Try to open addIssue modal WITH permission -> allowed!
    S.modal = null;
    openModal('addIssue');
    expect(S.modal).toBe('addIssue');
  });

  it('maintains 1:1 parity across PERMISSION_GROUPS, ALL_PERMISSIONS, and PERMISSION_DEFINITIONS with 13 CRM modules', async () => {
    const { PERMISSION_DEFINITIONS } = await import('../../src/business/employeeService.js');
    const flattened = PERMISSION_GROUPS.flatMap(g => (g.permissions || []).map(p => p.key));

    expect(PERMISSION_GROUPS.length).toBe(13);
    expect(new Set(flattened).size).toBe(flattened.length);
    expect(flattened).toEqual(ALL_PERMISSIONS);
    expect(PERMISSION_DEFINITIONS.map(d => d.key)).toEqual(ALL_PERMISSIONS);
    expect(ALL_PERMISSIONS).toEqual(expect.arrayContaining([
      'clients.gps',
      'clients.cleanup',
      'clients.manage_status',
      'clients.view_report',
      'programs.sync_version',
      'programs.view_explorer',
      'programs.export',
      'credits.view',
      'credits.create',
      'credits.collect',
      'credits.edit',
      'credits.delete',
      'credits.export',
      'timeline.sync',
      'timeline.export',
      'tasks.view',
      'tasks.assign',
      'backlog.view',
      'backlog.manage',
      'reports.weekly',
      'reports.geo',
      'reports.export',
      'ai.execute_actions',
      'data.import',
      'system.purge',
      'settings.edit'
    ]));
  });

  it('synchronizes grants, revocations, and account suspension in real time via setStaffUsers', async () => {
    const { authenticateEmployee } = await import('../../src/business/employeeService.js');
    const staff = {
      id: 'emp-live-sync',
      name: 'نادية المتابعة',
      fullName: 'نادية المتابعة',
      username: 'nadia.sync',
      department: 'suivi',
      role: 'employee',
      status: 'نشط',
      password: 'SyncPassword123!',
      permissions: {
        'clients.view': true,
        'reports.weekly': false
      }
    };

    setCurrentUser({
      uid: 'tenant-sync',
      email: 'nadia@progilic.dz',
      role: 'employee',
      isEmployee: true,
      employeeId: 'emp-live-sync',
      permissions: { ...staff.permissions }
    });
    setCurrentStaffUser(staff);
    setStaffUsers([staff], 'tenant-sync');

    expect(hasPermission('clients.view')).toBe(true);
    expect(hasPermission('reports.weekly')).toBe(false);

    // Gérant grants reports.weekly and timeline.sync in staffUsers -> active session sees it immediately
    setStaffUsers([{
      ...staff,
      permissions: { ...staff.permissions, 'reports.weekly': true, 'timeline.sync': true }
    }], 'tenant-sync');
    expect(hasPermission('reports.weekly')).toBe(true);
    expect(hasPermission('timeline.sync')).toBe(true);

    // Gérant revokes clients.view in staffUsers -> active session loses it immediately
    setStaffUsers([{
      ...staff,
      permissions: { ...staff.permissions, 'reports.weekly': true, 'timeline.sync': true, 'clients.view': false }
    }], 'tenant-sync');
    expect(hasPermission('clients.view')).toBe(false);

    // Gérant disables staff account -> all permissions revoked & login blocked
    setStaffUsers([{
      ...staff,
      status: 'معطل',
      permissions: { 'clients.view': true, 'reports.weekly': true }
    }], 'tenant-sync');
    expect(hasPermission('clients.view')).toBe(false);
    expect(hasPermission('reports.weekly')).toBe(false);
    expect(() => authenticateEmployee('nadia.sync', 'SyncPassword123!')).toThrow(/معطل/);
  });

  it('enforces granular permissions across views, tabs, modals, exports, version sync, purge, and AI actions', async () => {
    const uiActions = await import('../../src/business/actions/uiActions.js');
    const clientActions = await import('../../src/business/actions/clientActions.js');
    const ticketActions = await import('../../src/business/actions/ticketActions.js');
    const purgeActions = await import('../../src/business/actions/purgeActions.js');
    const { dispatchAiAction } = await import('../../src/business/ai/actionDispatcher.js');
    const { setClients } = await import('../../src/state/store.js');

    setClients([{
      id: 901,
      fullName: 'شركة الاختبار',
      phone: '0550123456',
      status: 'مؤكد',
      programs: [{ id: 11, platform: 'Desktop', type: 'تجاري (Commercial)', version: 'V21', installationsCount: 1 }],
      issues: [{ id: 21, title: 'عطل', status: 'مفتوح', priority: 'عاجل' }],
      requirements: [{ id: 31, title: 'ميزة', status: 'مقترح' }],
      contactHistory: []
    }]);

    const limitedEmp = {
      id: 'emp-limited-matrix',
      name: 'سليم محدود',
      role: 'employee',
      status: 'نشط',
      permissions: {
        'clients.view': true,
        'dashboard.view': false,
        'reports.view': false,
        'reports.weekly': false,
        'reports.geo': false,
        'clients.view_report': false,
        'clients.view_timeline': false,
        'clients.view_contact_history': false,
        'programs.sync_version': false,
        'programs.edit': false,
        'programs.view_explorer': false,
        'programs.view_licenses': false,
        'programs.view': false,
        'tasks.view': false,
        'tasks.create': false,
        'backlog.view': false,
        'backlog.create': false,
        'issues.view': false,
        'issues.edit': false,
        'features.view': false,
        'features.edit': false,
        'system.purge': false,
        'clients.cleanup': false,
        'backup.view': false,
        'ai.execute_actions': false
      }
    };

    setCurrentUser({ uid: 'tenant-test', email: 'limited@progilic.dz', role: 'employee', isEmployee: true, employeeId: limitedEmp.id });
    setCurrentStaffUser(limitedEmp);

    S.view = 'list';
    S.selId = 901;
    S.tab = 'overview';
    S.modal = null;

    // Views denied when permission is missing
    await uiActions.setView('dashboard');
    expect(S.view).toBe('list');
    await uiActions.setView('employees');
    expect(S.view).toBe('list');
    await uiActions.setView('tasks');
    expect(S.view).toBe('list');
    await uiActions.setView('backlog');
    expect(S.view).toBe('list');

    // Tabs denied when permission is missing
    uiActions.setTab('report');
    expect(S.tab).toBe('overview');
    uiActions.setTab('timeline');
    expect(S.tab).toBe('overview');
    uiActions.setTab('contacts');
    expect(S.tab).toBe('overview');
    uiActions.setTab('programs');
    expect(S.tab).toBe('overview');

    // Restricted modals & actions blocked
    await clientActions.openLogProgramUpdateModal(901);
    expect(S.modal).toBeNull();
    clientActions.editProg(901, 11);
    expect(S.modal).toBeNull();
    ticketActions.editIssue(901, 21);
    expect(S.modal).toBeNull();
    ticketActions.editReq(901, 31);
    expect(S.modal).toBeNull();
    uiActions.openModal('addTask');
    expect(S.modal).toBeNull();
    uiActions.openModal('addBacklogItem');
    expect(S.modal).toBeNull();
    uiActions.openModal('backupManager');
    expect(S.modal).toBeNull();
    uiActions.openGeoReportModal();
    expect(S.modal).toBeNull();
    uiActions.openLicensesExplorerModal();
    expect(S.modal).toBeNull();
    uiActions.openTicketsAndReqsModal();
    expect(S.modal).toBeNull();
    uiActions.openClientCleanupModal();
    expect(S.modal).toBeNull();
    purgeActions.openDbPurgeModal();
    expect(S.modal).toBeNull();

    // AI action execution blocked without ai.execute_actions
    const aiDenied = await dispatchAiAction({
      intent: 'NAVIGATE',
      confidence: 0.95,
      extractedData: { targetPage: 'list' }
    });
    expect(aiDenied.success).toBe(false);

    // Grant permissions dynamically -> actions immediately succeed
    setCurrentStaffUser({
      ...limitedEmp,
      permissions: {
        ...limitedEmp.permissions,
        'clients.view_report': true,
        'programs.sync_version': true,
        'tasks.view': true,
        'tasks.create': true,
        'system.purge': true,
        'ai.execute_actions': true
      }
    });

    uiActions.setTab('report');
    expect(S.tab).toBe('report');

    await clientActions.openLogProgramUpdateModal(901);
    expect(S.modal).toBe('logProgramUpdate');

    S.modal = null;
    uiActions.openModal('addTask');
    expect(S.modal).toBe('addTask');

    S.modal = null;
    purgeActions.openDbPurgeModal();
    expect(S.modal).toBe('dbPurge');

    const aiAllowed = await dispatchAiAction({
      intent: 'NAVIGATE',
      confidence: 0.95,
      extractedData: { targetPage: 'tasks' }
    });
    expect(aiAllowed.success).toBe(true);
    expect(S.view).toBe('tasks');
  });

  it('reflects live permission grants and revocations across rendered CRM UI components', async () => {
    const { renderDetail, renderDashboard } = await import('../../src/presentation/render-views.js');
    const { renderAiAssistantWidget } = await import('../../src/presentation/ai/assistantWidget.js');
    const { setClients } = await import('../../src/state/store.js');

    setClients([{
      id: 950,
      fullName: 'عميل العرض المباشر',
      phone: '0550998877',
      status: 'مؤكد',
      programs: [{ id: 51, platform: 'Desktop', type: 'تجاري (Commercial)', version: 'V25', installationsCount: 2 }],
      issues: [],
      requirements: [],
      contactHistory: []
    }]);

    const viewerStaff = {
      id: 'emp-ui-sync',
      name: 'سارة',
      role: 'employee',
      status: 'نشط',
      permissions: {
        'clients.view': true,
        'clients.view_sensitive': false,
        'clients.view_report': false,
        'clients.gps': false,
        'dashboard.view': true,
        'reports.weekly': false,
        'reports.export': false,
        'analytics.view_insights': false,
        'ai.execute_actions': false
      }
    };

    setCurrentUser({ uid: 'tenant-ui', email: 'sara@progilic.dz', role: 'employee', isEmployee: true, employeeId: viewerStaff.id });
    setCurrentStaffUser(viewerStaff);
    setStaffUsers([viewerStaff], 'tenant-ui');
    S.selId = 950;
    S.tab = 'overview';

    // Revoked: phone masked, report tab hidden, GPS capture hidden, AI widget hidden, weekly report hidden
    let detailHtml = renderDetail();
    expect(detailHtml).not.toContain('0550998877');
    expect(detailHtml).not.toContain("setTab('report')");
    expect(detailHtml).not.toContain('captureGPS(');
    expect(renderAiAssistantWidget()).toBe('');
    expect(renderDashboard()).not.toContain('id="weekly-client-report"');

    // Grant via setStaffUsers -> UI reflects immediately
    setStaffUsers([{
      ...viewerStaff,
      permissions: {
        ...viewerStaff.permissions,
        'clients.view_sensitive': true,
        'clients.view_report': true,
        'clients.gps': true,
        'reports.weekly': true,
        'analytics.view_insights': true
      }
    }], 'tenant-ui');

    detailHtml = renderDetail();
    expect(detailHtml).toContain('0550998877');
    expect(detailHtml).toContain("setTab('report')");
    expect(detailHtml).toContain('captureGPS(');
    expect(renderAiAssistantWidget()).toContain('ai-fab-btn');
    expect(renderDashboard()).toContain('id="weekly-client-report"');
  });

  it('enforces delegated permissions.assign and permissions.revoke inside toggleStaffPermission', async () => {
    await import('../../src/business/actions/staffActions.js');

    const delegatedAdmin = {
      id: 'emp-delegated-assign-only',
      name: 'مشرف تفويض',
      role: 'employee',
      status: 'نشط',
      permissions: {
        'permissions.view': true,
        'permissions.assign': true,
        'permissions.revoke': false
      }
    };
    const targetEmp = {
      id: 'emp-target-1',
      name: 'موظف هدف',
      role: 'employee',
      status: 'نشط',
      permissions: {
        'clients.view': true,
        'clients.create': false
      }
    };

    setCurrentUser({ uid: 'tenant-delegated', email: 'sup@progilic.dz', role: 'employee', isEmployee: true, employeeId: delegatedAdmin.id });
    setCurrentStaffUser(delegatedAdmin);
    setStaffUsers([delegatedAdmin, targetEmp], 'tenant-delegated');

    // Can assign clients.create (false -> true)
    await window.toggleStaffPermission('emp-target-1', 'clients.create');
    expect(S.staffUsers.find(u => u.id === 'emp-target-1').permissions['clients.create']).toBe(true);

    // Cannot revoke clients.view (true -> false) without permissions.revoke
    await window.toggleStaffPermission('emp-target-1', 'clients.view');
    expect(S.staffUsers.find(u => u.id === 'emp-target-1').permissions['clients.view']).toBe(true);
  });
});

