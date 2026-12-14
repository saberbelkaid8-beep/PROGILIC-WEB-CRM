import { S, clients, currentUser, currentStaffUser, getActiveTenantId, hasPermission, subscribe } from '../../state/store.js';
import { R } from '../../presentation/render-core.js';
import { showToast } from '../../utils/toast.js';
import { t } from '../../utils/i18n.js';
import { hydrateAllClientSubcollections, loadDataFromFirestore } from '../storage.js';
import { loadGlobalActivities } from '../timelineService.js';
import {
  getTenantActivitiesInRange,
  getTenantWeeklyReports,
  saveTenantWeeklyReport
} from '../../firebase/service.js';
import {
  buildWeeklyClientReport,
  formatWeeklyReportCSV,
  formatWeeklyReportMarkdown,
  getPeriodBounds,
  getWeekBounds,
  getWeeklyReportFingerprint
} from '../weeklyReportService.js';

const AUTO_SYNC_DEBOUNCE_MS = 15_000;
let _autoSyncTimer = null;
let _autoSyncInFlight = false;
let _autoSyncQueuedAgain = false;
let _autoSyncUnsubscribe = null;
let _lastInputSig = '';
let _activeAutoSyncTenant = null;
const _syncedFingerprints = new Map();

function mergeActivityLists(...lists) {
  const map = new Map();
  lists.flat().filter(Boolean).forEach(act => {
    const key = String(act.id || `${act.timestamp}_${act.type}_${act.clientId || ''}`);
    map.set(key, act);
  });
  return [...map.values()].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
}

function getActorDisplayName() {
  return currentStaffUser?.fullName || currentUser?.displayName || currentUser?.email || '';
}

function computeCrmWeeklyInputSig(tenantId) {
  const clientSig = (Array.isArray(clients) ? clients : [])
    .filter(Boolean)
    .map(c => [
      c.id,
      c.updatedAt || '',
      c.status || '',
      c.wilaya || '',
      c.programsCount ?? (c.programs || []).length,
      c.contactsCount ?? (c.contactHistory || []).length,
      c.openIssuesCount ?? 0,
      c.solvedIssuesCount ?? 0,
      c.requirementsCount ?? (c.requirements || []).length,
      c._subcollectionsLoaded ? 1 : 0
    ].join(':'))
    .join('|');
  const acts = Array.isArray(S.globalActivities) ? S.globalActivities : [];
  const topAct = acts[0];
  const actSig = `${acts.length}:${topAct?.id || ''}:${topAct?.timestamp || ''}`;
  const tasks = Array.isArray(S.tasks) ? S.tasks : [];
  const taskSig = tasks
    .filter(Boolean)
    .map(tk => `${tk.id}:${tk.status || ''}:${tk.updatedAt || ''}:${tk.completedAt || ''}`)
    .join('|');
  const periodType = S.weeklyReportPeriodType || 'weekly';
  return `${tenantId || ''}|${periodType}|${Number(S.weeklyReportOffset) || 0}|${S.dbWilaya || 'all'}|${clientSig}|${actSig}|${taskSig}`;
}

export function resetWeeklyReportAutoSyncState() {
  if (_autoSyncTimer) {
    clearTimeout(_autoSyncTimer);
    _autoSyncTimer = null;
  }
  _autoSyncInFlight = false;
  _autoSyncQueuedAgain = false;
  _lastInputSig = '';
  _activeAutoSyncTenant = null;
  _syncedFingerprints.clear();
}

export function getActiveReport(offset = S.weeklyReportOffset || 0, periodType = S.weeklyReportPeriodType || 'weekly') {
  const safeOffset = Number(offset) || 0;
  const safeType = (periodType === 'monthly' || periodType === 'yearly') ? periodType : 'weekly';
  const wilayaScope = S.dbWilaya || 'all';
  if (
    S.weeklyReportMode === 'snapshot' &&
    S.weeklyReportData &&
    (S.weeklyReportData.periodType || 'weekly') === safeType &&
    Number(S.weeklyReportData.weekOffset ?? S.weeklyReportData.offset) === safeOffset &&
    (S.weeklyReportData.wilayaScope || 'all') === wilayaScope
  ) {
    return S.weeklyReportData;
  }
  return buildWeeklyClientReport({
    clients,
    activities: S.globalActivities || [],
    tasks: S.tasks || [],
    periodType: safeType,
    offset: safeOffset,
    weekOffset: safeOffset,
    wilaya: wilayaScope,
    source: 'live-sync',
    generatedBy: getActorDisplayName()
  });
}

