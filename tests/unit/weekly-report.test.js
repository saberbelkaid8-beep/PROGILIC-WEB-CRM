import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../src/firebase/service.js', () => ({
  getTenantActivitiesInRange: vi.fn(),
  getTenantWeeklyReports: vi.fn(),
  saveTenantWeeklyReport: vi.fn(),
  getGlobalActivities: vi.fn(() => Promise.resolve([]))
}));

vi.mock('../../src/business/storage.js', () => ({
  hydrateAllClientSubcollections: vi.fn(() => Promise.resolve()),
  loadDataFromFirestore: vi.fn(() => Promise.resolve())
}));

vi.mock('../../src/presentation/render-core.js', () => ({
  R: vi.fn()
}));

vi.mock('../../src/utils/toast.js', () => ({
  showToast: vi.fn()
}));

import {
  buildWeeklyClientReport,
  formatWeeklyReportCSV,
  formatWeeklyReportMarkdown,
  getMonthBounds,
  getPeriodBounds,
  getWeekBounds,
  getWeeklyReportFingerprint,
  getYearBounds
} from '../../src/business/weeklyReportService.js';
import {
  flushWeeklyReportAutoSync,
  generateWeeklyReport,
  loadSavedWeeklyReports,
  resetWeeklyReportAutoSyncState,
  returnToLiveWeeklyReport,
  scheduleWeeklyReportAutoSync,
  selectSavedWeeklyReport,
  setWeeklyReportPeriodType,
  setWeeklyReportRange
} from '../../src/business/actions/weeklyReportActions.js';
import {
  getTenantActivitiesInRange,
  getTenantWeeklyReports,
  saveTenantWeeklyReport
} from '../../src/firebase/service.js';
import { renderDashboard } from '../../src/presentation/render-views.js';
import { S, setClients, setCurrentStaffUser, setCurrentUser, updateState } from '../../src/state/store.js';
import { setLanguage } from '../../src/utils/i18n.js';

