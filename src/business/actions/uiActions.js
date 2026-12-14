import { S, clients, setClients, updateState, currentUser, setCurrentUser, hasPermission, isGerant } from '../../state/store.js';
import { persist, loadClientSubcollectionsIfNeeded, hydrateAllClientSubcollections, stopClientDetailSync, enqueueSyncAction } from '../storage.js';
import { R } from '../../presentation/render-core.js';
import { logActivity, ActivityType, getTimeline, loadGlobalActivities } from '../timelineService.js';
import { loadClientTimeline } from './ticketActions.js';
import { loadSavedWeeklyReports } from './weeklyReportActions.js';
import { getBackups, deleteBackup } from '../idbStorage.js';
import { createSnapshotBackup, restoreFromBackup, downloadBackupJSON } from '../backupService.js';
import { auth, googleProvider, facebookProvider, appleProvider } from '../../firebase/config.js';
import { signInWithPopup, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, updateProfile } from 'firebase/auth';
import { gv, gc2, gc, gn, td } from '../../utils/index.js';
import { autoDetectFeatureOpp, computeScore } from '../intelligence.js';
import { showToast } from '../../utils/toast.js';
import { showConfirm, showPrompt } from '../../utils/confirm.js';
import { t } from '../../utils/i18n.js';
import { 
  addClientTransaction, 
  updateClientTransaction, 
  deleteClientTransaction, 
  saveClientSubItemTransaction, 
  deleteClientSubItemTransaction 
} from '../../firebase/service.js';
import { isConfirmedClientStatus, isUnconfirmedClientStatus, normalizeClientStatus } from '../clientStatus.js';



let lastDashboardActivitiesLoadMs = 0;

export function goBack() {
  stopClientDetailSync();
  S.view = 'list';
  S.selId = null;
  R();
}

export function toggleSidebar(force) {
  S.sidebarMobileOpen = typeof force === 'boolean' ? force : !S.sidebarMobileOpen;
  R();
}

export function toggleSidebarCollapse() {
  S.sidebarCollapsed = !S.sidebarCollapsed;
  try {
    localStorage.setItem('crm_sb_collapsed', S.sidebarCollapsed ? '1' : '0');
  } catch (e) {
    console.warn("localStorage.setItem failed for crm_sb_collapsed", e);
  }
  R();
}

export async function openWeeklyReportFromSidebar() {
  if (!hasPermission('reports.weekly') && !hasPermission('reports.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض التقرير الأسبوعي للعملاء.'), 'error');
    return;
  }
  await setView('dashboard');
  if (typeof document !== 'undefined') {
    setTimeout(() => {
      const el = document.getElementById('weekly-client-report');
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
  }
}

export async function setView(v) {
  if (v === 'dashboard' && !hasPermission('dashboard.view') && !hasPermission('reports.view') && !hasPermission('reports.weekly')) {
    showToast(t('⚠️ لا تملك صلاحية عرض لوحة القيادة أو التقارير.'), 'error');
    return;
  }
  if ((v === 'list' || v === 'detail') && !hasPermission('clients.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض قائمة وملفات العملاء.'), 'error');
    return;
  }
  if (v === 'employees' && !isGerant() && !hasPermission('users.view') && !hasPermission('departments.view') && !hasPermission('permissions.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض إدارة الموظفين والصلاحيات.'), 'error');
    return;
  }
  if (v === 'tasks' && !hasPermission('tasks.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض إدارة المهام والمتابعات.'), 'error');
    return;
  }
  if (v === 'backlog' && !hasPermission('backlog.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض قائمة التطوير (Backlog).'), 'error');
    return;
  }
  if ((v === 'timeline' || v === 'global-timeline') && !hasPermission('timeline.view')) {
    showToast(t('ليس لديك صلاحية عرض المخطط الزمني'), 'error');
    return;
  }
  if (v === 'credits' && !hasPermission('credits.view')) {
    showToast(t('⚠️ لا تملك صلاحية الوصول إلى إدارة الكريدي والمستحقات.'), 'error');
    return;
  }

  stopClientDetailSync();
  S.sidebarMobileOpen = false;
  if (v === 'dashboard') {
    S.view = 'dashboard';
    S.selId = null;
    R();
    const realtimeAlreadySynced = Boolean(
      S.hasConfirmedServerSync ||
      S.timelineCloudStatus === 'synced' ||
      S.timelineCloudStatus === 'cached'
    );
    const quotaActive = Boolean(S.quotaExceeded || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded));
    const shouldRefreshActs = !realtimeAlreadySynced &&
      (!Array.isArray(S.globalActivities) || S.globalActivities.length === 0) &&
      lastDashboardActivitiesLoadMs === 0 &&
      !quotaActive;
    if (shouldRefreshActs) {
      lastDashboardActivitiesLoadMs = Date.now();
      loadGlobalActivities().then(() => {
        if (S.view === 'dashboard') R();
      }).catch(console.warn);
      loadSavedWeeklyReports().catch(console.warn);
    } else if (!realtimeAlreadySynced && (!Array.isArray(S.weeklyReportHistory) || S.weeklyReportHistory.length === 0) && !quotaActive) {
      loadSavedWeeklyReports().catch(console.warn);
    }
    return;
  }
  if (v === 'timeline' || v === 'global-timeline') {
    S.view = 'global-timeline';
    S.selId = null;
    if (S.timelineCloudStatus !== 'synced' || !Array.isArray(S.globalActivities) || S.globalActivities.length === 0) {
      await loadGlobalActivities();
    }
  } else {
    S.view = v; 
    S.selId = null; 
  }
  R(); 
}

