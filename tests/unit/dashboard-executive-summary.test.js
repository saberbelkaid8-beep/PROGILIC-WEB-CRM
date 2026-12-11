import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderDashboard } from '../../src/presentation/render-dashboard.js';
import { renderTicketsAndReqsModal, renderModal } from '../../src/presentation/render-modals.js';
import { renderList } from '../../src/presentation/render-views.js';
import { applyFilters } from '../../src/utils/index.js';
import { validateClient } from '../../src/firebase/validation.js';
import { setLanguage, t } from '../../src/utils/i18n.js';
import { S, clients, setClients, setCurrentUser, setCurrentStaffUser, updateState } from '../../src/state/store.js';

function localYmdOffset(daysDelta = 0) {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysDelta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

describe('Dashboard Executive Summary, Contracts & Priority Sync', () => {
  beforeEach(() => {
    setCurrentUser({ uid: 'exec-test-owner', role: 'gerant', email: 'owner@progilic.dz' });
    setCurrentStaffUser({ id: 'g1', name: 'المدير', role: 'gerant' });
    setLanguage('ar');
    updateState({
      isLoading: false,
      filter: 'الكل',
      fWilaya: '',
      q: '',
      dbPeriod: 30,
      dbWilaya: 'all',
      modal: null,
      selId: null,
      form: {},
      globalActivities: [],
      tasks: []
    });
  });

  afterEach(() => {
    setClients([]);
    setCurrentStaffUser(null);
    setCurrentUser(null);
    updateState({ modal: null, selId: null, form: {}, filter: 'الكل', fWilaya: '', dbWilaya: 'all' });
    setLanguage('ar');
  });

  it('matches open ticket priority sum across hydrated and unhydrated clients and normalizes عاجلة', () => {
    const today = localYmdOffset(0);
    setClients([
      {
        id: 1,
        fullName: 'عميل محمّل',
        status: 'مؤكد',
        wilaya: 'الجزائر',
        lastContact: today,
        _subcollectionsLoaded: true,
        programs: [],
        requirements: [],
        issues: [
          { id: 10, title: 'عطل شبكة', priority: 'عاجلة', status: 'مفتوح', date: today },
          { id: 11, title: 'مشكلة طابعة', priority: 'عاجل', status: 'جديد', date: today },
          { id: 12, title: 'بطء تقارير', priority: 'عالية', status: 'قيد المعالجة', date: today },
          { id: 13, title: 'تذكرة قديمة', priority: 'عاجلة', status: 'محلول', date: today }
        ]
      },
      {
        id: 2,
        fullName: 'عميل غير محمّل',
        status: 'مؤكد',
        wilaya: 'وهران',
        lastContact: today,
        _subcollectionsLoaded: false,
        programs: [],
        issues: [],
        requirements: [],
        openIssuesCount: 4,
        issuesByPriority: {
          عاجلة: 1,
          عاجل: 1,
          عالية: 1,
          متوسطة: 1,
          منخفضة: 0
        }
      }
    ]);

    const html = renderDashboard();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const c3Text = Array.from(doc.querySelectorAll('.card.c4'))
      .find(el => el.textContent.includes('التذاكر المفتوحة حسب الأولوية'))?.textContent || '';

    // Total open = 3 (client 1) + 4 (client 2) = 7
    expect(c3Text).toContain('(7)');
    // Urgent total = 2 (hydrated عاجلة + عاجل) + 2 (unhydrated عاجلة + عاجل) = 4
    // High total = 1 (hydrated) + 1 (unhydrated) = 2 -> Urgent+High = 6
    expect(html).toContain('منها 6 عاجلة');
    expect(c3Text).toContain('عاجل');
    const hbars = Array.from(doc.querySelectorAll('.card.c4'))
      .find(el => el.textContent.includes('التذاكر المفتوحة حسب الأولوية'))
      .querySelectorAll('.hb .v');
    // Order: عاجل, عالية, متوسطة, منخفضة => 4, 2, 1, 0 => sum === 7
    const vals = Array.from(hbars).slice(0, 4).map(el => Number(el.textContent.trim()));
    expect(vals).toEqual([4, 2, 1, 0]);
    expect(vals.reduce((a, b) => a + b, 0)).toBe(7);
  });

  it('does not count undated clients with numeric id fallback as overdue renewals and accurately classifies contracts', () => {
    setClients([
      {
        id: 1700000000000, // epoch id must NOT be used as renewal date fallback
        fullName: 'عميل بدون تاريخ تجديد',
        status: 'مؤكد',
        wilaya: 'الجزائر',
        lastContact: localYmdOffset(0),
        renewalDate: '',
        endDate: '',
        supportContractStatus: '',
        _subcollectionsLoaded: true,
        programs: [],
        issues: [],
        requirements: []
      },
      {
        id: 2,
        fullName: 'عقد متجاوز',
        status: 'مؤكد',
        wilaya: 'البليدة',
        lastContact: localYmdOffset(0),
        renewalDate: localYmdOffset(-5),
        supportContractStatus: 'منتهي',
        _subcollectionsLoaded: true,
        programs: [],
        issues: [],
        requirements: []
      },
      {
        id: 3,
        fullName: 'عقد قريب 5 أيام',
        status: 'مؤكد',
        wilaya: 'تيزي وزو',
        lastContact: localYmdOffset(0),
        renewalDate: localYmdOffset(5),
        supportContractStatus: 'قيد التجديد',
        _subcollectionsLoaded: true,
        programs: [],
        issues: [],
        requirements: []
      },
      {
        id: 4,
        fullName: 'عقد ساري 45 يوما',
        status: 'مؤكد',
        wilaya: 'وهران',
        lastContact: localYmdOffset(0),
        endDate: localYmdOffset(45),
        supportContractStatus: 'ساري',
        _subcollectionsLoaded: true,
        programs: [],
        issues: [],
        requirements: []
      },
      {
        id: 5,
        fullName: 'عميل متوقف بتاريخ قديم',
        status: 'متوقف',
        wilaya: 'عنابة',
        lastContact: localYmdOffset(0),
        renewalDate: localYmdOffset(-20),
        supportContractStatus: 'منتهي',
        _subcollectionsLoaded: true,
        programs: [],
        issues: [],
        requirements: []
      }
    ]);

    const html = renderDashboard();
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const xs8 = doc.querySelector('.card.xs8');
    const xs4 = doc.querySelector('.card.xs4');
    expect(xs8).toBeTruthy();
    expect(xs4).toBeTruthy();

    // Only client 2 is overdue (client 1 has no date, client 5 is متوقف)
    const overdueRow = Array.from(xs8.querySelectorAll('.xs-row')).find(r => r.textContent.includes('عقود تجاوزت موعد تجديدها'));
    expect(overdueRow?.querySelector('.xs-n')?.textContent?.trim()).toBe('1');

    // Within 30d renewal alert in Executive Summary: only client 3
    const due30Row = Array.from(xs8.querySelectorAll('.xs-row')).find(r => r.textContent.includes('عقود يحل تجديدها خلال 30 يوماً'));
    expect(due30Row?.querySelector('.xs-n')?.textContent?.trim()).toBe('1');

    // Never uses invalid setView('clients') route
    expect(html).not.toContain("setView('clients')");
    expect(overdueRow?.getAttribute('onclick')).toContain("setView('list')");
    expect(overdueRow?.getAttribute('onclick')).toContain("S.filter='تجديدات متجاوزة'");

    // Renewals card cumulative windows: 7d=1, 30d=1, 60d=2, 90d=2
    const xs4Vals = Array.from(xs4.querySelectorAll('.hb .v')).map(el => Number(el.textContent.trim()));
    // First 4 are contract statuses: ساري=1, قيد التجديد=1, منتهي=2, غير محدد=1
    expect(xs4Vals.slice(0, 4)).toEqual([1, 1, 2, 1]);
    // Next 4 are 7, 30, 60, 90 days
    expect(xs4Vals.slice(4, 8)).toEqual([1, 1, 2, 2]);
  });

  it('hides executive summary items that have zero count and shows calm fallback when all are zero', () => {
    const today = localYmdOffset(0);
    setClients([
      {
        id: 1,
        fullName: 'عميل سليم تماما',
        status: 'مؤكد',
        wilaya: 'الجزائر',
        lastContact: today,
        renewalDate: localYmdOffset(120),
        supportContractStatus: 'ساري',
        _subcollectionsLoaded: true,
        programs: [],
        issues: [],
        requirements: []
      }
    ]);

    const html = renderDashboard();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const xs8 = doc.querySelector('.card.xs8');
    expect(xs8.querySelectorAll('.xs-row').length).toBe(0);
    expect(xs8.textContent).toContain('لا توجد بنود تتطلب انتباهاً عاجلاً');
  });

  it('filters client list correctly for تجديدات متجاوزة, تجديدات قريبة, and بلا تواصل', () => {
    setClients([
      { id: 1, fullName: 'متجاوز', status: 'مؤكد', wilaya: 'الجزائر', renewalDate: localYmdOffset(-3), lastContact: localYmdOffset(0), programs: [], issues: [] },
      { id: 2, fullName: 'قريب', status: 'مؤكد', wilaya: 'الجزائر', renewalDate: localYmdOffset(12), lastContact: localYmdOffset(-5), programs: [], issues: [] },
      { id: 3, fullName: 'منقطع', status: 'مؤكد', wilaya: 'وهران', renewalDate: localYmdOffset(100), lastContact: localYmdOffset(-45), programs: [], issues: [] },
      { id: 4, fullName: 'متوقف', status: 'متوقف', wilaya: 'الجزائر', renewalDate: localYmdOffset(-10), lastContact: '', programs: [], issues: [] }
    ]);

    S.filter = 'تجديدات متجاوزة';
    expect(applyFilters(clients).map(c => c.id)).toEqual([1]);

    S.filter = 'تجديدات قريبة';
    expect(applyFilters(clients).map(c => c.id)).toEqual([2]);

    S.filter = 'بلا تواصل';
    expect(applyFilters(clients).map(c => c.id)).toEqual([4, 3]);

    const listHtml = renderList();
    expect(listHtml).toContain('منقطع');
    expect(listHtml).not.toContain("setFil('بلا تواصل')");
    expect(listHtml).not.toContain("setFil('تجديدات قريبة')");
    expect(listHtml).not.toContain("setFil('تجديدات متجاوزة')");
  });

  it('supports عاجلة normalization plus urgent_open and sla_breached filters in Tickets modal', () => {
    const today = localYmdOffset(0);
    const oldDate = localYmdOffset(-5);
    setClients([
      {
        id: 10,
        fullName: 'شركة الاختبار',
        status: 'مؤكد',
        wilaya: 'الجزائر',
        _subcollectionsLoaded: true,
        issues: [
          { id: 1, title: 'عطل صيغة عاجلة', priority: 'عاجلة', status: 'مفتوح', date: today },
          { id: 2, title: 'عالية متجاوزة SLA', priority: 'عالية', status: 'مفتوح', date: oldDate },
          { id: 3, title: 'عاجلة محلولة', priority: 'عاجلة', status: 'محلول', date: oldDate },
          { id: 4, title: 'منخفضة مفتوحة', priority: 'منخفضة', status: 'مفتوح', date: today }
        ],
        requirements: []
      }
    ]);

    S.modal = 'ticketsAndReqs';
    S.form = { tab: 'issues', filter: 'عاجل', search: '' };
    const urgentHtml = renderTicketsAndReqsModal();
    expect(urgentHtml).toContain('عطل صيغة عاجلة');
    expect(urgentHtml).toContain('عاجلة محلولة');
    expect(urgentHtml).not.toContain('منخفضة مفتوحة');

    S.form = { tab: 'issues', filter: 'urgent_open', search: '' };
    const urgentOpenHtml = renderTicketsAndReqsModal();
    expect(urgentOpenHtml).toContain('عطل صيغة عاجلة');
    expect(urgentOpenHtml).toContain('عالية متجاوزة SLA');
    expect(urgentOpenHtml).not.toContain('عاجلة محلولة');
    expect(urgentOpenHtml).not.toContain('منخفضة مفتوحة');

    S.form = { tab: 'issues', filter: 'sla_breached', search: '' };
    const slaHtml = renderTicketsAndReqsModal();
    expect(slaHtml).toContain('عالية متجاوزة SLA');
    expect(slaHtml).not.toContain('عطل صيغة عاجلة');
  });

  it('renders and validates supportContractStatus and renewalDate on client records', () => {
    setClients([
      {
        id: 22,
        fullName: 'عميل عقد',
        company: 'شركة',
        phone: '0550123456',
        wilaya: 'الجزائر',
        status: 'مؤكد',
        supportContractStatus: 'قيد التجديد',
        renewalDate: '2026-12-20',
        programs: [],
        issues: [],
        requirements: []
      }
    ]);
    S.modal = 'editClient';
    S.selId = 22;
    const modalHtml = renderModal();
    expect(modalHtml).toContain('id="f_scs"');
    expect(modalHtml).toContain('id="f_rd"');
    expect(modalHtml).toContain('2026-12-20');

    const validated = validateClient({
      id: 22,
      fullName: 'عميل عقد',
      status: 'مؤكد',
      supportContractStatus: 'ساري',
      renewalDate: '2026-12-20'
    });
    expect(validated.supportContractStatus).toBe('ساري');
    expect(validated.renewalDate).toBe('2026-12-20');
  });

  it('translates all new executive summary, contracts, and filter labels in French and English', () => {
    const keys = [
      'الملخص التنفيذي',
      'أهم ما يتطلب انتباه الإدارة الآن',
      'لا توجد بنود تتطلب انتباهاً عاجلاً',
      'تذاكر عاجلة أو عالية مفتوحة',
      'عقود تجاوزت موعد تجديدها',
      'عقود يحل تجديدها خلال 30 يوماً',
      'تذاكر متجاوزة لمهلة SLA',
      'عملاء بلا تواصل خلال 30 يومًا',
      'عملاء بلا ولاية محددة (بيانات ناقصة)',
      'العقود والتجديدات',
      'حالة عقود الدعم ومواعيد التجديد',
      'ساري',
      'قيد التجديد',
      'منتهي',
      'تجديدات قادمة',
      'خلال',
      'يوماً',
      'تجديدات متجاوزة',
      'تجديدات قريبة',
      'بلا تواصل',
      'حالة عقد الدعم',
      'تاريخ التجديد'
    ];

    for (const lang of ['fr', 'en']) {
      setLanguage(lang);
      for (const k of keys) {
        expect(t(k), `missing ${lang} translation for "${k}"`).not.toBe(k);
      }
    }
  });
});
