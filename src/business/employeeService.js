// Employee & Department Management Service for PROGILIC CRM
// Implements the 4 Official PROGILIC Departments and Role-Based Access Control (RBAC)
// Managed strictly by the Gérant (General Manager)

import { S, currentUser, setCurrentUser, currentStaffUser, setCurrentStaffUser, hasPermission as storeHasPermission, isGerant as storeIsGerant, getActiveTenantId, setStaffUsers } from '../state/store.js';
import { showToast } from '../utils/toast.js';
import { hashPassword, verifyPassword } from '../utils/crypto.js';
import { saveEmployeeForTenant, deleteEmployeeForTenant } from '../firebase/service.js';
import { auth } from '../firebase/config.js';
import { buildDeptPermissions, ALL_PERMISSIONS, PERMISSION_GROUPS } from '../constants/index.js';

/**
 * The 4 Official PROGILIC Departments from organizational specifications:
 * 1. قسم ما قبل البيع — Service Pré-vente
 * 2. القسم التجاري — Service Commercial
 * 3. قسم المتابعة — Service Suivi
 * 4. القسم التقني — Service Technique
 */
export const DEPARTMENTS = [
  {
    id: 'pre_vente',
    num: 1,
    titleAr: 'قسم ما قبل البيع',
    titleFr: 'Service Pré-vente',
    badgeClass: 'badge-pre-vente',
    color: '#0284c7', // Sky Blue
    bgSoft: 'rgba(2, 132, 199, 0.1)',
    borderSoft: 'rgba(2, 132, 199, 0.3)',
    icon: '📞',
    descriptionAr: 'التواصل الأولي مع العملاء، التعريف ببرنامج PROGILIC، فهم احتياجاتهم، تقديم الشروحات والعروض، ومتابعة العملاء المحتملين.',
    responsibilities: [
      'التواصل الأولي والترحيب بالعملاء الجدد والمحتملين',
      'التعريف ببرنامج PROGILIC بمختلف نسخه وحلوله',
      'فهم وتحليل احتياجات نشاط العميل وتحديد البرنامج الأنسب',
      'تقديم الشروحات التفصيلية والعروض التجريبية (Démos)',
      'متابعة العملاء المحتملين والإجابة على استفساراتهم وتأهيلهم'
    ],
    defaultPosition: 'مسؤول ما قبل البيع وعلاقات العملاء',
    defaultSupervisor: 'المدير العام (Gérant)',
    defaultPermissions: buildDeptPermissions('pre_vente')
  },
  {
    id: 'commercial',
    num: 2,
    titleAr: 'القسم التجاري',
    titleFr: 'Service Commercial',
    badgeClass: 'badge-commercial',
    color: '#10b981', // Emerald Green
    bgSoft: 'rgba(16, 185, 129, 0.1)',
    borderSoft: 'rgba(16, 185, 129, 0.3)',
    icon: '💼',
    descriptionAr: 'تسيير الجانب التجاري، متابعة الصفقات والبيع، العروض التجارية، والتنسيق مع العملاء بخصوص شراء الحلول والبرامج.',
    responsibilities: [
      'تسيير وإدارة الجانب التجاري والصفقات اليومية',
      'متابعة عمليات البيع، الفواتير، وتجديد العقود والاشتراكات',
      'إعداد وتقديم العروض التجارية والتفاوض مع الزبائن',
      'التنسيق مع العملاء بخصوص شراء الحلول والبرامج، تراخيص POS، وتوسيع الشبكة'
    ],
    defaultPosition: 'مسؤول المبيعات والعقود التجارية',
    defaultSupervisor: 'المدير العام (Gérant)',
    defaultPermissions: buildDeptPermissions('commercial')
  },
  {
    id: 'suivi',
    num: 3,
    titleAr: 'قسم المتابعة',
    titleFr: 'Service Suivi',
    badgeClass: 'badge-suivi',
    color: '#8b5cf6', // Violet
    bgSoft: 'rgba(139, 92, 246, 0.1)',
    borderSoft: 'rgba(139, 92, 246, 0.3)',
    icon: '📈',
    descriptionAr: 'متابعة العملاء ومراقبة سير العمل بين الأقسام، خصوصاً قسم ما قبل البيع والقسم التقني، مع متابعة المهام والمشكلات والتأكد من تقدمها.',
    responsibilities: [
      'متابعة دورية للعملاء وقياس مدى رضاهم واستقرار البرنامج لديهم',
      'مراقبة سير العمل والتنسيق المشترك بين الأقسام',
      'الربط المباشر والفعال بين قسم ما قبل البيع والقسم التقني',
      'متابعة المهام والمشكلات والتذاكر المفتوحة والتأكد من تقدمها وإغلاقها بنجاح'
    ],
    defaultPosition: 'منسق جودة المتابعة وسير العمل',
    defaultSupervisor: 'المدير العام (Gérant)',
    defaultPermissions: buildDeptPermissions('suivi')
  },
  {
    id: 'technique',
    num: 4,
    titleAr: 'القسم التقني',
    titleFr: 'Service Technique',
    badgeClass: 'badge-technique',
    color: '#f59e0b', // Amber / Tech
    bgSoft: 'rgba(245, 158, 11, 0.1)',
    borderSoft: 'rgba(245, 158, 11, 0.3)',
    icon: '💻',
    descriptionAr: 'الجانب التقني المرتبط بالمطوّر، معالجة المشكلات البرمجية، تطوير البرنامج، إصلاح الأخطاء، وتنفيذ التعديلات التقنية.',
    responsibilities: [
      'التكفل بالجانب التقني المباشر المرتبط بالمطوّر والأنظمة البرمجية',
      'معالجة المشكلات البرمجية، الأخطاء والـ Bugs بدقة وسرعة',
      'تطوير ميزات البرنامج، تحديث إصدارات PROGILIC (v21, v23, v25)',
      'إصلاح الأخطاء وتنفيذ التعديلات التقنية الخاصة بطلبات الزبائن'
    ],
    defaultPosition: 'مهندس برمجيات ودعم تقني',
    defaultSupervisor: 'المدير العام (Gérant)',
    defaultPermissions: buildDeptPermissions('technique')
  }
];