export function setTab(tabName) { 
  if (tabName === 'programs' && !hasPermission('programs.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض البرامج والتراخيص.'), 'error');
    return;
  }
  if (tabName === 'issues' && !hasPermission('issues.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض تذاكر المشاكل.'), 'error');
    return;
  }
  if (tabName === 'requirements' && !hasPermission('features.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض متطلبات وميزات التطوير.'), 'error');
    return;
  }
  if (tabName === 'contacts' && !hasPermission('contacts.view_history')) {
    showToast(t('⚠️ لا تملك صلاحية عرض سجل التواصل.'), 'error');
    return;
  }
  if (tabName === 'timeline' && !hasPermission('clients.view_timeline')) {
    showToast(t('ليس لديك صلاحية عرض الخط الزمني للعميل'), 'error');
    return;
  }
  if (tabName === 'report' && !hasPermission('clients.view_report') && !hasPermission('reports.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض تقرير حالة العميل.'), 'error');
    return;
  }
  if (tabName === 'intelligence' && !hasPermission('analytics.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض ذكاء وتوقعات العميل.'), 'error');
    return;
  }
  if (tabName === 'credits' && !hasPermission('credits.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض سجل الكريدي والمستحقات للعميل.'), 'error');
    return;
  }
  S.tab = tabName; 
  if (tabName === 'timeline' && S.selId) {
    loadClientTimeline(S.selId);
  }
  R(); 
}

export function setFil(f) { S.filter = f === 'خطر' ? 'الكل' : f; R(); }

export function onQ(q) { S.q = q; R(); }