describe('Weekly Client Activity Summary Report', () => {
  const refDate = new Date(2026, 10, 26, 14, 0, 0); // Thursday, 2026-11-26 (Week: Sun 2026-11-22 -> Sat 2026-11-28)

  beforeEach(() => {
    vi.clearAllMocks();
    resetWeeklyReportAutoSyncState();
    setCurrentUser({ uid: 'owner-weekly-1', role: 'gerant', displayName: ' المدير' });
    setCurrentStaffUser(null);
    setClients([]);
    updateState({
      isLoading: false,
      isOnline: true,
      quotaExceeded: false,
      hasConfirmedServerSync: true,
      dbWilaya: 'all',
      dbPeriod: 30,
      globalActivities: [],
      tasks: [],
      weeklyReportOffset: 0,
      weeklyReportData: null,
      weeklyReportHistory: [],
      weeklyReportLoading: false,
      weeklyReportError: null,
      weeklyReportMode: 'live',
      weeklyReportAutoSyncing: false,
      weeklyReportLastAutoSyncAt: null
    });
    setLanguage('ar');
  });

  afterEach(() => {
    resetWeeklyReportAutoSyncState();
    setClients([]);
    setCurrentStaffUser(null);
    setCurrentUser(null);
    updateState({
      globalActivities: [],
      tasks: [],
      weeklyReportData: null,
      weeklyReportHistory: [],
      weeklyReportLoading: false,
      weeklyReportError: null,
      weeklyReportMode: 'live',
      weeklyReportAutoSyncing: false,
      weeklyReportLastAutoSyncAt: null
    });
    setLanguage('ar');
  });

  it('computes Sunday–Saturday bounds and previous week bounds for offsets', () => {
    const curr = getWeekBounds(0, refDate);
    expect(curr.weekStartYmd).toBe('2026-11-22');
    expect(curr.weekEndYmd).toBe('2026-11-28');
    expect(curr.prevWeekStartYmd).toBe('2026-11-15');
    expect(curr.weekStart.getDay()).toBe(0); // Sunday
    expect(curr.weekEnd.getDay()).toBe(6); // Saturday

    const prev = getWeekBounds(-1, refDate);
    expect(prev.weekStartYmd).toBe('2026-11-15');
    expect(prev.weekEndYmd).toBe('2026-11-21');
    expect(prev.prevWeekStartYmd).toBe('2026-11-08');
  });

  it('aggregates Firestore data, deduplicates timeline vs subcollections, computes WoW deltas, and filters by wilaya', () => {
    const sampleClients = [
      {
        id: 101,
        fullName: 'شركة النور',
        company: 'Nour SARL',
        wilaya: 'الجزائر',
        status: 'مؤكد',
        startDate: '2026-11-23',
        programs: [
          { id: 501, programName: 'Commercial V27', startDate: '2026-11-24', installationsCount: 3 },
          { id: 502, programName: 'Old App', startDate: '2026-10-01', installationsCount: 1 } // Out of week
        ],
        contactHistory: [
          { id: 601, date: '2026-11-25', note: 'مكالمة متابعة' },
          { id: 602, date: '2026-11-17', note: 'مكالمة الأسبوع السابق' } // Prev week
        ],
        issues: [
          { id: 701, title: 'مشكلة طابعة', status: 'محلول', date: '2026-11-23', resolvedDate: '2026-11-24' }
        ],
        requirements: [
          { id: 801, title: 'تصدير Excel', date: '2026-11-25' }
        ]
      },
      {
        id: 102,
        fullName: 'متجر الأمل',
        company: 'Amal Shop',
        wilaya: 'وهران',
        status: 'غير مؤكد',
        startDate: '2026-11-10', // Older than curr/prev weeks
        programs: [],
        contactHistory: [
          { id: 603, date: '2026-11-26', note: 'اتصال تعريفي' }
        ],
        issues: [],
        requirements: []
      }
    ];

    const sampleActivities = [
      // Duplicates matching subcollections for client 101 -> MUST NOT double count
      {
        id: 'act_client_101',
        type: 'CLIENT_CREATED',
        clientId: 101,
        clientName: 'شركة النور',
        timestamp: '2026-11-23T09:00:00',
        userName: 'أمين'
      },
      {
        id: 'act_prog_101_501',
        type: 'PROGRAM_ADDED',
        clientId: 101,
        clientName: 'شركة النور',
        timestamp: '2026-11-24T10:30:00',
        userName: 'سارة',
        meta: { programId: 501, installationsCount: 3 }
      },
      {
        id: 'act_contact_101_601',
        type: 'CONTACT_ADDED',
        clientId: 101,
        clientName: 'شركة النور',
        timestamp: '2026-11-25T11:00:00',
        userName: 'أمين'
      },
      {
        id: 'act_issue_101_701',
        type: 'ISSUE_ADDED',
        clientId: 101,
        clientName: 'شركة النور',
        timestamp: '2026-11-23T12:00:00',
        userName: 'كريم'
      },
      {
        id: 'act_issue_resolved_101_701',
        type: 'ISSUE_RESOLVED',
        clientId: 101,
        clientName: 'شركة النور',
        timestamp: '2026-11-24T15:00:00',
        userName: 'كريم',
        meta: { issueId: 701 }
      },
      // Ignored system noise
      {
        id: 'act_backup_1',
        type: 'BACKUP_CREATED',
        timestamp: '2026-11-25T16:00:00',
        userName: 'النظام'
      },
      // Previous week activity
      {
        id: 'act_prev_edit_101',
        type: 'CLIENT_EDITED',
        clientId: 101,
        clientName: 'شركة النور',
        timestamp: '2026-11-18T10:00:00',
        userName: 'أمين'
      }
    ];

    const sampleTasks = [
      {
        id: 'task_1',
        clientId: 102,
        clientName: 'متجر الأمل',
        status: 'مكتملة',
        completedAt: '2026-11-26T13:00:00',
        assignedStaffName: 'سارة'
      }
    ];

    const allWilayasReport = buildWeeklyClientReport({
      clients: sampleClients,
      activities: sampleActivities,
      tasks: sampleTasks,
      weekOffset: 0,
      referenceDate: refDate,
      wilaya: 'all'
    });

    expect(allWilayasReport.weekStart).toBe('2026-11-22');
    expect(allWilayasReport.weekEnd).toBe('2026-11-28');
    // Events in current week:
    // client 101: newClient(1), prog 501(1), contact 601(1), issueOpen 701(1), issueResolved 701(1), req 801(1) = 6
    // client 102: contact 603(1), task_1(1) = 2
    // Total = 8 (no double counting from act_*!)
    expect(allWilayasReport.summary.totalEvents).toBe(8);
    expect(allWilayasReport.summary.activeClientsCount).toBe(2);
    expect(allWilayasReport.summary.newClientsCount).toBe(1);
    expect(allWilayasReport.summary.confirmedClientsCount).toBe(1);
    expect(allWilayasReport.summary.programsAddedCount).toBe(1);
    expect(allWilayasReport.summary.devicesAddedCount).toBe(3);
    expect(allWilayasReport.summary.contactsCount).toBe(3); // 601 + 603 + completed task_1
    expect(allWilayasReport.summary.issuesOpenedCount).toBe(1);
    expect(allWilayasReport.summary.issuesResolvedCount).toBe(1);
    expect(allWilayasReport.summary.requirementsCount).toBe(1);

    // Previous week comparison: contact 602 + act_prev_edit_101 = 2 events, 1 active client, 1 contact
    expect(allWilayasReport.summary.previousTotalEvents).toBe(2);
    expect(allWilayasReport.summary.previousActiveClientsCount).toBe(1);
    expect(allWilayasReport.summary.previousContactsCount).toBe(1);

    expect(allWilayasReport.dailyBreakdown).toHaveLength(7);
    expect(allWilayasReport.topClients[0].clientId).toBe(101);
    expect(allWilayasReport.topClients[0].totalEvents).toBe(6);

    // Wilaya filter = الجزائر -> excludes client 102 and task_1
    const algiersReport = buildWeeklyClientReport({
      clients: sampleClients,
      activities: sampleActivities,
      tasks: sampleTasks,
      weekOffset: 0,
      referenceDate: refDate,
      wilaya: 'الجزائر'
    });
    expect(algiersReport.wilayaScope).toBe('الجزائر');
    expect(algiersReport.summary.totalEvents).toBe(6);
    expect(algiersReport.summary.activeClientsCount).toBe(1);
    expect(algiersReport.topClients).toHaveLength(1);
    expect(algiersReport.topClients[0].clientId).toBe(101);
  });

  it('formats weekly report in Markdown (AR/FR/EN) and CSV with UTF-8 BOM', () => {
    const report = buildWeeklyClientReport({
      clients: [
        {
          id: 1,
          fullName: 'عميل التجربة',
          company: 'Test Co',
          wilaya: 'سطيف',
          status: 'مؤكد',
          programs: [{ id: 10, programName: 'ERP', startDate: '2026-11-24', installationsCount: 2 }],
          contactHistory: [{ id: 20, date: '2026-11-25' }],
          issues: [],
          requirements: []
        }
      ],
      activities: [],
      tasks: [],
      weekOffset: 0,
      referenceDate: refDate
    });

    const mdAr = formatWeeklyReportMarkdown(report, 'ar');
    expect(mdAr).toContain('التقرير الأسبوعي الملخص لنشاط العملاء');
    expect(mdAr).toContain('عميل التجربة');

    const mdFr = formatWeeklyReportMarkdown(report, 'fr');
    expect(mdFr).toContain("Rapport hebdomadaire d'activité clients");
    expect(mdFr).toContain('عميل التجربة');

    const mdEn = formatWeeklyReportMarkdown(report, 'en');
    expect(mdEn).toContain('Weekly Client Activity Summary Report');
    expect(mdEn).toContain('عميل التجربة');

    const csv = formatWeeklyReportCSV(report);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('عميل التجربة');
    expect(csv).toContain('سطيف');
  });

  it('renders #weekly-client-report in dashboard across empty, populated, loading, and error states without removed sections', () => {
    // 1. Empty state
    setClients([]);
    const emptyHtml = renderDashboard();
    expect(emptyHtml).toContain('id="weekly-client-report"');
    expect(emptyHtml).toContain('تقرير النشاط الأسبوعي للعملاء');
    expect(emptyHtml).toContain('لا توجد أنشطة مسجلة للعملاء خلال هذا الأسبوع');
    expect(emptyHtml).not.toContain('عملاء في وضع خطر');
    expect(emptyHtml).not.toContain('عملاء في وضع الخطر');
    expect(emptyHtml).not.toContain('تصفية وتصنيف الزبائن');

    // 2. Populated state
    const todayYmd = new Date().toISOString().slice(0, 10);
    setClients([
      {
        id: 55,
        fullName: 'مؤسسة الفجر',
        company: 'Fajr Tech',
        wilaya: 'بجاية',
        status: 'مؤكد',
        programs: [{ id: 501, programName: 'Commercial', startDate: todayYmd, installationsCount: 4 }],
        contactHistory: [{ id: 601, date: todayYmd }],
        issues: [],
        requirements: []
      }
    ]);
    const populatedHtml = renderDashboard();
    expect(populatedHtml).toContain('مؤسسة الفجر');
    expect(populatedHtml).toContain('أكثر العملاء نشاطاً خلال الأسبوع');

    // 3. Loading state
    updateState({ weeklyReportLoading: true });
    const loadingHtml = renderDashboard();
    expect(loadingHtml).toContain('wr-skeleton-grid');
    expect(loadingHtml).toContain('جاري التوليد من Firestore...');

    // 4. Error state
    updateState({ weeklyReportLoading: false, weeklyReportError: 'تعذر الاتصال بـ Firestore' });
    const errorHtml = renderDashboard();
    expect(errorHtml).toContain('wr-error');
    expect(errorHtml).toContain('تعذر الاتصال بـ Firestore');
    expect(errorHtml).toContain('إعادة المحاولة');
  });

  it('generates weekly report from Firestore, saves snapshot, updates history, and handles Firestore failures gracefully', async () => {
    const todayYmd = new Date().toISOString().slice(0, 10);
    setClients([
      {
        id: 88,
        fullName: 'عيادة الشفاء',
        company: 'Shifa Clinic',
        wilaya: 'تلمسان',
        status: 'مؤكد',
        _subcollectionsLoaded: true,
        programs: [{ id: 901, programName: 'Cabinet', startDate: todayYmd, installationsCount: 2 }],
        contactHistory: [],
        issues: [],
        requirements: []
      }
    ]);

    getTenantActivitiesInRange.mockResolvedValue([
      {
        id: 'act_custom_88',
        type: 'CLIENT_EDITED',
        clientId: 88,
        clientName: 'عيادة الشفاء',
        timestamp: new Date().toISOString(),
        userName: 'طارق'
      }
    ]);
    saveTenantWeeklyReport.mockImplementation(async (_uid, report) => report);

    const report = await generateWeeklyReport({ weekOffset: 0, silent: true });

    expect(getTenantActivitiesInRange).toHaveBeenCalledTimes(1);
    expect(saveTenantWeeklyReport).toHaveBeenCalledTimes(1);
    expect(report).not.toBeNull();
    expect(report.source).toBe('firestore');
    expect(S.weeklyReportData.id).toBe(report.id);
    expect(S.weeklyReportHistory).toHaveLength(1);
    expect(S.weeklyReportLoading).toBe(false);
    expect(S.weeklyReportError).toBeNull();

    // Test saved snapshot selection and return to live sync
    getTenantWeeklyReports.mockResolvedValue([
      {
        ...report,
        id: 'week_2026-11-15_all',
        weekOffset: -1,
        weekStart: '2026-11-15',
        weekEnd: '2026-11-21'
      }
    ]);
    const hist = await loadSavedWeeklyReports();
    expect(hist).toHaveLength(1);
    selectSavedWeeklyReport('week_2026-11-15_all');
    expect(S.weeklyReportOffset).toBe(-1);
    expect(S.weeklyReportMode).toBe('snapshot');
    expect(S.weeklyReportData.id).toBe('week_2026-11-15_all');

    returnToLiveWeeklyReport();
    expect(S.weeklyReportMode).toBe('live');

    setWeeklyReportRange(0);
    expect(S.weeklyReportOffset).toBe(0);
    expect(S.weeklyReportMode).toBe('live');

    // Graceful fallback when Firestore throws
    getTenantActivitiesInRange.mockRejectedValueOnce(new Error('Network unavailable'));
    const fallback = await generateWeeklyReport({ weekOffset: 0, silent: true });
    expect(fallback).not.toBeNull();
    expect(fallback.source).toBe('fallback-cache');
    expect(S.weeklyReportError).toBe('Network unavailable');
    expect(S.weeklyReportLoading).toBe(false);
  });

  it('updates #weekly-client-report in real time on live CRM mutations and avoids double counting live activities', async () => {
    const todayYmd = new Date().toISOString().slice(0, 10);
    setClients([
      {
        id: 201,
        fullName: 'شركة التقدم',
        wilaya: 'وهران',
        status: 'مؤكد',
        _subcollectionsLoaded: true,
        programs: [{ id: 11, programName: 'ProERP', startDate: todayYmd, installationsCount: 2 }],
        contactHistory: [{ id: 21, date: todayYmd, note: 'متابعة تركيب' }],
        issues: [],
        requirements: []
      }
    ]);
    getTenantActivitiesInRange.mockResolvedValue([]);
    saveTenantWeeklyReport.mockImplementation(async (_uid, r) => r);

    await generateWeeklyReport({ weekOffset: 0, silent: true });
    expect(S.weeklyReportMode).toBe('live');

    // Simulate a live CRM mutation (new client + contact + live logActivity + completed task) AFTER generateWeeklyReport ran
    setClients([
      ...S.clients,
      {
        id: 202,
        fullName: 'مؤسسة الياسمين',
        wilaya: 'قسنطينة',
        status: 'مؤكد',
        startDate: todayYmd,
        _subcollectionsLoaded: true,
        programs: [],
        contactHistory: [{ id: 22, date: todayYmd, note: 'مكالمة ترحيبية' }],
        issues: [],
        requirements: []
      }
    ]);
    updateState({
      globalActivities: [
        {
          id: 'live-rand-contact-202',
          type: 'CONTACT_ADDED',
          clientId: 202,
          clientName: 'مؤسسة الياسمين',
          timestamp: new Date().toISOString(),
          description: 'تم تسجيل تواصل جديد بتاريخ ' + todayYmd + '. الملاحظة: "مكالمة ترحيبية".',
          userName: 'نادية'
        },
        {
          id: 'live-rand-task-done-202',
          type: 'TASK_COMPLETED',
          clientId: 202,
          clientName: 'مؤسسة الياسمين',
          timestamp: new Date().toISOString(),
          userName: 'نادية',
          meta: { taskId: 'task_live_202' }
        }
      ],
      tasks: [
        {
          id: 'task_live_202',
          clientId: 202,
          clientName: 'مؤسسة الياسمين',
          status: 'مكتملة',
          completedAt: todayYmd,
          assignedStaffName: 'نادية'
        }
      ]
    });

    const liveHtml = renderDashboard();
    expect(liveHtml).toContain('data-sync-mode="live"');
    expect(liveHtml).toContain('مؤسسة الياسمين');
    expect(liveHtml).toContain('تزامن تلقائي مباشر مع CRM و Firestore');

    // Verify deduplication: client 201 (prog 11, contact 21 = 2) + client 202 (newClient, contact 22 deduplicated with live-rand-contact-202, task_live_202 deduplicated = 3) -> total = 5
    const liveReport = buildWeeklyClientReport({
      clients: S.clients,
      activities: S.globalActivities,
      tasks: S.tasks,
      weekOffset: 0
    });
    expect(liveReport.summary.totalEvents).toBe(5);
    expect(liveReport.summary.contactsCount).toBe(3);

    // Debounced auto-sync writes once on change and skips identical fingerprints
    saveTenantWeeklyReport.mockClear();
    const firstSync = await flushWeeklyReportAutoSync();
    expect(saveTenantWeeklyReport).toHaveBeenCalledTimes(1);
    expect(firstSync.source).toBe('auto-sync');
    expect(getWeeklyReportFingerprint(firstSync)).toBe(getWeeklyReportFingerprint(liveReport));

    const secondSync = await flushWeeklyReportAutoSync();
    expect(secondSync).toBeNull();
    expect(saveTenantWeeklyReport).toHaveBeenCalledTimes(1);

    // Debounce scheduler triggers when CRM state changes
    vi.useFakeTimers();
    updateState({
      tasks: [
        ...S.tasks,
        {
          id: 'task_live_203',
          clientId: 201,
          clientName: 'شركة التقدم',
          status: 'مكتملة',
          completedAt: todayYmd,
          assignedStaffName: 'كريم'
        }
      ]
    });
    const scheduled = scheduleWeeklyReportAutoSync(500);
    expect(scheduled).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(saveTenantWeeklyReport).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('computes monthly and yearly bounds and previous period comparisons accurately', () => {
    // refDate = 2026-11-26 (November 2026)
    const monthCurr = getMonthBounds(0, refDate);
    expect(monthCurr.periodStartYmd).toBe('2026-11-01');
    expect(monthCurr.periodEndYmd).toBe('2026-11-30');
    expect(monthCurr.prevPeriodStartYmd).toBe('2026-10-01');
    expect(monthCurr.prevPeriodEndYmd).toBe('2026-10-31');
    expect(monthCurr.weekStartYmd).toBe('2026-11-01');

    const monthPrev = getMonthBounds(-1, refDate);
    expect(monthPrev.periodStartYmd).toBe('2026-10-01');
    expect(monthPrev.periodEndYmd).toBe('2026-10-31');

    const yearCurr = getYearBounds(0, refDate);
    expect(yearCurr.periodStartYmd).toBe('2026-01-01');
    expect(yearCurr.periodEndYmd).toBe('2026-12-31');
    expect(yearCurr.prevPeriodStartYmd).toBe('2025-01-01');
    expect(yearCurr.prevPeriodEndYmd).toBe('2025-12-31');

    const yearPrev = getYearBounds(-1, refDate);
    expect(yearPrev.periodStartYmd).toBe('2025-01-01');
    expect(yearPrev.periodEndYmd).toBe('2025-12-31');

    // Test getPeriodBounds dispatcher
    expect(getPeriodBounds('weekly', 0, refDate).periodStartYmd).toBe('2026-11-22');
    expect(getPeriodBounds('monthly', 0, refDate).periodStartYmd).toBe('2026-11-01');
    expect(getPeriodBounds('yearly', 0, refDate).periodStartYmd).toBe('2026-01-01');
  });

  it('builds a monthly report with 4-5 weekly breakdown slots and real CRM events', () => {
    const clients = [
      {
        id: 301,
        fullName: 'مجمع الأوراس',
        company: 'Aures Group',
        wilaya: 'باتنة',
        status: 'مؤكد',
        startDate: '2026-11-03',
        contacts: [
          { id: 'c1', type: 'مكالمة هاتفية', date: '2026-11-04 10:00', employeeName: 'سارة' },
          { id: 'c2', type: 'زيارة ميدانية', date: '2026-11-18 14:00', employeeName: 'أحمد' }
        ],
        issues: [
          { id: 'i1', title: 'عطل في الشبكة', status: 'مغلقة', createdAt: '2026-11-10', resolvedDate: '2026-11-12' }
        ]
      }
    ];

    const report = buildWeeklyClientReport({
      clients,
      activities: [],
      tasks: [],
      periodType: 'monthly',
      offset: 0,
      referenceDate: refDate
    });

    expect(report.periodType).toBe('monthly');
    expect(report.periodStart).toBe('2026-11-01');
    expect(report.periodEnd).toBe('2026-11-30');
    // November has 30 days -> 5 week intervals
    expect(report.dailyBreakdown.length).toBeGreaterThanOrEqual(4);
    expect(report.summary.totalEvents).toBe(5); // 1 new client + 2 contacts + 1 opened issue + 1 resolved issue
    expect(report.summary.activeClientsCount).toBe(1);
    expect(report.topClients[0].clientName).toBe('مجمع الأوراس');

    // Verify markdown and CSV generation for monthly
    const md = formatWeeklyReportMarkdown(report);
    expect(md).toContain('التقرير الشهري الملخص لنشاط العملاء');
    expect(md).toContain('2026-11-01');

    const csv = formatWeeklyReportCSV(report);
    expect(csv).toContain('التقرير الشهري لنشاط العملاء');
    expect(csv).toContain('مجمع الأوراس');
  });

  it('builds a yearly report with 12 monthly slots and real CRM data aggregation', () => {
    const clients = [
      {
        id: 401,
        fullName: 'سوناطراك للخدمات',
        company: 'Sonatrach Services',
        wilaya: 'حاسي مسعود',
        status: 'مؤكد',
        startDate: '2026-03-15',
        programs: [
          { id: 'p1', name: 'PROGILIC ERP PRO', purchaseDate: '2026-06-20', price: 150000 }
        ],
        contacts: [
          { id: 'c1', type: 'اجتماع عمل', date: '2026-09-10 11:00', employeeName: 'كريم' }
        ]
      }
    ];

    const report = buildWeeklyClientReport({
      clients,
      activities: [],
      tasks: [],
      periodType: 'yearly',
      offset: 0,
      referenceDate: refDate
    });

    expect(report.periodType).toBe('yearly');
    expect(report.periodStart).toBe('2026-01-01');
    expect(report.periodEnd).toBe('2026-12-31');
    expect(report.dailyBreakdown.length).toBe(12);
    expect(report.dailyBreakdown[0].label).toBe('جانفي');
    expect(report.dailyBreakdown[2].clients).toBe(1); // March
    expect(report.dailyBreakdown[5].programs).toBe(1); // June
    expect(report.dailyBreakdown[8].contacts).toBe(1); // September
    expect(report.summary.totalEvents).toBe(3);

    const md = formatWeeklyReportMarkdown(report);
    expect(md).toContain('التقرير السنوي الملخص لنشاط العملاء');
  });

  it('allows switching period types (weekly -> monthly -> yearly) and updates DOM rendering accordingly', () => {
    const clients = [
      {
        id: 501,
        fullName: 'مؤسسة الرمال',
        company: 'Sands Corp',
        wilaya: 'وهران',
        status: 'مؤكد',
        startDate: '2026-11-10'
      }
    ];
    setClients(clients);

    // Initial default is weekly
    expect(S.weeklyReportPeriodType).toBe('weekly');
    let html = renderDashboard();
    expect(html).toContain('تقرير النشاط الأسبوعي للعملاء');
    expect(html).toContain('wr-period-tab active');
    expect(html).toContain('أسبوعي');

    // Switch to monthly
    setWeeklyReportPeriodType('monthly');
    expect(S.weeklyReportPeriodType).toBe('monthly');
    expect(S.weeklyReportOffset).toBe(0);
    html = renderDashboard();
    expect(html).toContain('تقرير النشاط الشهري للعملاء');
    expect(html).toContain('هذا الشهر');

    // Switch to yearly
    setWeeklyReportPeriodType('yearly');
    expect(S.weeklyReportPeriodType).toBe('yearly');
    expect(S.weeklyReportOffset).toBe(0);
    html = renderDashboard();
    expect(html).toContain('تقرير النشاط السنوي للعملاء');
    expect(html).toContain('هذه السنة');
  });
});