export async function flushWeeklyReportAutoSync(options = {}) {
  const tenantId = options.tenantId || getActiveTenantId();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const quotaExceeded = Boolean(S.quotaExceeded) || (typeof globalThis !== 'undefined' && Boolean(globalThis.__progilicFirestoreQuotaExceeded));

  if (!tenantId || !currentUser || !isOnline || S.isOnline === false || quotaExceeded) {
    return null;
  }
  if (!hasPermission('reports.weekly') && !hasPermission('reports.view') && !hasPermission('dashboard.view')) {
    return null;
  }
  if (S.weeklyReportMode === 'snapshot' || S.weeklyReportLoading) {
    return null;
  }
  if (_autoSyncInFlight) {
    _autoSyncQueuedAgain = true;
    return null;
  }

  const periodType = options.periodType || S.weeklyReportPeriodType || 'weekly';
  const weekOffset = options.weekOffset !== undefined
    ? Number(options.weekOffset) || 0
    : (Number(S.weeklyReportOffset) || 0);
  const wilayaScope = options.wilaya || S.dbWilaya || 'all';

  const report = buildWeeklyClientReport({
    clients,
    activities: S.globalActivities || [],
    tasks: S.tasks || [],
    periodType,
    offset: weekOffset,
    weekOffset,
    wilaya: wilayaScope,
    source: 'auto-sync',
    generatedBy: getActorDisplayName() || 'النظام التلقائي'
  });

  const fp = getWeeklyReportFingerprint(report);
  const historyList = Array.isArray(S.weeklyReportHistory) ? S.weeklyReportHistory : [];
  const existingSaved = historyList.find(item => item && item.id === report.id);
  const existingFp = existingSaved ? getWeeklyReportFingerprint(existingSaved) : '';

  if (_syncedFingerprints.get(report.id) === fp || (existingFp && existingFp === fp)) {
    _syncedFingerprints.set(report.id, fp);
    return null;
  }

  if (!existingSaved && (Number(report.summary?.totalEvents) || 0) === 0) {
    _syncedFingerprints.set(report.id, fp);
    return null;
  }

  _autoSyncInFlight = true;
  S.weeklyReportAutoSyncing = true;

  try {
    const saved = await saveTenantWeeklyReport(tenantId, report);
    if (saved) {
      _syncedFingerprints.set(saved.id, fp);
      const prevHistory = Array.isArray(S.weeklyReportHistory) ? S.weeklyReportHistory : [];
      S.weeklyReportHistory = [
        saved,
        ...prevHistory.filter(item => item && item.id !== saved.id)
      ].slice(0, 12);
      S.weeklyReportLastAutoSyncAt = saved.generatedAt || new Date().toISOString();
    }
    return saved || report;
  } catch (err) {
    console.warn('[WeeklyReport] Auto-sync to Firestore skipped:', err?.message || err);
    return null;
  } finally {
    _autoSyncInFlight = false;
    S.weeklyReportAutoSyncing = false;
    if (_autoSyncQueuedAgain) {
      _autoSyncQueuedAgain = false;
      scheduleWeeklyReportAutoSync();
    }
  }
}

export function scheduleWeeklyReportAutoSync(delayMs = AUTO_SYNC_DEBOUNCE_MS) {
  const tenantId = getActiveTenantId();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const quotaExceeded = Boolean(S.quotaExceeded) || (typeof globalThis !== 'undefined' && Boolean(globalThis.__progilicFirestoreQuotaExceeded));

  if (!tenantId || !currentUser || !S.hasConfirmedServerSync || !isOnline || S.isOnline === false || quotaExceeded) {
    if (!tenantId || !currentUser) {
      resetWeeklyReportAutoSyncState();
    }
    return false;
  }

  if (_activeAutoSyncTenant && _activeAutoSyncTenant !== tenantId) {
    resetWeeklyReportAutoSyncState();
  }
  _activeAutoSyncTenant = tenantId;

  if (S.weeklyReportMode === 'snapshot' || S.weeklyReportLoading) {
    return false;
  }

  const sig = computeCrmWeeklyInputSig(tenantId);
  if (sig === _lastInputSig) {
    return false;
  }
  _lastInputSig = sig;

  if (_autoSyncTimer) {
    clearTimeout(_autoSyncTimer);
  }
  _autoSyncTimer = setTimeout(() => {
    _autoSyncTimer = null;
    flushWeeklyReportAutoSync({ tenantId }).catch(console.warn);
  }, Math.max(0, Number(delayMs) || 0));

  return true;
}

export function initWeeklyReportRealtimeAutoSync() {
  if (_autoSyncUnsubscribe) return _autoSyncUnsubscribe;
  _autoSyncUnsubscribe = subscribe(() => {
    scheduleWeeklyReportAutoSync();
  });
  return _autoSyncUnsubscribe;
}