export function openModal(m, formData) { 
  if (m === 'addClient' && !hasPermission('clients.create') && !hasPermission('canAddClients')) {
    showToast(t('⚠️ لا تملك صلاحية إضافة عميل جديد. الصلاحية مقتصرة ومحددة من طرف الرئيس (Gérant).'), 'error');
    return;
  }
  if (m === 'editClient' && !hasPermission('clients.edit') && !hasPermission('canEditClients')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل بيانات العملاء.'), 'error');
    return;
  }
  if (m === 'addProgram' && !hasPermission('programs.create')) {
    showToast(t('⚠️ لا تملك صلاحية إضافة برامج وتراخيص جديدة.'), 'error');
    return;
  }
  if ((m === 'editProg' || m === 'editProgram') && !hasPermission('programs.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل البرامج والتراخيص.'), 'error');
    return;
  }
  if ((m === 'syncProgramVersion' || m === 'logProgramUpdate') && !hasPermission('programs.sync_version') && !hasPermission('programs.edit')) {
    showToast(t('⚠️ لا تملك صلاحية مزامنة وتحديث إصدارات البرامج.'), 'error');
    return;
  }
  if (m === 'addIssue' && !hasPermission('issues.create')) {
    showToast(t('⚠️ لا تملك صلاحية تسجيل مشاكل أو تذاكر جديدة.'), 'error');
    return;
  }
  if (m === 'editIssue' && !hasPermission('issues.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل بيانات التذاكر.'), 'error');
    return;
  }
  if (m === 'addRequirement' && !hasPermission('features.create')) {
    showToast(t('⚠️ لا تملك صلاحية تسجيل متطلبات أو ميزات جديدة.'), 'error');
    return;
  }
  if ((m === 'editRequirement' || m === 'editReq') && !hasPermission('features.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل متطلبات التطوير.'), 'error');
    return;
  }
  if (m === 'addContact' && !hasPermission('contacts.create_entry')) {
    showToast(t('⚠️ لا تملك صلاحية تسجيل تواصل أو مكالمة جديدة.'), 'error');
    return;
  }
  if (m === 'backupManager' && !hasPermission('backup.view')) {
    showToast(t('⚠️ لا تملك صلاحية استعراض النسخ الاحتياطية.'), 'error');
    return;
  }
  if (m === 'dbPurge' && !isGerant() && !hasPermission('system.purge')) {
    showToast(t('⚠️ لا تملك صلاحية تصفية أو مسح بيانات النظام.'), 'error');
    return;
  }
  if (m === 'clientCleanup' && !hasPermission('clients.cleanup') && !hasPermission('clients.manage_status') && !hasPermission('clients.edit') && !hasPermission('canEditClients')) {
    showToast(t('⚠️ لا تملك صلاحية تصفية وتصنيف حالات العملاء.'), 'error');
    return;
  }
  if (m === 'geoReport' && !hasPermission('reports.geo') && !hasPermission('reports.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض التقرير الجغرافي للولايات.'), 'error');
    return;
  }
  if (m === 'licensesExplorer' && !hasPermission('programs.view_explorer') && !hasPermission('programs.view_licenses') && !hasPermission('programs.view')) {
    showToast(t('⚠️ لا تملك صلاحية استكشاف التراخيص والمنصات.'), 'error');
    return;
  }
  if (m === 'ticketsAndReqs' && !hasPermission('issues.view') && !hasPermission('features.view')) {
    showToast(t('⚠️ لا تملك صلاحية استعراض التذاكر والمتطلبات.'), 'error');
    return;
  }
  if (m === 'healthScoreExplainer' && !hasPermission('analytics.view_risks') && !hasPermission('analytics.view')) {
    showToast(t('⚠️ لا تملك صلاحية استعراض مؤشر صحة العملاء والمخاطر.'), 'error');
    return;
  }
  if (m === 'addTask' && !hasPermission('tasks.create')) {
    showToast(t('⚠️ لا تملك صلاحية إنشاء مهام جديدة.'), 'error');
    return;
  }
  if (m === 'editTask' && !hasPermission('tasks.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل المهام.'), 'error');
    return;
  }
  if (m === 'addBacklogItem' && !hasPermission('backlog.create')) {
    showToast(t('⚠️ لا تملك صلاحية إنشاء عناصر Backlog جديدة.'), 'error');
    return;
  }
  if (m === 'editBacklogItem' && !hasPermission('backlog.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل عناصر Backlog.'), 'error');
    return;
  }
  if (m === 'addEmployee' && !isGerant() && !hasPermission('users.create')) {
    showToast(t('⚠️ لا تملك صلاحية إضافة موظف جديد.'), 'error');
    return;
  }
  if ((m === 'editEmployee' || m === 'changeEmployeePassword') && !isGerant() && !hasPermission('users.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل حسابات الموظفين.'), 'error');
    return;
  }
  if (m === 'editEmployeePermissions' && !isGerant() && !hasPermission('permissions.view') && !hasPermission('permissions.assign') && !hasPermission('permissions.revoke')) {
    showToast(t('⚠️ لا تملك صلاحية إدارة صلاحيات الموظفين.'), 'error');
    return;
  }
  if (m === 'editStaffMember' && !isGerant() && !hasPermission('users.edit') && !hasPermission('users.create')) {
    showToast(t('⚠️ تعديل وإضافة المستخدمين محجوز حصرياً للرئيس (Gérant).'), 'error');
    return;
  }
  if (m === 'addCredit' && !hasPermission('credits.create')) {
    showToast(t('⚠️ لا تملك صلاحية تسجيل سجل كريدي جديد.'), 'error');
    return;
  }
  if (m === 'editCredit' && !hasPermission('credits.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل سجلات الكريدي.'), 'error');
    return;
  }
  if (m === 'recordCreditPayment' && !hasPermission('credits.collect')) {
    showToast(t('⚠️ لا تملك صلاحية تحصيل أو تسجيل دفعات الكريدي.'), 'error');
    return;
  }
  if (m === 'viewCreditPayments' && !hasPermission('credits.view')) {
    showToast(t('⚠️ لا تملك صلاحية الاطلاع على تفاصيل الكريدي.'), 'error');
    return;
  }

  S.modal = m; 
  S.form = formData || {}; 
  if (m === 'backupManager') {
    loadBackupsList();
  }
  R(); 
}