export function normalizeDepartmentId(dept) {
  const raw = String(dept || '').trim();
  if (!raw) return 'suivi';
  const low = raw.toLowerCase();
  if (low === 'pre_vente' || low === 'pre-vente' || low === 'pré-vente' || raw.includes('ما قبل البيع') || raw.includes('ما بعد البيع')) {
    return 'pre_vente';
  }
  if (low === 'commercial' || raw.includes('التجاري')) {
    return 'commercial';
  }
  if (low === 'suivi' || raw.includes('المتابعة')) {
    return 'suivi';
  }
  if (low === 'technique' || raw.includes('التقني')) {
    return 'technique';
  }
  if (low === 'gerant' || low === 'gérant' || raw.includes('الإدارة') || raw.includes('المدير')) {
    return 'gerant';
  }
  return 'suivi';
}

export const PERMISSION_DEFINITIONS = PERMISSION_GROUPS.flatMap(group =>
  group.permissions.map(p => ({
    key: p.key,
    label: p.label,
    group: group.legacyGroup || group.title,
    groupId: group.id,
    desc: p.desc,
    ...(p.legacyKey ? { legacyKey: p.legacyKey } : {})
  }))
);

const LEGACY_PERMISSION_MAP = {
  canViewClients: 'clients.view',
  canAddClients: 'clients.create',
  canEditClients: 'clients.edit',
  canDeleteClients: 'clients.delete',
  canExportData: 'clients.export',
  canManagePrograms: 'programs.view',
  canManageLicenses: 'programs.manage_licenses',
  canManageIssues: 'issues.view',
  canManageRequirements: 'features.view',
  canManageContacts: 'contacts.view_history',
  canViewDashboard: 'dashboard.view',
  canAccessAi: 'analytics.view',
  canManageEmployees: 'users.view',
  canDeleteEmployees: 'users.delete',
  canManageBackups: 'backup.view'
};

export function normalizePermissionsMap(perms = {}) {
  const input = perms && typeof perms === 'object' ? perms : {};
  const allowedSet = new Set(ALL_PERMISSIONS);
  const result = {};

  for (const [legacyKey, canonicalKey] of Object.entries(LEGACY_PERMISSION_MAP)) {
    if (typeof input[legacyKey] === 'boolean' && allowedSet.has(canonicalKey)) {
      result[canonicalKey] = input[legacyKey];
    }
  }
  for (const def of PERMISSION_DEFINITIONS) {
    if (def.legacyKey && typeof input[def.legacyKey] === 'boolean') {
      result[def.key] = input[def.legacyKey];
    }
  }
  for (const key of ALL_PERMISSIONS) {
    if (typeof input[key] === 'boolean') {
      result[key] = input[key];
    }
  }
  return result;
}

