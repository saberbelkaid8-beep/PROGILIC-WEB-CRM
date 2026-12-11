// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  sanitizeEmployeeForFirestore
} from '../../src/firebase/service.js';
import { 
  upsertEmployee, 
  deleteEmployee, 
  getEmployees 
} from '../../src/business/employeeService.js';
import { setCurrentUser, S, setStaffUsers } from '../../src/state/store.js';

describe('Employee Multi-Device Synchronization', () => {
  const TEST_UID = 'user-test-sync-123';

  beforeEach(() => {
    localStorage.clear();
    setCurrentUser({ uid: TEST_UID, email: 'test@progilic.dz', displayName: 'صابر بلقايد' });
    setStaffUsers([], TEST_UID);
  });

  it('sanitizeEmployeeForFirestore should strip unauthorized fields and normalize properties', () => {
    const rawEmp = {
      id: 'emp_101',
      fullName: 'محمد علي',
      name: 'محمد علي',
      username: 'mohamed',
      department: 'commercial',
      status: 'نشط',
      sessionVersion: 3,
      permissions: { 'clients.view': 1, 'credits.view': false, 'tasks.create': undefined },
      password: 'plaintextSecret123',
      pwd: 'oldPwd',
      badgeClass: 'badge-commercial',
      color: '#10b981',
      _subcollectionsLoaded: true,
      randomGarbage: 'attack'
    };

    const sanitized = sanitizeEmployeeForFirestore(rawEmp, TEST_UID);
    expect(sanitized.id).toBe('emp_101');
    expect(sanitized.tenantId).toBe(TEST_UID);
    expect(sanitized.fullName).toBe('محمد علي');
    expect(sanitized.department).toBe('commercial');
    expect(sanitized.status).toBe('نشط');
    expect(sanitized.sessionVersion).toBe(3);
    expect(sanitized.permissions).toEqual({ 'clients.view': true, 'credits.view': false });
    expect(sanitized.password).toBeUndefined();
    expect(sanitized.pwd).toBeUndefined();
    expect(sanitized.randomGarbage).toBeUndefined();
    expect(sanitized._subcollectionsLoaded).toBeUndefined();
  });

  it('upsertEmployee should set tenantId, status, and update reactive state store without localStorage caching', () => {
    const employees = upsertEmployee({
      fullName: 'جمال قاسم',
      username: 'djamel.k',
      department: 'technique',
      position: 'مهندس دعم فني',
      password: 'password123',
      status: 'نشط'
    });

    expect(employees.length).toBeGreaterThan(0);
    const added = employees.find(e => e.username === 'djamel.k');
    expect(added).toBeDefined();
    expect(added.tenantId).toBe(TEST_UID);
    expect(added.fullName).toBe('جمال قاسم');
    expect(added.department).toBe('technique');
    expect(added.status).toBe('نشط');

    // Strictly online mode: employee directory must NOT be persisted in localStorage
    expect(localStorage.getItem(`crm_staff_users_${TEST_UID}`)).toBeNull();

    // Verify in reactive store and service getter
    expect(S.staffUsers.some(e => e.username === 'djamel.k')).toBe(true);
    expect(getEmployees().some(e => e.username === 'djamel.k')).toBe(true);
  });

  it('deleteEmployee should remove employee and update store', () => {
    const created = upsertEmployee({
      id: 'emp_to_delete',
      fullName: 'موظف مؤقت',
      username: 'temp.user',
      department: 'pre_vente',
      status: 'نشط'
    });
    expect(created.some(e => e.id === 'emp_to_delete')).toBe(true);

    const remaining = deleteEmployee('emp_to_delete');
    expect(remaining.some(e => e.id === 'emp_to_delete')).toBe(false);
    expect(S.staffUsers.some(e => e.id === 'emp_to_delete')).toBe(false);
  });

  it('switching portal should activate when logoutStaff is called and deactivate on loginStaff or closeStaffPortal', async () => {
    await import('../../src/business/actions/staffActions.js');
    await import('../../src/presentation/render-staff.js');

    // Create a staff user
    const staffList = [
      { id: 'staff_1', name: 'أحمد', username: 'ahmed', position: 'تجاري', department: 'commercial', password: '123', status: 'نشط' }
    ];
    setStaffUsers(staffList, TEST_UID);

    // Call logoutStaff to switch user
    window.logoutStaff();
    expect(S.showStaffPortal).toBe(true);

    // Close portal returns back to gerant view
    window.closeStaffPortal();
    expect(S.showStaffPortal).toBe(false);

    // Open portal again
    window.logoutStaff();
    expect(S.showStaffPortal).toBe(true);

    // Login as staff member
    window.loginStaff('staff_1', '123');
    expect(S.showStaffPortal).toBe(false);
  });

  it('sanitizeEmployeeForFirestore enforces UTF-8 byte limits on Arabic fields and safe document IDs', async () => {
    const { utf8ByteLength } = await import('../../src/utils/utf8.js');
    const longArabic = 'أحمد بن عبد الرحمن الجزائري '.repeat(10); // > 200 UTF-8 bytes
    const rawEmp = {
      id: 'staff 1792873653091@x',
      fullName: longArabic,
      name: longArabic,
      username: 'مستخدم_عربي_طويل_جدا_لاختبار_الحدود_القصوى_في_النظام',
      department: 'قسم المتابعة والتطوير التقني المتقدم للعملاء الكبار جدا جدا',
      position: longArabic,
      supervisor: longArabic,
      status: 'نشط'
    };

    const sanitized = sanitizeEmployeeForFirestore(rawEmp, TEST_UID);
    expect(sanitized.id).toMatch(/^[a-zA-Z0-9_-]{1,128}$/);
    expect(utf8ByteLength(sanitized.fullName)).toBeLessThanOrEqual(100);
    expect(utf8ByteLength(sanitized.fullName)).toBeGreaterThanOrEqual(1);
    expect(utf8ByteLength(sanitized.name)).toBeLessThanOrEqual(100);
    expect(utf8ByteLength(sanitized.username)).toBeLessThanOrEqual(50);
    expect(utf8ByteLength(sanitized.department)).toBeLessThanOrEqual(100);
    expect(utf8ByteLength(sanitized.position)).toBeLessThanOrEqual(100);
    expect(utf8ByteLength(sanitized.supervisor)).toBeLessThanOrEqual(100);
  });
});