export function closeModal() { S.modal = null; S.form = {}; R(); }

export function bkClose(e) {
  // Intentional safe behavior: Do not close modal on background click to prevent accidental data loss
  // Users must explicitly click Cancel (إلغاء) or Close (×)
}

export function setAdvFil(key, val) {
  if (!hasPermission('filters.advanced')) return;
  if (key === 'fWilaya' && !hasPermission('filters.by_wilaya')) return;
  if (key === 'fProgram' && !hasPermission('filters.by_program')) return;
  if (!['fWilaya', 'fCommune', 'fActivity', 'fActType', 'fProgram'].includes(key)) return;
  S[key] = val;
  if (key === 'fWilaya') S.fCommune = '';
  if (key === 'fActivity') S.fActType = '';
  R();
}

export function clearAdvFil() {
  if (!hasPermission('filters.advanced')) return;
  S.fWilaya = ''; S.fCommune = ''; S.fActivity = ''; S.fActType = ''; S.fProgram = '';
  R();
}

export function toggleAdvFil() {
  if (!hasPermission('filters.advanced')) return;
  S.showAdvFil = !S.showAdvFil;
  R();
}

export function setSortBy(key) { S.sortBy = key; R(); }

export function toggleSortOrder() { S.sortOrder = S.sortOrder === 'asc' ? 'desc' : 'asc'; R(); }

export function toggleDark() {
  if (!hasPermission('settings.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل إعدادات المظهر.'), 'error');
    return;
  }
  const on = document.body.classList.toggle('dark');
  try {
    localStorage.setItem('crm_dark', on ? '1' : '0');
  } catch (e) {
    console.warn("localStorage.setItem failed for crm_dark", e);
  }
  const btn = document.getElementById('dmBtn');
  if (btn) {
    btn.innerHTML = on
      ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
  }
}

export function initDark() {
  let isDark = true;
  try {
    const stored = localStorage.getItem('crm_dark');
    isDark = stored === null ? true : stored === '1';
  } catch (e) {
    console.warn("localStorage.getItem failed for crm_dark", e);
  }
  if (isDark) {
    document.body.classList.add('dark');
  } else {
    document.body.classList.remove('dark');
  }
}

export function setDbFilter(key, val) {
  S[key] = val;
  if (key === 'dbSearchQuery') {
    S.q = val;
  }
  R();
}

export function setDbPeriod(period) {
  S.dbPeriod = Number(period) || 30;
  R();
}

export function setDbWilaya(wilaya) {
  S.dbWilaya = wilaya || 'all';
  if (S.weeklyReportMode === 'snapshot') {
    S.weeklyReportMode = 'live';
    S.weeklyReportData = null;
  }
  R();
}