export function countGrantedPermissions(perms = {}) {
  const normalized = normalizePermissionsMap(perms);
  return ALL_PERMISSIONS.reduce((count, key) => count + (normalized[key] === true ? 1 : 0), 0);
}

export const INITIAL_EMPLOYEES = [];

function getCurrentUserUid() {
  try {
    const tid = getActiveTenantId();
    if (tid) return tid;
    if (auth && auth.currentUser && auth.currentUser.uid) {
      return auth.currentUser.uid;
    }
    if (currentUser && currentUser.uid) {
      return currentUser.uid;
    }
  } catch (e) {}
  return null;
}

/**
 * Returns all registered employees for the current user/company account
 */
export function getEmployees() {
  return S && Array.isArray(S.staffUsers) ? S.staffUsers : [];
}

/**
 * Saves the full list of employees for the current user/company account
 */
export function saveEmployees(employeesList) {
  try {
    const uid = getCurrentUserUid() || 'default';
    const safeList = Array.isArray(employeesList) ? employeesList : [];
    
    // Update reactive state store
    setStaffUsers(safeList, uid);
  } catch (e) {
    console.error("Failed saving employees:", e);
  }
}

/**
 * Gets a department by its ID
 */
export function getDepartment(deptId) {
  if (!deptId) return DEPARTMENTS[0];
  const found = DEPARTMENTS.find(d => 
    d.id === deptId || 
    d.titleAr === deptId || 
    d.titleFr === deptId || 
    (typeof d.name === 'string' && d.name === deptId)
  );
  if (found) return found;

  if (deptId === 'الإدارة العليا' || deptId === 'gerant') {
    return {
      id: 'gerant',
      num: 0,
      titleAr: 'الإدارة العليا',
      titleFr: 'Direction Générale',
      badgeClass: 'badge-gerant',
      color: '#38bdf8',
      bgSoft: 'rgba(56, 189, 248, 0.12)',
      borderSoft: 'rgba(56, 189, 248, 0.35)',
      icon: '👑',
      descriptionAr: 'الإشراف العام وتحديد الصلاحيات وإدارة فريق العمل',
      responsibilities: [
        'الإشراف العام على سير عمل المؤسسة وكافة الأقسام',
        'تحديد الصلاحيات الممنوحة لكل موظف وتعديلها',
        'إدارة قواعد البيانات والنسخ الاحتياطي وحماية السجلات',
        'متابعة مؤشرات الأداء والتقارير الإجمالية'
      ],
      defaultPosition: 'المدير العام (Gérant)',
      defaultSupervisor: '-',
      defaultPermissions: ALL_PERMISSIONS.reduce((acc, p) => ({ ...acc, [p]: true }), {})
    };
  }
  return DEPARTMENTS[0];
}

/**
 * Gets an employee by ID
 */
export function getEmployeeById(id) {
  const list = getEmployees();
  return list.find(e => e.id === id) || null;
}

/**
 * Creates or updates an employee and syncs to Firestore
 */
