// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildDeptPermissions,
  CREDIT_METHODS
} from '../../src/constants/index.js';
import {
  S,
  setClients,
  setCurrentUser,
  setCurrentStaffUser,
  setStaffUsers,
  hasPermission,
  updateState
} from '../../src/state/store.js';
import {
  normalizeCreditRecord,
  applyCreditPayment,
  computeCreditAnalytics,
  filterCredits,
  getDisplayCreditStatus,
  getClientCreditSummary,
  computeCreditMonthlySeries,
  computeCreditAgingBuckets,
  computeTopDebtorClients,
  filterModalClients
} from '../../src/business/creditService.js';
import { sanitizeCreditForFirestore } from '../../src/firebase/service.js';
import { filterRecentDashboardActivities } from '../../src/business/programMetrics.js';
import { getFilteredTimelineList } from '../../src/business/actions/timelineActions.js';
import { getTimeline, ActivityType } from '../../src/business/timelineService.js';
import { setView, setTab, openModal } from '../../src/business/actions/uiActions.js';
import { renderCreditsView, renderCreditFormModal } from '../../src/presentation/render-credits.js';
import { renderDetail, renderDashboard } from '../../src/presentation/render-views.js';

describe('Client Credits & Receivables Domain, Sanitization, and Zero-Trust RBAC', () => {
  beforeEach(() => {
    localStorage.clear();
    setCurrentUser({ uid: 'tenant-crd-1', email: 'boss@progilic.dz', role: 'gerant', isEmployee: false });
    setCurrentStaffUser(null);
    setStaffUsers([], 'tenant-crd-1');
    setClients([
      {
        id: 501,
        fullName: 'شركة النور للتجارة',
        company: 'EURL ENNOUR',
        phone: '0550112233',
        wilaya: 'الجزائر',
        status: 'مؤكد',
        programs: [],
        issues: [],
        requirements: [],
        contactHistory: []
      }
    ]);
    updateState({
      credits: [],
      globalActivities: [],
      creditFilter: 'all',
      creditMethodFilter: 'all',
      creditClientFilter: 'all',
      creditSearch: '',
      creditSortBy: 'dueDate',
      view: 'list',
      selId: 501,
      tab: 'overview',
      modal: null
    });
  });

  it('tracks partial and full installment payments accurately and blocks overpayment', () => {
    const initial = normalizeCreditRecord({
      id: 'crd_test_1',
      uid: 'tenant-crd-1',
      clientId: 501,
      clientName: 'شركة النور للتجارة',
      serviceType: 'اشتراك برنامج / رخصة',
      serviceDescription: 'رخصة تجارية مع إرسال CCP',
      serviceDate: '2026-11-20',
      totalAmount: 20000,
      paymentMethod: CREDIT_METHODS[0],
      paymentAccountRef: 'CCP 007999990001234',
      dueDate: '2026-11-25',
      createdBy: 'موظف المكلف'
    });

    expect(initial.paidAmount).toBe(0);
    expect(initial.remainingAmount).toBe(20000);
    expect(initial.status).toBe('غير مدفوع');
    expect(getDisplayCreditStatus(initial, '2026-11-30').key).toBe('overdue');
    expect(getDisplayCreditStatus(initial, '2026-11-25').key).toBe('due_today');

    // First partial installment via Bank Transfer
    const step1 = applyCreditPayment(initial, {
      amount: 8000,
      date: '2026-11-24',
      method: 'حساب بنكي',
      reference: 'VIR-9910',
      note: 'دفعة أولى'
    }, 'أمين');

    expect(step1.credit.paidAmount).toBe(8000);
    expect(step1.credit.remainingAmount).toBe(12000);
    expect(step1.credit.status).toBe('مدفوع جزئياً');
    expect(step1.credit.payments.length).toBe(1);

    // Overpayment attempt should throw
    expect(() => applyCreditPayment(step1.credit, { amount: 15000, date: '2026-11-26' }, 'أمين')).toThrow(/يتجاوز/);

    // Final settlement in cash (Espèces)
    const step2 = applyCreditPayment(step1.credit, {
      amount: 12000,
      date: '2026-11-26',
      method: 'نقداً (Espèces)',
      note: 'تسديد نهائي'
    }, 'أمين');

    expect(step2.credit.paidAmount).toBe(20000);
    expect(step2.credit.remainingAmount).toBe(0);
    expect(step2.credit.status).toBe('مسدد');
    expect(step2.credit.payments.length).toBe(2);
    expect(getDisplayCreditStatus(step2.credit, '2026-11-30').key).toBe('paid');
  });

  it('computes analytics, client credit summaries, and filters accurately', () => {
    const today = '2026-12-01';
    const list = [
      normalizeCreditRecord({
        id: 'c1', clientId: 501, clientName: 'شركة النور للتجارة',
        serviceDate: '2026-11-10', dueDate: '2026-11-20',
        totalAmount: 15000, paidAmount: 5000, paymentMethod: 'CCP / بريدي موب'
      }),
      normalizeCreditRecord({
        id: 'c2', clientId: 501, clientName: 'شركة النور للتجارة',
        serviceDate: '2026-11-28', dueDate: '2026-12-01',
        totalAmount: 10000, paidAmount: 0, paymentMethod: 'حساب بنكي'
      }),
      normalizeCreditRecord({
        id: 'c3', clientId: 502, clientName: 'زبون آخر',
        serviceDate: '2026-11-15', dueDate: '2026-11-18',
        totalAmount: 5000, paidAmount: 5000, paymentMethod: 'نقداً (Espèces)'
      })
    ];

    const analytics = computeCreditAnalytics(list, today);
    expect(analytics.totalBilled).toBe(30000);
    expect(analytics.totalCollected).toBe(10000);
    expect(analytics.totalRemaining).toBe(20000);
    expect(analytics.overdueCount).toBe(1);
    expect(analytics.overdueAmount).toBe(10000);
    expect(analytics.dueTodayCount).toBe(1);
    expect(analytics.dueTodayAmount).toBe(10000);
    expect(analytics.paidCount).toBe(1);

    const clientSummary = getClientCreditSummary(list, 501, today);
    expect(clientSummary.list.length).toBe(2);
    expect(clientSummary.totalRemaining).toBe(20000);

    expect(filterCredits(list, { statusFilter: 'overdue' }, today).map(x => x.id)).toEqual(['c1']);
    expect(filterCredits(list, { methodFilter: 'حساب بنكي' }, today).map(x => x.id)).toEqual(['c2']);
  });

  it('sanitizes Firestore credit payloads to conform strictly to security rules', () => {
    const sanitized = sanitizeCreditForFirestore({
      id: 'crd invalid/id!',
      clientId: 501,
      clientName: 'زبون تجريبي',
      totalAmount: 10000,
      paymentMethod: 'UNKNOWN_METHOD',
      payments: [{ amount: 3000, method: 'نقداً (Espèces)', date: '2026-12-01' }]
    }, 'tenant-crd-1');

    expect(sanitized.uid).toBe('tenant-crd-1');
    expect(sanitized.id).toBe('crd_invalid_id_');
    expect(sanitized.paymentMethod).toBe('CCP / بريدي موب');
    expect(sanitized.paidAmount).toBe(3000);
    expect(sanitized.remainingAmount).toBe(7000);
    expect(sanitized.status).toBe('مدفوع جزئياً');
    expect(sanitized.currency).toBe('DZD');
  });

  it('defaults all credits.* permissions to false for all non-gerant departments and hides UI/activities until granted', async () => {
    const creditPerms = ['credits.view', 'credits.create', 'credits.collect', 'credits.edit', 'credits.delete', 'credits.export'];

    ['pre_vente', 'commercial', 'suivi', 'technique'].forEach(dept => {
      const defaults = buildDeptPermissions(dept);
      creditPerms.forEach(p => {
        expect(defaults[p]).toBe(false);
      });
    });

    const gerantDefaults = buildDeptPermissions('gerant');
    creditPerms.forEach(p => {
      expect(gerantDefaults[p]).toBe(true);
    });

    const restrictedEmp = {
      id: 'emp-no-credit',
      name: 'موظف بدون كريدي',
      role: 'employee',
      status: 'نشط',
      permissions: {
        ...buildDeptPermissions('commercial'),
        'clients.view': true,
        'dashboard.view': true,
        'timeline.view': true
      }
    };

    const creditActivity = {
      id: 'act_crd_1',
      type: ActivityType.CREDIT_ADDED,
      category: 'credits',
      clientId: 501,
      clientName: 'شركة النور للتجارة',
      title: 'تسجيل كريدي سري: 45000 دج',
      description: 'CCP 00799999000',
      timestamp: new Date().toISOString()
    };

    updateState({
      credits: [
        normalizeCreditRecord({
          id: 'crd_secret_1',
          clientId: 501,
          clientName: 'شركة النور للتجارة',
          totalAmount: 45000,
          paidAmount: 0,
          paymentMethod: 'CCP / بريدي موب'
        })
      ],
      globalActivities: [creditActivity]
    });

    setCurrentStaffUser(restrictedEmp);
    setStaffUsers([restrictedEmp], 'tenant-crd-1');

    // Without credits.view: views, tabs, modals, UI, and timeline leaks are completely blocked
    expect(hasPermission('credits.view')).toBe(false);
    await setView('credits');
    expect(S.view).toBe('list');
    setTab('credits');
    expect(S.tab).toBe('overview');
    openModal('addCredit');
    expect(S.modal).toBeNull();
    openModal('recordCreditPayment', { creditId: 'crd_secret_1' });
    expect(S.modal).toBeNull();
    openModal('viewCreditPayments', { creditId: 'crd_secret_1' });
    expect(S.modal).toBeNull();

    expect(renderCreditsView()).toContain('صلاحية مقيدة');
    expect(renderDetail()).not.toContain("setTab('credits')");
    expect(renderDashboard()).not.toContain('credit-db-card');
    expect(filterRecentDashboardActivities([creditActivity], S.clients, null, { includeCredits: hasPermission('credits.view') })).toHaveLength(0);
    expect(getFilteredTimelineList()).toHaveLength(0);
    const hiddenClientTl = await getTimeline(501);
    expect(hiddenClientTl.some(a => a.category === 'credits')).toBe(false);

    // Gérant grants credits.view + credits.collect live -> employee sees everything immediately
    setStaffUsers([{
      ...restrictedEmp,
      permissions: { ...restrictedEmp.permissions, 'credits.view': true, 'credits.collect': true }
    }], 'tenant-crd-1');

    expect(hasPermission('credits.view')).toBe(true);
    expect(hasPermission('credits.collect')).toBe(true);
    expect(hasPermission('credits.delete')).toBe(false);

    await setView('credits');
    expect(S.view).toBe('credits');
    S.selId = 501;
    setTab('credits');
    expect(S.tab).toBe('credits');
    openModal('recordCreditPayment', { creditId: 'crd_secret_1' });
    expect(S.modal).toBe('recordCreditPayment');

    expect(renderCreditsView()).toContain('شركة النور للتجارة');
    expect(renderDetail()).toContain("setTab('credits')");
    expect(renderDashboard()).toContain('credit-db-card');
    expect(filterRecentDashboardActivities([creditActivity], S.clients, null, { includeCredits: hasPermission('credits.view') })).toHaveLength(1);
    expect(getFilteredTimelineList()).toHaveLength(1);

    // Gérant revokes credits.view live -> everything vanishes again immediately
    setStaffUsers([{
      ...restrictedEmp,
      permissions: { ...restrictedEmp.permissions, 'credits.view': false, 'credits.collect': false }
    }], 'tenant-crd-1');

    expect(hasPermission('credits.view')).toBe(false);
    expect(renderDashboard()).not.toContain('credit-db-card');
    expect(getFilteredTimelineList()).toHaveLength(0);
  });

  it('computes monthly cashflow series, aging buckets, top debtors, and searchable wilaya client picker', () => {
    const today = '2026-12-04';
    const richClients = [
      { id: 501, fullName: 'شركة النور للتجارة', company: 'EURL ENNOUR', phone: '0550112233', wilaya: 'الجزائر' },
      { id: 502, fullName: 'مؤسسة الأمل', company: 'SARL EL AMEL', phone: '0661445566', wilaya: 'وهران' },
      { id: 503, fullName: 'سوبرماركت البدر', company: 'BADR SHOP', phone: '0770889900', wilaya: 'سطيف' }
    ];
    setClients(richClients);

    const list = [
      normalizeCreditRecord({
        id: 'm1', clientId: 501, clientName: 'شركة النور للتجارة', clientWilaya: 'الجزائر',
        serviceDate: '2026-11-01', dueDate: '2026-11-10',
        totalAmount: 30000, paymentMethod: 'CCP / بريدي موب',
        payments: [{ amount: 10000, date: '2026-11-15', method: 'CCP / بريدي موب' }]
      }),
      normalizeCreditRecord({
        id: 'm2', clientId: 502, clientName: 'مؤسسة الأمل', clientWilaya: 'وهران',
        serviceDate: '2026-11-28', dueDate: '2026-12-01',
        totalAmount: 25000, paidAmount: 0, paymentMethod: 'حساب بنكي'
      }),
      normalizeCreditRecord({
        id: 'm3', clientId: 503, clientName: 'سوبرماركت البدر', clientWilaya: 'سطيف',
        serviceDate: '2026-12-02', dueDate: '',
        totalAmount: 12000, paidAmount: 0, paymentMethod: 'نقداً (Espèces)',
        paymentAccountRef: '', serviceDescription: '', notes: ''
      })
    ];

    // Optional fields sanitize cleanly when omitted
    const sanitizedOptional = sanitizeCreditForFirestore(list[2], 'tenant-crd-1');
    expect(sanitizedOptional.dueDate).toBe('');
    expect(sanitizedOptional.paymentAccountRef).toBe('');
    expect(sanitizedOptional.serviceDescription).toBe('');
    expect(sanitizedOptional.notes).toBe('');

    const monthly = computeCreditMonthlySeries(list, 6, today);
    expect(monthly.series).toHaveLength(6);
    expect(monthly.totalPeriodBilled).toBe(67000);
    expect(monthly.totalPeriodCollected).toBe(10000);

    const aging = computeCreditAgingBuckets(list, today);
    expect(aging.find(b => b.key === 'overdue_15')?.amount).toBe(20000);
    expect(aging.find(b => b.key === 'overdue_1_14')?.amount).toBe(25000);
    expect(aging.find(b => b.key === 'current')?.amount).toBe(12000);

    const debtors = computeTopDebtorClients(list, 5, today);
    expect(debtors[0].clientId).toBe(502);
    expect(debtors[0].remaining).toBe(25000);
    expect(debtors[1].clientId).toBe(501);
    expect(debtors[1].remaining).toBe(20000);

    // Searchable & Wilaya-filterable modal client picker filtering
    expect(filterModalClients(richClients, 'وهران', 'all').map(c => c.id)).toEqual([502]);
    expect(filterModalClients(richClients, 'البدر', 'سطيف').map(c => c.id)).toEqual([503]);
    expect(filterModalClients(richClients, '', 'الجزائر').map(c => c.id)).toEqual([501]);

    updateState({ credits: list, view: 'credits', modal: 'addCredit', form: { clientId: '' } });
    const creditsHtml = renderCreditsView();
    expect(creditsHtml).toContain('credit-analytics-section');
    expect(creditsHtml).toContain('credit-svg-chart');
    expect(creditsHtml).toContain('credit-donut-svg');
    expect(creditsHtml).toContain('مؤسسة الأمل');

    const modalHtml = renderCreditFormModal();
    expect(modalHtml).toContain('id="crd_clientSearch"');
    expect(modalHtml).toContain('id="crd_clientWilaya"');
    expect(modalHtml).toContain('تاريخ الوعد بالسداد أو الاستحقاق (اختياري)');
    expect(modalHtml).toContain('رقم الريب CCP / الحساب البنكي / المرجع المُرسل للزبون (اختياري)');
    expect(modalHtml).toContain('تفاصيل الخدمة، البرنامج، أو العمل المنجز (اختياري)');
    expect(modalHtml).toContain('ملاحظات إضافية أو شروط السداد (اختياري)');
  });
});