export function exportDashboardReport() {
  if (!hasPermission('reports.export')) {
    showToast(t('⚠️ لا تملك صلاحية تصدير التقارير.'), 'error');
    return;
  }
  const dateStr = new Date().toISOString().split('T')[0];
  const selectedWilaya = S.dbWilaya || 'all';
  const targetClients = selectedWilaya === 'all'
    ? clients
    : clients.filter(c => c.wilaya === selectedWilaya);
  const totalClients = targetClients.length;
  const confirmedClients = targetClients.filter(c => isConfirmedClientStatus(c.status)).length;
  const unconfirmedClients = targetClients.filter(c => isUnconfirmedClientStatus(c.status)).length;
  const totalPrograms = targetClients.reduce((acc, c) => acc + ((c.programs?.length || 0) > 0 ? c.programs.length : Math.max(Number(c.programsCount) || 0, Array.isArray(c.programNames) ? c.programNames.length : 0)), 0);
  const totalDevices = targetClients.reduce((acc, c) => {
    const progs = c.programs || [];
    if (progs.length > 0) {
      return acc + progs.reduce((pacc, p) => pacc + (Number(p.installationsCount) || 1), 0);
    }
    return acc + (Number(c.installationsCount) || 0);
  }, 0);
  const openIssues = targetClients.reduce((acc, c) => {
    const iss = c.issues || [];
    if (iss.length > 0 || c._subcollectionsLoaded) {
      return acc + iss.filter(i => i.status === 'مفتوح' || i.status === 'قيد المعالجة' || i.status === 'جديد').length;
    }
    return acc + (Number(c.openIssuesCount) || 0);
  }, 0);
  
  let csvContent = '\uFEFF';
  csvContent += 'تقرير لوحة القيادة — PROGILIC CRM v3\n';
  csvContent += `تاريخ التصدير: ${dateStr}\n`;
  if (selectedWilaya !== 'all') {
    csvContent += `الولاية المحددة: ${selectedWilaya}\n`;
  }
  csvContent += `إجمالي العملاء: ${totalClients} (مؤكد: ${confirmedClients} | غير مؤكد: ${unconfirmedClients})\n`;
  csvContent += `البرامج المرخصة: ${totalPrograms} على ${totalDevices} جهازاً\n`;
  csvContent += `تذاكر الدعم المفتوحة: ${openIssues}\n\n`;
  csvContent += 'اسم العميل,الولاية,الحالة,النقاط,البرامج,الأجهزة,المشاكل المفتوحة\n';
  
  targetClients.forEach(c => {
    const progsList = c.programs || [];
    const progs = progsList.map(p => p.programName).join(' + ') || c.programNames?.join(' + ') || '';
    const inst = progsList.length > 0
      ? progsList.reduce((a, p) => a + (Number(p.installationsCount) || 1), 0)
      : (Number(c.installationsCount) || 0);
    const iss = (c.issues || []).length > 0 || c._subcollectionsLoaded
      ? (c.issues || []).filter(i => i.status === 'مفتوح' || i.status === 'قيد المعالجة' || i.status === 'جديد').length
      : (Number(c.openIssuesCount) || 0);
    const sc = c._subcollectionsLoaded ? computeScore(c).total : (c.score !== undefined ? Number(c.score) : computeScore(c).total);
    csvContent += `"${(c.fullName || '').replace(/"/g, '""')}","${c.wilaya || ''}","${normalizeClientStatus(c.status)}",${sc},"${progs}",${inst},${iss}\n`;
  });

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `progilic-dashboard-report-${dateStr}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(t('تم تصدير تقرير لوحة القيادة بنجاح'));
}

export function openGeoReportModal() {
  if (!hasPermission('reports.geo') && !hasPermission('reports.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض التقرير الجغرافي للولايات.'), 'error');
    return;
  }
  openModal('geoReport');
}

export function openTicketsAndReqsModal(tab = 'issues', filter = 'all') {
  const canIssues = hasPermission('issues.view');
  const canReqs = hasPermission('features.view');
  if (!canIssues && !canReqs) {
    showToast(t('⚠️ لا تملك صلاحية استعراض التذاكر والمتطلبات.'), 'error');
    return;
  }
  const safeTab = tab === 'requirements'
    ? (canReqs ? 'requirements' : 'issues')
    : (canIssues ? 'issues' : 'requirements');
  const needsTicketsOrReqsHydration = (c) => Boolean(
    c && !c._subcollectionsLoaded && (
      Number(c.openIssuesCount || 0) > 0 ||
      Number(c.solvedIssuesCount || 0) > 0 ||
      Number(c.requirementsCount || 0) > 0 ||
      c.openIssuesCount === undefined ||
      c.requirementsCount === undefined
    )
  );
  if (clients.some(needsTicketsOrReqsHydration)) {
    hydrateAllClientSubcollections(null, { filterClient: needsTicketsOrReqsHydration }).catch(console.warn);
  }
  openModal('ticketsAndReqs', { tab: safeTab, filter, search: '' });
}

export function openHealthScoreExplainerModal() {
  if (!hasPermission('analytics.view_risks') && !hasPermission('analytics.view')) {
    showToast(t('⚠️ لا تملك صلاحية استعراض مؤشر صحة العملاء والمخاطر.'), 'error');
    return;
  }
  openModal('healthScoreExplainer');
}

export function openLicensesExplorerModal(platform = 'all', version = 'all', type = 'all') {
  if (!hasPermission('programs.view_explorer') && !hasPermission('programs.view_licenses') && !hasPermission('programs.view')) {
    showToast(t('⚠️ لا تملك صلاحية استكشاف التراخيص والمنصات.'), 'error');
    return;
  }
  const needsProgramsHydration = (c) => Boolean(
    c && !c._subcollectionsLoaded &&
    (c.programsCount === undefined || Number(c.programsCount) > 0) &&
    (!Array.isArray(c.programs) || c.programs.length === 0)
  );
  if (clients.some(needsProgramsHydration)) {
    hydrateAllClientSubcollections(null, { filterClient: needsProgramsHydration }).catch(console.warn);
  }
  openModal('licensesExplorer', { platform, version, type, search: '' });
}

export function openClientCleanupModal() {
  if (!hasPermission('clients.cleanup') && !hasPermission('clients.manage_status') && !hasPermission('clients.edit') && !hasPermission('canEditClients')) {
    showToast(t('⚠️ لا تملك صلاحية تصفية وتصنيف حالات العملاء.'), 'error');
    return;
  }
  S.cleanupMode = 'balanced';
  S.cleanupIsExecuting = false;
  openModal('clientCleanup');
}

export function exportLicensesCSV() {
  if (!hasPermission('programs.export') && !hasPermission('clients.export') && !hasPermission('reports.export')) {
    showToast(t('⚠️ لا تملك صلاحية تصدير بيانات التراخيص والبرامج.'), 'error');
    return;
  }
  const canViewPhone = hasPermission('clients.view_sensitive');
  const dateStr = new Date().toISOString().split('T')[0];
  const allLicenses = [];
  clients.forEach(c => {
    const progs = c.programs || [];
    const safePhone = canViewPhone ? (c.phone || '') : '********';
    if (progs.length > 0) {
      progs.forEach(p => {
        allLicenses.push({
          clientName: c.fullName || '',
          company: c.company || '',
          wilaya: c.wilaya || '',
          phone: safePhone,
          status: normalizeClientStatus(c.status),
          platform: p.platform || 'Desktop',
          type: p.type || 'تجاري',
          version: p.version || '',
          devices: Number(p.installationsCount) || 1,
          startDate: p.startDate || c.startDate || ''
        });
      });
    } else {
      const summaryProgCount = Math.max(Number(c.programsCount) || 0, Array.isArray(c.programNames) ? c.programNames.length : 0);
      if (summaryProgCount > 0) {
        const names = Array.isArray(c.programNames) && c.programNames.length > 0
          ? c.programNames
          : Array(summaryProgCount).fill('PROGILIC');
        names.forEach(name => {
          const lower = String(name || '').toLowerCase();
          const plat = lower.startsWith('mobile') || lower.includes('vdd') || lower.includes('التاجر') || lower.includes('لوحة القيادة')
            ? 'Mobile'
            : (lower.startsWith('web') || lower.includes('الويب') ? 'Web' : 'Desktop');
          const vMatch = (name || '').match(/V\d+/i);
          allLicenses.push({
            clientName: c.fullName || '',
            company: c.company || '',
            wilaya: c.wilaya || '',
            phone: safePhone,
            status: normalizeClientStatus(c.status),
            platform: plat,
            type: 'تجاري',
            version: vMatch ? vMatch[0].toUpperCase() : '',
            devices: Math.max(1, Math.round((Number(c.installationsCount) || summaryProgCount) / summaryProgCount)),
            startDate: c.startDate || ''
          });
        });
      }
    }
  });

  let csv = '\uFEFFتقرير التراخيص والبرامج حسب الإصدار — PROGILIC CRM v3\n';
  csv += `تاريخ التصدير: ${dateStr}\n`;
  csv += `إجمالي التراخيص المسجلة: ${allLicenses.length}\n\n`;
  csv += 'اسم العميل,المؤسسة,الولاية,الهاتف,الحالة,المنصة,نوع البرنامج,الإصدار,الأجهزة المرخصة,تاريخ البدء\n';

  allLicenses.forEach(l => {
    csv += `"${(l.clientName).replace(/"/g, '""')}","${(l.company).replace(/"/g, '""')}","${l.wilaya}","${l.phone}","${l.status}","${l.platform}","${l.type}","${l.version}",${l.devices},"${l.startDate}"\n`;
  });

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `progilic-licenses-report-${dateStr}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(t('تم تصدير تقرير التراخيص بنجاح'));
}

export function exportGeoReport() {
  if (!hasPermission('reports.export')) {
    showToast(t('⚠️ لا تملك صلاحية تصدير التقارير.'), 'error');
    return;
  }
  const dateStr = new Date().toISOString().split('T')[0];
  const wilayaCounts = {};
  clients.forEach(c => {
    const w = (c.wilaya || 'غير محدد').trim();
    if (!wilayaCounts[w]) wilayaCounts[w] = { total: 0, confirmed: 0, unconfirmed: 0, scoreSum: 0, issues: 0, progs: 0 };
    wilayaCounts[w].total++;
    if (isConfirmedClientStatus(c.status)) wilayaCounts[w].confirmed++;
    else wilayaCounts[w].unconfirmed++;
    const sc = c._subcollectionsLoaded ? computeScore(c).total : (c.score !== undefined ? Number(c.score) : computeScore(c).total);
    wilayaCounts[w].scoreSum += sc;
    const issCount = (c.issues || []).length > 0 || c._subcollectionsLoaded
      ? (c.issues || []).filter(i => i.status === 'مفتوح' || i.status === 'قيد المعالجة' || i.status === 'جديد').length
      : (Number(c.openIssuesCount) || 0);
    wilayaCounts[w].issues += issCount;
    wilayaCounts[w].progs += (c.programs || []).length || Number(c.programsCount) || (c.programNames?.length || 0);
  });

  let csv = '\uFEFFالتقرير الجغرافي للولايات — PROGILIC CRM v3\n';
  csv += `تاريخ التصدير: ${dateStr}\n`;
  csv += 'الولاية,إجمالي العملاء,مؤكد,غير مؤكد,البرامج المرخصة,المشاكل المفتوحة,متوسط صحة العملاء\n';

  Object.entries(wilayaCounts).sort((a,b) => b[1].total - a[1].total).forEach(([w, d]) => {
    const avg = d.total ? Math.round(d.scoreSum / d.total) : 0;
    csv += `"${w}",${d.total},${d.confirmed},${d.unconfirmed},${d.progs},${d.issues},${avg}\n`;
  });

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `progilic-geo-report-${dateStr}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(t('تم تصدير التقرير الجغرافي بنجاح'));
}

export function setDbPage(page) {
  S.dbPage = Math.max(1, Number(page) || 1);
  R();
}

export function setDbPageSize(size) {
  S.dbPageSize = Number(size) || 25;
  R();
}

export function setDbTab(tab) {
  S.dbActiveTab = tab;
  R();
}

export function resetDbFilters() {
  S.dbSearchQuery = '';
  S.q = '';
  S.dbWilaya = 'all';
  S.dbPeriod = 30;
  R();
}