export async function generateWeeklyReport(options = {}) {
  if (!hasPermission('reports.weekly') && !hasPermission('reports.view')) {
    if (!options.silent) {
      showToast(t('⚠️ لا تملك صلاحية توليد أو عرض التقرير الأسبوعي.'), 'error');
    }
    return null;
  }

  const periodType = options.periodType || S.weeklyReportPeriodType || 'weekly';
  const weekOffset = options.weekOffset !== undefined
    ? Number(options.weekOffset) || 0
    : (Number(S.weeklyReportOffset) || 0);
  const saveToFirestore = options.saveToFirestore !== false;

  S.weeklyReportPeriodType = periodType;
  S.weeklyReportOffset = weekOffset;
  S.weeklyReportMode = 'live';
  S.weeklyReportLoading = true;
  S.weeklyReportError = null;
  R();

  const bounds = getPeriodBounds(periodType, weekOffset);
  const tenantId = getActiveTenantId();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const quotaExceeded = typeof globalThis !== 'undefined' && Boolean(globalThis.__progilicFirestoreQuotaExceeded);

  let mergedActivities = Array.isArray(S.globalActivities) ? [...S.globalActivities] : [];
  let source = 'firestore';

  try {
    if (tenantId && isOnline && !quotaExceeded) {
      if (clients.length === 0 && typeof loadDataFromFirestore === 'function') {
        await loadDataFromFirestore(tenantId);
      }

      if (clients.some(c => c && !c._subcollectionsLoaded)) {
        await hydrateAllClientSubcollections(tenantId);
      }

      const startIso = bounds.prevPeriodStart.toISOString();
      const endIso = bounds.periodEndExclusive.toISOString();
      const fetchedActivities = await getTenantActivitiesInRange(tenantId, startIso, endIso, 600);
      if (Array.isArray(fetchedActivities) && fetchedActivities.length > 0) {
        mergedActivities = mergeActivityLists(mergedActivities, fetchedActivities);
        S.globalActivities = mergedActivities;
      } else if (mergedActivities.length === 0) {
        await loadGlobalActivities();
        mergedActivities = Array.isArray(S.globalActivities) ? [...S.globalActivities] : [];
      }
    } else {
      source = quotaExceeded ? 'quota-cache' : 'offline-cache';
    }

    const report = buildWeeklyClientReport({
      clients,
      activities: mergedActivities,
      tasks: S.tasks || [],
      periodType,
      offset: weekOffset,
      weekOffset,
      wilaya: S.dbWilaya || 'all',
      source,
      generatedBy: getActorDisplayName() || 'المدير العام'
    });

    if (saveToFirestore && tenantId && isOnline && !quotaExceeded) {
      try {
        const saved = await saveTenantWeeklyReport(tenantId, report);
        if (saved) {
          _syncedFingerprints.set(saved.id, getWeeklyReportFingerprint(saved));
          const prevHistory = Array.isArray(S.weeklyReportHistory) ? S.weeklyReportHistory : [];
          S.weeklyReportHistory = [
            saved,
            ...prevHistory.filter(item => item && item.id !== saved.id)
          ].slice(0, 12);
          S.weeklyReportLastAutoSyncAt = saved.generatedAt || report.generatedAt;
        }
      } catch (saveErr) {
        console.warn('[WeeklyReport] Firestore snapshot save skipped:', saveErr);
      }
    }

    S.weeklyReportData = report;
    S.weeklyReportMode = 'live';
    S.weeklyReportLoading = false;
    S.weeklyReportError = null;
    R();

    if (!options.silent) {
      const typeLabel = periodType === 'monthly' ? t('الشهري') : (periodType === 'yearly' ? t('السنوي') : t('الأسبوعي'));
      showToast(`${t('تم توليد التقرير')} ${typeLabel} ${t('من بيانات Firestore بنجاح')}`);
    }
    return report;
  } catch (error) {
    console.error('[WeeklyReport] Generation failed:', error);
    S.weeklyReportLoading = false;
    S.weeklyReportError = error?.message || t('تعذر جلب بيانات التقرير من Firestore');
    if (clients.length > 0 || mergedActivities.length > 0) {
      S.weeklyReportData = buildWeeklyClientReport({
        clients,
        activities: mergedActivities,
        tasks: S.tasks || [],
        periodType,
        offset: weekOffset,
        weekOffset,
        wilaya: S.dbWilaya || 'all',
        source: 'fallback-cache',
        generatedBy: getActorDisplayName()
      });
    }
    R();
    if (!options.silent) {
      showToast(t('تعذر تحديث التقرير من Firestore، تم عرض أحدث البيانات المتاحة'), 'warning');
    }
    return S.weeklyReportData || null;
  }
}