export function upsertEmployee(employeeData, options = {}) {
  const list = [...getEmployees()];
  const index = list.findIndex(e => e.id === employeeData.id);
  const uid = getCurrentUserUid() || 'default';
  
  // Hash password if supplied and remove any plaintext password
  let passwordHash = employeeData.passwordHash || undefined;
  let passwordSalt = employeeData.passwordSalt || undefined;
  if (employeeData.password && typeof employeeData.password === 'string' && employeeData.password.trim()) {
    const res = hashPassword(employeeData.password.trim());
    passwordHash = res.hash;
    passwordSalt = res.salt;
  }

  const sanitizedData = { ...employeeData };
  delete sanitizedData.password;
  delete sanitizedData.pwd;

  if (passwordHash) {
    sanitizedData.passwordHash = passwordHash;
    sanitizedData.passwordSalt = passwordSalt;
  }

  let finalEmp = null;

  if (index >= 0) {
    const prev = list[index];
    const nextStatus = sanitizedData.status || prev.status || 'نشط';
    const nextRole = sanitizedData.role !== undefined ? sanitizedData.role : prev.role;
    const nextPermissions = sanitizedData.permissions !== undefined ? sanitizedData.permissions : prev.permissions;
    const permissionsChanged = sanitizedData.permissions !== undefined && JSON.stringify(prev.permissions || {}) !== JSON.stringify(nextPermissions || {});
    const shouldRevokeSession = Boolean(
      passwordHash ||
      nextStatus !== (prev.status || 'نشط') ||
      nextRole !== prev.role ||
      permissionsChanged
    );
    const prevSessionVersion = Math.max(0, Math.floor(Number(prev.sessionVersion || 0)));

    list[index] = {
      ...prev,
      ...sanitizedData,
      tenantId: prev.tenantId || uid,
      name: sanitizedData.fullName || sanitizedData.name || prev.name,
      fullName: sanitizedData.fullName || sanitizedData.name || prev.fullName,
      status: nextStatus,
      sessionVersion: shouldRevokeSession ? prevSessionVersion + 1 : prevSessionVersion,
      updatedAt: new Date().toISOString()
    };
    // Ensure any legacy plaintext password is scrubbed
    delete list[index].password;
    delete list[index].pwd;
    finalEmp = list[index];
  } else {
    const rawNewId = employeeData.id || `emp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const newId = String(rawNewId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || `emp_${Date.now()}`;
    const fullName = employeeData.fullName || employeeData.name || 'موظف جديد';
    const newEmp = {
      id: newId,
      tenantId: uid,
      name: fullName,
      fullName: fullName,
      username: (employeeData.username || `emp_${Date.now()}`).trim().toLowerCase(),
      passwordHash: passwordHash || employeeData.passwordHash || null,
      passwordSalt: passwordSalt || employeeData.passwordSalt || null,
      department: employeeData.department || 'pre_vente',
      position: employeeData.position || getDepartment(employeeData.department).defaultPosition,
      supervisor: employeeData.supervisor || 'المدير العام (Gérant)',
      phone: employeeData.phone || '',
      email: employeeData.email || '',
      tasks: employeeData.tasks || getDepartment(employeeData.department).descriptionAr,
      status: employeeData.status || 'نشط',
      role: employeeData.role || 'employee',
      sessionVersion: 0,
      createdAt: employeeData.createdAt || new Date().toISOString().split('T')[0],
      updatedAt: new Date().toISOString(),
      lastLogin: null,
      permissions: employeeData.permissions ? {
        ...buildDeptPermissions(employeeData.department || 'pre_vente'),
        ...employeeData.permissions
      } : buildDeptPermissions(employeeData.department || 'pre_vente')
    };
    list.push(newEmp);
    finalEmp = newEmp;
  }

  saveEmployees(list);

  // Sync to Firestore under tenant isolation unless caller explicitly awaits cloud persistence
  if (!options?.skipCloudSync && uid && uid !== 'default' && finalEmp && !(typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    saveEmployeeForTenant(uid, finalEmp).catch(err => {
      console.warn("[EmployeeService] Background Firestore employee save notice:", err);
    });
  }

  return list;
}

/**
 * Retrieves the primary Gérant account object from staff list
 */
export function getGerantAccount() {
  const list = getEmployees();
  return list.find(e => e.role === 'GERANT' || e.id === 'gerant' || e.id === 'gerant-1') || null;
}

/**
 * Verifies the Admin (Gérant) password against salted cryptographic hash or active credentials
 */
export function verifyAdminPassword(password) {
  const cleanPass = (password || '').trim();
  if (!cleanPass) {
    return { success: false, message: 'يرجى إدخال كلمة مرور المسؤول العام (Gérant).' };
  }

  // 1. Verify caller has Gérant authority
  if (!isUserGerant()) {
    return { success: false, message: 'عذراً، فقط المسؤول العام (GERANT) يملك صلاحية التحقق وحذف المستخدمين.' };
  }

  const gerant = getGerantAccount();

  // 2. Check Gérant staff member salted cryptographic hash
  if (gerant && gerant.passwordHash && gerant.passwordSalt) {
    const isValid = verifyPassword(cleanPass, gerant.passwordHash, gerant.passwordSalt);
    if (isValid) {
      return { success: true };
    }
  }

  // 3. Check legacy unhashed password and auto-upgrade
  if (gerant && gerant.password) {
    if (gerant.password === cleanPass) {
      const { hash, salt } = hashPassword(cleanPass);
      gerant.passwordHash = hash;
      gerant.passwordSalt = salt;
      delete gerant.password;
      delete gerant.pwd;
      saveEmployees(getEmployees());
      return { success: true };
    }
  }

  // Strictly Online: No local caching of admin password hash

  // 5. If Gérant has no set password yet (e.g. freshly initialized session or default admin),
  // initialize and securely bind this password as the Gérant master password
  if (gerant && !gerant.passwordHash && !gerant.password) {
    const { hash, salt } = hashPassword(cleanPass);
    gerant.passwordHash = hash;
    gerant.passwordSalt = salt;
    delete gerant.password;
    delete gerant.pwd;
    saveEmployees(getEmployees());
    // Strictly Online: No local password binding
    return { success: true };
  }

  return { success: false, message: 'كلمة المرور غير صحيحة. يرجى إدخال كلمة مرور المسؤول العام الصحيحة للمتابعة.' };
}

/**
 * Securely deletes an employee after verifying the Admin (Gérant) password
 */
export function deleteEmployeeWithPassword(id, adminPassword) {
  if (!id) {
    return { success: false, message: 'معرف المستخدم غير محدد.' };
  }
  if (id === 'gerant' || id === 'gerant-1') {
    return { success: false, message: 'لا يمكن حذف حساب المسؤول العام الرئيسي (Gérant).' };
  }
  if (!isUserGerant() && !hasPermission('users.delete')) {
    return { success: false, message: 'عذراً، فقط المسؤول العام (GERANT) يملك صلاحية حذف المستخدمين.' };
  }

  const ver = verifyAdminPassword(adminPassword);
  if (!ver.success) {
    return ver;
  }

  deleteEmployee(id);
  return { success: true, message: 'تم التحقق من كلمة مرور المسؤول وحذف حساب المستخدم بنجاح.' };
}

/**
 * Deletes an employee by ID and syncs to Firestore
 */
export function deleteEmployee(id) {
  const uid = getCurrentUserUid() || 'default';
  const list = getEmployees().filter(e => e.id !== id);
  saveEmployees(list);

  if (uid && uid !== 'default' && id && !(typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    deleteEmployeeForTenant(uid, id).catch(err => {
      console.warn("[EmployeeService] Background Firestore employee delete notice:", err);
    });
  }

  return list;
}

/**
 * Updates permissions for an employee (strictly Gérant action) and syncs to Firestore
 */
export function updateEmployeePermissions(id, permissions, options = {}) {
  const list = getEmployees();
  const emp = list.find(e => e.id === id);
  if (!emp) return false;
  emp.permissions = { ...permissions };
  emp.sessionVersion = Math.max(0, Math.floor(Number(emp.sessionVersion || 0))) + 1;
  emp.updatedAt = new Date().toISOString();
  saveEmployees(list);

  if (currentStaffUser && currentStaffUser.id === id) {
    setCurrentStaffUser({ ...emp });
  }

  const uid = getCurrentUserUid() || 'default';
  if (!options?.skipCloudSync && uid && uid !== 'default' && !(typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    saveEmployeeForTenant(uid, emp).catch(err => {
      console.warn("[EmployeeService] Background Firestore permissions save notice:", err);
    });
  }

  return true;
}

/**
 * Updates an employee's password securely using salted cryptographic hashing (strictly Gérant action) and syncs to Firestore
 */
export function updateEmployeePassword(id, newPassword, options = {}) {
  const list = getEmployees();
  const emp = list.find(e => e.id === id);
  if (!emp) return false;
  const cleanPass = (newPassword || '').trim();
  if (!cleanPass) return false;
  
  const { hash, salt } = hashPassword(cleanPass);
  emp.passwordHash = hash;
  emp.passwordSalt = salt;
  emp.sessionVersion = Math.max(0, Math.floor(Number(emp.sessionVersion || 0))) + 1;
  emp.updatedAt = new Date().toISOString();
  // Remove any legacy plaintext password
  delete emp.password;
  delete emp.pwd;

  saveEmployees(list);

  const uid = getCurrentUserUid() || 'default';
  if (!options?.skipCloudSync && uid && uid !== 'default' && !(typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    saveEmployeeForTenant(uid, emp).catch(err => {
      console.warn("[EmployeeService] Background Firestore password save notice:", err);
    });
  }

  return true;
}

/**
 * Authenticates an employee by username/email and password using salted hash verification
 */
export function authenticateEmployee(loginInput, password) {
  const cleanLogin = (loginInput || '').trim().toLowerCase();
  const cleanPass = (password || '').trim();

  if (!cleanLogin || !cleanPass) {
    throw new Error('يرجى إدخال اسم المستخدم وكلمة المرور.');
  }

  const list = getEmployees();
  const emp = list.find(e => 
    (e.username.toLowerCase() === cleanLogin || (e.email && e.email.toLowerCase() === cleanLogin))
  );

  if (!emp) {
    throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة.');
  }

  let isValid = false;
  if (emp.passwordHash && emp.passwordSalt) {
    isValid = verifyPassword(cleanPass, emp.passwordHash, emp.passwordSalt);
  } else if (emp.password) {
    // Migration helper for legacy accounts: verify and auto-upgrade to salted hash
    if (emp.password === cleanPass) {
      isValid = true;
      const { hash, salt } = hashPassword(cleanPass);
      emp.passwordHash = hash;
      emp.passwordSalt = salt;
      delete emp.password;
      delete emp.pwd;
      saveEmployees(list);
    }
  }

  if (!isValid) {
    throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة.');
  }

  if (emp.status === 'معطل') {
    throw new Error('هذا الحساب معطل حالياً من طرف المسؤول العام (Gérant).');
  }

  // Update last login
  emp.lastLogin = new Date().toISOString();
  saveEmployees(list);

  return emp;
}

/**
 * Verifies an employee's password against stored cryptographic hash or credentials
 */
export function verifyEmployeePassword(employee, password) {
  if (!employee || !password || typeof password !== 'string' || !password.trim()) {
    return false;
  }
  const cleanPass = password.trim();
  if (employee.passwordHash && employee.passwordSalt) {
    return verifyPassword(cleanPass, employee.passwordHash, employee.passwordSalt);
  }
  if (employee.password) {
    return employee.password === cleanPass;
  }
  return false;
}

/**
 * Helper to determine if a user has Gérant (General Manager) authority.
 * Any account owner/admin across all accounts (not restricted to an employee session) has full Gérant authority.
 */
export function isUserGerant(user = currentUser) {
  if (currentStaffUser) {
    return currentStaffUser.role === 'GERANT';
  }
  return storeIsGerant();
}

/**
 * Helper to verify if the currently active user has a given permission.
 * Delegates to canonical store.js implementation which checks currentStaffUser.
 */
export function hasPermission(permissionKey) {
  return storeHasPermission(permissionKey);
}

/**
 * Logs in as an employee
 */
export function loginAsEmployeeSession(emp) {
  const tenantUid = (auth && auth.currentUser && auth.currentUser.uid) || (currentUser && currentUser.tenantId) || (currentUser && !currentUser.isEmployee ? currentUser.uid : null) || getActiveTenantId();
  const userObj = {
    uid: tenantUid || (currentUser && currentUser.uid) || emp.id,
    tenantId: tenantUid || (currentUser && currentUser.uid) || null,
    email: emp.email || `${emp.username}@progilic.dz`,
    displayName: emp.fullName,
    username: emp.username,
    isEmployee: true,
    role: 'employee',
    employeeId: emp.id,
    id: emp.id,
    department: emp.department,
    position: emp.position,
    supervisor: emp.supervisor,
    tasks: emp.tasks,
    permissions: emp.permissions || {},
    emailVerified: true
  };

  // Strictly Online: No local session persistence

  setCurrentStaffUser(emp);
  setCurrentUser(userObj);
  return userObj;
}

/**
 * Checks for stored active employee session on application start
 */
export function getStoredEmployeeSession() {
  return null;
}

/**
 * Clears employee session and returns to Gérant mode
 */
export function exitEmployeeSession() {
  const tenantUid = (auth && auth.currentUser && auth.currentUser.uid) || (currentUser && currentUser.tenantId) || currentUser?.uid;
  setCurrentStaffUser(null);
  if (auth && auth.currentUser) {
    setCurrentUser({
      uid: auth.currentUser.uid,
      tenantId: auth.currentUser.uid,
      email: auth.currentUser.email,
      displayName: auth.currentUser.displayName || auth.currentUser.email?.split('@')[0] || 'المسؤول العام (Gérant)',
      emailVerified: true,
      role: 'gerant',
      isEmployee: false
    });
  } else if (tenantUid) {
    setCurrentUser({
      uid: tenantUid,
      tenantId: tenantUid,
      displayName: 'المسؤول العام (Gérant)',
      role: 'gerant',
      isEmployee: false
    });
  }
}