export async function loadSavedWeeklyReports() {
  const tenantId = getActiveTenantId();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const quotaExceeded = typeof globalThis !== 'undefined' && Boolean(globalThis.__progilicFirestoreQuotaExceeded);
  if (!tenantId || !isOnline || quotaExceeded) return [];
  try {
    const reports = await getTenantWeeklyReports(tenantId, 12);
    S.weeklyReportHistory = Array.isArray(reports) ? reports : [];
    R();
    return S.weeklyReportHistory;
  } catch (err) {
    console.warn('[WeeklyReport] Could not list saved Firestore reports:', err);
    return [];
  }
}

export function setWeeklyReportRange(offset) {
  if (!hasPermission('reports.weekly') && !hasPermission('reports.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض التقرير الأسبوعي للعملاء.'), 'error');
    return;
  }
  const safeOffset = Number(offset) || 0;
  S.weeklyReportOffset = safeOffset;
  S.weeklyReportMode = 'live';
  S.weeklyReportError = null;
  S.weeklyReportData = buildWeeklyClientReport({
    clients,
    activities: S.globalActivities || [],
    tasks: S.tasks || [],
    periodType: S.weeklyReportPeriodType || 'weekly',
    offset: safeOffset,
    weekOffset: safeOffset,
    wilaya: S.dbWilaya || 'all',
    source: 'live-sync',
    generatedBy: getActorDisplayName()
  });
  R();
}

export function setWeeklyReportPeriodType(periodType) {
  if (!hasPermission('reports.weekly') && !hasPermission('reports.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض التقرير الأسبوعي للعملاء.'), 'error');
    return;
  }
  const safeType = (periodType === 'monthly' || periodType === 'yearly') ? periodType : 'weekly';
  if (S.weeklyReportPeriodType === safeType && S.weeklyReportMode === 'live' && S.weeklyReportData) return;
  S.weeklyReportPeriodType = safeType;
  S.weeklyReportOffset = 0;
  S.weeklyReportMode = 'live';
  S.weeklyReportData = buildWeeklyClientReport({
    clients,
    activities: S.globalActivities || [],
    tasks: S.tasks || [],
    periodType: safeType,
    offset: 0,
    weekOffset: 0,
    wilaya: S.dbWilaya || 'all',
    source: 'live-sync',
    generatedBy: getActorDisplayName()
  });
  S.weeklyReportError = null;
  R();
}

export function returnToLiveWeeklyReport() {
  S.weeklyReportMode = 'live';
  S.weeklyReportData = null;
  S.weeklyReportError = null;
  R();
}

export function selectSavedWeeklyReport(reportId) {
  if (!hasPermission('reports.weekly') && !hasPermission('reports.view')) {
    showToast(t('⚠️ لا تملك صلاحية عرض التقرير الأسبوعي للعملاء.'), 'error');
    return;
  }
  if (!reportId) {
    returnToLiveWeeklyReport();
    return;
  }
  const match = (S.weeklyReportHistory || []).find(r => r && r.id === reportId);
  if (!match) return;
  if (match.periodType) {
    S.weeklyReportPeriodType = match.periodType;
  }
  S.weeklyReportOffset = Number(match.weekOffset ?? match.offset) || 0;
  S.weeklyReportMode = 'snapshot';
  S.weeklyReportData = match;
  S.weeklyReportError = null;
  R();
}

export async function copyWeeklyReportSummary() {
  if (!hasPermission('reports.export')) {
    showToast(t('⚠️ لا تملك صلاحية تصدير أو نسخ التقارير.'), 'error');
    return;
  }
  const report = getActiveReport();
  const md = formatWeeklyReportMarkdown(report, S.lang || 'ar');
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(md);
    }
    showToast(t('تم نسخ ملخص التقرير الأسبوعي'));
  } catch (e) {
    console.warn('[WeeklyReport] Clipboard write failed:', e);
    showToast(t('تعذر نسخ الملخص تلقائياً، يمكنك تصديره كملف'), 'warning');
  }
}

export function exportWeeklyReportMarkdown() {
  if (!hasPermission('reports.export')) {
    showToast(t('⚠️ لا تملك صلاحية تصدير التقارير.'), 'error');
    return;
  }
  const report = getActiveReport();
  const md = formatWeeklyReportMarkdown(report, S.lang || 'ar');
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `progilic-weekly-report-${report.weekStart}-to-${report.weekEnd}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(t('تم تصدير التقرير الأسبوعي بصيغة Markdown'));
}

export function exportWeeklyReportCSV() {
  if (!hasPermission('reports.export')) {
    showToast(t('⚠️ لا تملك صلاحية تصدير التقارير.'), 'error');
    return;
  }
  const report = getActiveReport();
  const csv = formatWeeklyReportCSV(report);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `progilic-weekly-report-${report.weekStart}-to-${report.weekEnd}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(t('تم تصدير التقرير الأسبوعي بصيغة CSV'));
}
