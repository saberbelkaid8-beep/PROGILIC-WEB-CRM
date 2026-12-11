/**
 * PROGILIC CRM v3 - Client Credits & Receivables Domain Service
 * Pure domain helpers for client debt/receivable tracking, installment payments,
 * overdue monitoring, filtering, and analytics.
 */

import { CREDIT_METHODS, CREDIT_STATUSES, CREDIT_SERVICE_TYPES } from '../constants/index.js';
import { truncateUtf8Bytes } from '../utils/utf8.js';

export function getTodayYmd(dateObj = new Date()) {
  const d = dateObj instanceof Date && !Number.isNaN(dateObj.getTime()) ? dateObj : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.round(num * 100) / 100);
}

export function formatDzd(amount, withCurrency = true) {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  const formatted = new Intl.NumberFormat('fr-DZ', {
    minimumFractionDigits: Number.isInteger(safe) ? 0 : 2,
    maximumFractionDigits: 2
  }).format(safe);
  return withCurrency ? `${formatted} دج` : formatted;
}

export function computeCreditRemaining(totalAmount, paidAmount) {
  const total = roundMoney(totalAmount);
  const paid = roundMoney(paidAmount);
  return roundMoney(Math.max(0, total - paid));
}

export function computeCreditStatus(totalAmount, paidAmount, currentStatus = '') {
  if (currentStatus === 'ملغى') return 'ملغى';
  const total = roundMoney(totalAmount);
  const paid = roundMoney(paidAmount);
  if (total > 0 && paid >= total - 0.001) return 'مسدد';
  if (paid > 0) return 'مدفوع جزئياً';
  return 'غير مدفوع';
}

export function diffDaysYmd(fromYmd, toYmd) {
  if (!fromYmd || !toYmd) return 0;
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromYmd).trim());
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(toYmd).trim());
  if (!m1 || !m2) return 0;
  const d1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const d2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((d2 - d1) / 86400000);
}

export function isCreditOpen(credit) {
  if (!credit) return false;
  if (credit.status === 'مسدد' || credit.status === 'ملغى') return false;
  return computeCreditRemaining(credit.totalAmount, credit.paidAmount) > 0;
}

export function isCreditOverdue(credit, todayYmd = getTodayYmd()) {
  if (!isCreditOpen(credit)) return false;
  const due = String(credit.dueDate || '').trim();
  if (!due) return false;
  return due < todayYmd;
}

export function isCreditDueToday(credit, todayYmd = getTodayYmd()) {
  if (!isCreditOpen(credit)) return false;
  const due = String(credit.dueDate || '').trim();
  return Boolean(due && due === todayYmd);
}

export function getDaysOverdue(credit, todayYmd = getTodayYmd()) {
  if (!isCreditOverdue(credit, todayYmd)) return 0;
  return Math.max(1, diffDaysYmd(credit.dueDate, todayYmd));
}

export function getDisplayCreditStatus(credit, todayYmd = getTodayYmd()) {
  if (!credit) {
    return { key: 'unpaid', label: 'غير مدفوع', tone: 'b', daysOverdue: 0 };
  }
  if (credit.status === 'ملغى') {
    return { key: 'cancelled', label: 'ملغى', tone: 'n', daysOverdue: 0 };
  }
  const remaining = computeCreditRemaining(credit.totalAmount, credit.paidAmount);
  if (credit.status === 'مسدد' || remaining <= 0) {
    return { key: 'paid', label: 'مسدد بالكامل', tone: 'g', daysOverdue: 0 };
  }
  if (isCreditOverdue(credit, todayYmd)) {
    const days = getDaysOverdue(credit, todayYmd);
    return { key: 'overdue', label: `متأخر (${days} ي)`, tone: 'r', daysOverdue: days };
  }
  if (isCreditDueToday(credit, todayYmd)) {
    return { key: 'due_today', label: 'مستحق اليوم', tone: 'w', daysOverdue: 0 };
  }
  if (roundMoney(credit.paidAmount) > 0 || credit.status === 'مدفوع جزئياً') {
    return { key: 'partial', label: 'مدفوع جزئياً', tone: 'w', daysOverdue: 0 };
  }
  return { key: 'unpaid', label: 'غير مدفوع', tone: 'b', daysOverdue: 0 };
}

export function normalizeCreditPayment(raw, fallbackMethod = CREDIT_METHODS[0]) {
  const safeMethod = CREDIT_METHODS.includes(raw?.method) ? raw.method : fallbackMethod;
  const safeDate = truncateUtf8Bytes(String(raw?.date || getTodayYmd()), 20) || getTodayYmd();
  return {
    id: String(raw?.id || `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
    amount: roundMoney(raw?.amount),
    date: safeDate,
    method: safeMethod,
    reference: truncateUtf8Bytes(String(raw?.reference || '').trim(), 120),
    note: truncateUtf8Bytes(String(raw?.note || '').trim(), 400),
    recordedBy: truncateUtf8Bytes(String(raw?.recordedBy || '').trim(), 100),
    recordedAt: truncateUtf8Bytes(String(raw?.recordedAt || new Date().toISOString()), 40)
  };
}

export function normalizeCreditRecord(raw, fallbackClient = null) {
  const client = fallbackClient || {};
  const totalAmount = Math.max(0.01, roundMoney(raw?.totalAmount));
  const rawPayments = Array.isArray(raw?.payments)
    ? raw.payments.filter(Boolean).slice(0, 50).map(p => normalizeCreditPayment(p, raw?.paymentMethod))
    : [];

  const paidFromPayments = rawPayments.length > 0
    ? roundMoney(rawPayments.reduce((sum, p) => sum + roundMoney(p.amount), 0))
    : roundMoney(raw?.paidAmount);

  const paidAmount = Math.min(totalAmount, paidFromPayments);
  const remainingAmount = computeCreditRemaining(totalAmount, paidAmount);
  const status = CREDIT_STATUSES.includes(raw?.status) && raw.status === 'ملغى'
    ? 'ملغى'
    : computeCreditStatus(totalAmount, paidAmount, raw?.status);

  const safeMethod = CREDIT_METHODS.includes(raw?.paymentMethod) ? raw.paymentMethod : CREDIT_METHODS[0];
  const safeServiceType = truncateUtf8Bytes(String(raw?.serviceType || CREDIT_SERVICE_TYPES[0]).trim(), 100) || CREDIT_SERVICE_TYPES[0];
  const safeServiceDate = truncateUtf8Bytes(String(raw?.serviceDate || getTodayYmd()).trim(), 20) || getTodayYmd();
  const safeDueDate = truncateUtf8Bytes(String(raw?.dueDate || '').trim(), 20);

  const sortedPaymentDates = rawPayments.map(p => p.date).filter(Boolean).sort();
  const lastPaymentDate = truncateUtf8Bytes(String(
    raw?.lastPaymentDate || (sortedPaymentDates.length > 0 ? sortedPaymentDates[sortedPaymentDates.length - 1] : '')
  ), 20);

  const nowIso = new Date().toISOString();
  const safeId = String(raw?.id || `crd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);

  return {
    id: safeId,
    uid: String(raw?.uid || ''),
    clientId: Number(raw?.clientId ?? client.id ?? 0),
    clientName: truncateUtf8Bytes(String(raw?.clientName || client.fullName || 'عميل').trim(), 100) || 'عميل',
    clientCompany: truncateUtf8Bytes(String(raw?.clientCompany ?? client.company ?? '').trim(), 100),
    clientPhone: truncateUtf8Bytes(String(raw?.clientPhone ?? client.phone ?? '').trim(), 30),
    clientWilaya: truncateUtf8Bytes(String(raw?.clientWilaya ?? client.wilaya ?? '').trim(), 50),
    serviceType: safeServiceType,
    serviceDescription: truncateUtf8Bytes(String(raw?.serviceDescription || '').trim(), 1000),
    serviceDate: safeServiceDate,
    totalAmount,
    paidAmount,
    remainingAmount,
    currency: 'DZD',
    paymentMethod: safeMethod,
    paymentAccountRef: truncateUtf8Bytes(String(raw?.paymentAccountRef || '').trim(), 120),
    dueDate: safeDueDate,
    status,
    lastPaymentDate,
    lastReminderAt: truncateUtf8Bytes(String(raw?.lastReminderAt || ''), 40),
    reminderCount: Math.max(0, Number(raw?.reminderCount) || 0),
    notes: truncateUtf8Bytes(String(raw?.notes || '').trim(), 1000),
    payments: rawPayments,
    createdBy: truncateUtf8Bytes(String(raw?.createdBy || '').trim(), 100),
    updatedBy: truncateUtf8Bytes(String(raw?.updatedBy || '').trim(), 100),
    createdAt: truncateUtf8Bytes(String(raw?.createdAt || nowIso), 40),
    updatedAt: truncateUtf8Bytes(String(raw?.updatedAt || nowIso), 40)
  };
}

export function applyCreditPayment(credit, paymentInput, actorName = '') {
  if (!credit) throw new Error('سجل الكريدي غير موجود.');
  if (credit.status === 'ملغى') {
    throw new Error('لا يمكن تسجيل دفعة لسجل كريدي ملغى.');
  }

  const currentRemaining = computeCreditRemaining(credit.totalAmount, credit.paidAmount);
  if (currentRemaining <= 0) {
    throw new Error('هذا المستحق مسدد بالكامل بالفعل.');
  }

  const amount = roundMoney(paymentInput?.amount);
  if (amount <= 0) {
    throw new Error('يرجى إدخال مبلغ دفعة أكبر من 0 دج.');
  }
  if (amount > currentRemaining + 0.01) {
    throw new Error(`المبلغ المدخل يتجاوز المبلغ المتبقي (${formatDzd(currentRemaining)}).`);
  }

  const existingPayments = Array.isArray(credit.payments) ? [...credit.payments] : [];
  if (existingPayments.length >= 50) {
    throw new Error('تم بلوغ الحد الأقصى لعدد الدفعات (50 دفعة) في هذا السجل.');
  }

  const entry = normalizeCreditPayment({
    id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    amount: Math.min(amount, currentRemaining),
    date: paymentInput?.date || getTodayYmd(),
    method: paymentInput?.method || credit.paymentMethod,
    reference: paymentInput?.reference || '',
    note: paymentInput?.note || '',
    recordedBy: actorName || paymentInput?.recordedBy || '',
    recordedAt: new Date().toISOString()
  }, credit.paymentMethod);

  const nextPayments = [...existingPayments, entry];
  const nextPaid = Math.min(roundMoney(credit.totalAmount), roundMoney(credit.paidAmount) + entry.amount);
  const nextRemaining = computeCreditRemaining(credit.totalAmount, nextPaid);
  const nextStatus = computeCreditStatus(credit.totalAmount, nextPaid);
  const nowIso = new Date().toISOString();

  const updatedCredit = {
    ...credit,
    payments: nextPayments,
    paidAmount: nextPaid,
    remainingAmount: nextRemaining,
    status: nextStatus,
    lastPaymentDate: entry.date,
    updatedBy: actorName || credit.updatedBy || '',
    updatedAt: nowIso
  };

  return {
    credit: updatedCredit,
    payment: entry
  };
}

export function filterCredits(creditsList, opts = {}, todayYmd = getTodayYmd()) {
  const list = Array.isArray(creditsList) ? creditsList.filter(Boolean) : [];
  const {
    clientId = 'all',
    statusFilter = 'all',
    methodFilter = 'all',
    search = '',
    sortBy = 'dueDate'
  } = opts;

  let filtered = list;

  if (clientId && clientId !== 'all') {
    const targetCid = String(clientId);
    filtered = filtered.filter(c => String(c.clientId) === targetCid);
  }

  if (methodFilter && methodFilter !== 'all') {
    filtered = filtered.filter(c => c.paymentMethod === methodFilter);
  }

  if (statusFilter && statusFilter !== 'all') {
    filtered = filtered.filter(c => {
      const disp = getDisplayCreditStatus(c, todayYmd);
      if (statusFilter === 'open') return isCreditOpen(c);
      if (statusFilter === 'overdue') return disp.key === 'overdue';
      if (statusFilter === 'due_today') return disp.key === 'due_today';
      if (statusFilter === 'partial') return c.status === 'مدفوع جزئياً' && isCreditOpen(c);
      if (statusFilter === 'unpaid') return c.status === 'غير مدفوع' && isCreditOpen(c);
      if (statusFilter === 'paid') return c.status === 'مسدد' || computeCreditRemaining(c.totalAmount, c.paidAmount) <= 0;
      if (statusFilter === 'cancelled') return c.status === 'ملغى';
      return true;
    });
  }

  if (search && String(search).trim()) {
    const terms = String(search).trim().toLowerCase().split(/\s+/);
    filtered = filtered.filter(c => {
      const hay = [
        c.clientName,
        c.clientCompany,
        c.clientPhone,
        c.clientWilaya,
        c.serviceType,
        c.serviceDescription,
        c.paymentMethod,
        c.paymentAccountRef,
        c.notes,
        c.status
      ].filter(Boolean).join(' ').toLowerCase();
      return terms.every(term => hay.includes(term));
    });
  }

  const urgencyRank = (c) => {
    const disp = getDisplayCreditStatus(c, todayYmd);
    if (disp.key === 'overdue') return 0;
    if (disp.key === 'due_today') return 1;
    if (disp.key === 'partial' || disp.key === 'unpaid') return 2;
    if (disp.key === 'paid') return 3;
    return 4;
  };

  return [...filtered].sort((a, b) => {
    if (sortBy === 'remaining') {
      return computeCreditRemaining(b.totalAmount, b.paidAmount) - computeCreditRemaining(a.totalAmount, a.paidAmount);
    }
    if (sortBy === 'serviceDate') {
      return String(b.serviceDate || '').localeCompare(String(a.serviceDate || ''));
    }
    if (sortBy === 'clientName') {
      return String(a.clientName || '').localeCompare(String(b.clientName || ''), 'ar');
    }
    // Default: dueDate urgency first
    const rankDiff = urgencyRank(a) - urgencyRank(b);
    if (rankDiff !== 0) return rankDiff;
    const dueA = a.dueDate || '9999-12-31';
    const dueB = b.dueDate || '9999-12-31';
    if (dueA !== dueB) return dueA.localeCompare(dueB);
    return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
  });
}

export function computeCreditAnalytics(creditsList, todayYmd = getTodayYmd()) {
  const list = Array.isArray(creditsList) ? creditsList.filter(Boolean) : [];
  let totalBilled = 0;
  let totalCollected = 0;
  let totalRemaining = 0;
  let overdueAmount = 0;
  let dueTodayAmount = 0;
  let openCount = 0;
  let overdueCount = 0;
  let dueTodayCount = 0;
  let partialCount = 0;
  let paidCount = 0;
  let cancelledCount = 0;
  const debtorClientIds = new Set();
  const byMethod = {};

  list.forEach(c => {
    if (c.status === 'ملغى') {
      cancelledCount += 1;
      return;
    }
    const total = roundMoney(c.totalAmount);
    const paid = Math.min(total, roundMoney(c.paidAmount));
    const rem = computeCreditRemaining(total, paid);

    totalBilled = roundMoney(totalBilled + total);
    totalCollected = roundMoney(totalCollected + paid);
    totalRemaining = roundMoney(totalRemaining + rem);

    const method = c.paymentMethod || CREDIT_METHODS[0];
    if (!byMethod[method]) {
      byMethod[method] = { method, count: 0, total: 0, collected: 0, remaining: 0 };
    }
    byMethod[method].count += 1;
    byMethod[method].total = roundMoney(byMethod[method].total + total);
    byMethod[method].collected = roundMoney(byMethod[method].collected + paid);
    byMethod[method].remaining = roundMoney(byMethod[method].remaining + rem);

    if (rem <= 0 || c.status === 'مسدد') {
      paidCount += 1;
    } else {
      openCount += 1;
      if (c.clientId) debtorClientIds.add(String(c.clientId));
      if (paid > 0) partialCount += 1;
      if (isCreditOverdue(c, todayYmd)) {
        overdueCount += 1;
        overdueAmount = roundMoney(overdueAmount + rem);
      } else if (isCreditDueToday(c, todayYmd)) {
        dueTodayCount += 1;
        dueTodayAmount = roundMoney(dueTodayAmount + rem);
      }
    }
  });

  const collectionRate = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 100) : 0;

  return {
    totalCreditsCount: list.length,
    openCount,
    overdueCount,
    dueTodayCount,
    partialCount,
    paidCount,
    cancelledCount,
    totalBilled,
    totalCollected,
    totalRemaining,
    overdueAmount,
    dueTodayAmount,
    collectionRate,
    activeDebtorClientsCount: debtorClientIds.size,
    byMethod: Object.values(byMethod).sort((a, b) => b.remaining - a.remaining)
  };
}

export function getClientCreditSummary(creditsList, clientId, todayYmd = getTodayYmd()) {
  const clientCredits = filterCredits(creditsList, { clientId: String(clientId), sortBy: 'dueDate' }, todayYmd);
  const analytics = computeCreditAnalytics(clientCredits, todayYmd);
  return {
    list: clientCredits,
    ...analytics
  };
}

const AR_MONTH_SHORT = [
  'جانفي', 'فيفري', 'مارس', 'أفريل', 'ماي', 'جوان',
  'جويلية', 'أوت', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
];

export function computeCreditMonthlySeries(creditsList, monthsCount = 6, todayYmd = getTodayYmd()) {
  const count = Math.max(1, Math.min(12, Number(monthsCount) || 6));
  const m = /^(\d{4})-(\d{2})/.exec(String(todayYmd || getTodayYmd()));
  const baseYear = m ? Number(m[1]) : new Date().getFullYear();
  const baseMonth = m ? Number(m[2]) - 1 : new Date().getMonth();

  const buckets = [];
  const bucketMap = new Map();

  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - i, 1));
    const y = dt.getUTCFullYear();
    const mo = dt.getUTCMonth();
    const ym = `${y}-${String(mo + 1).padStart(2, '0')}`;
    const bucket = {
      ym,
      label: `${AR_MONTH_SHORT[mo]} ${String(y).slice(-2)}`,
      monthName: AR_MONTH_SHORT[mo],
      billed: 0,
      collected: 0,
      count: 0
    };
    buckets.push(bucket);
    bucketMap.set(ym, bucket);
  }

  const list = Array.isArray(creditsList) ? creditsList.filter(Boolean) : [];
  list.forEach(c => {
    if (c.status === 'ملغى') return;
    const total = roundMoney(c.totalAmount);
    const serviceYm = String(c.serviceDate || c.createdAt || '').slice(0, 7);
    if (bucketMap.has(serviceYm)) {
      const b = bucketMap.get(serviceYm);
      b.billed = roundMoney(b.billed + total);
      b.count += 1;
    }

    const payments = Array.isArray(c.payments) ? c.payments.filter(Boolean) : [];
    if (payments.length > 0) {
      payments.forEach(p => {
        const payYm = String(p.date || c.serviceDate || '').slice(0, 7);
        if (bucketMap.has(payYm)) {
          const b = bucketMap.get(payYm);
          b.collected = roundMoney(b.collected + roundMoney(p.amount));
        }
      });
    } else {
      const paid = Math.min(total, roundMoney(c.paidAmount));
      if (paid > 0) {
        const payYm = String(c.lastPaymentDate || c.serviceDate || '').slice(0, 7);
        if (bucketMap.has(payYm)) {
          const b = bucketMap.get(payYm);
          b.collected = roundMoney(b.collected + paid);
        }
      }
    }
  });

  const maxVal = buckets.reduce((mx, b) => Math.max(mx, b.billed, b.collected), 0);
  const totalPeriodBilled = roundMoney(buckets.reduce((s, b) => s + b.billed, 0));
  const totalPeriodCollected = roundMoney(buckets.reduce((s, b) => s + b.collected, 0));

  return {
    series: buckets,
    maxVal,
    totalPeriodBilled,
    totalPeriodCollected
  };
}

export function computeCreditAgingBuckets(creditsList, todayYmd = getTodayYmd()) {
  const buckets = {
    overdue_15: { key: 'overdue_15', label: 'متأخر +15 يوم', tone: 'r', count: 0, amount: 0, pct: 0 },
    overdue_1_14: { key: 'overdue_1_14', label: 'متأخر 1–14 يوم', tone: 'o', count: 0, amount: 0, pct: 0 },
    due_soon: { key: 'due_soon', label: 'مستحق خلال 7 أيام', tone: 'w', count: 0, amount: 0, pct: 0 },
    current: { key: 'current', label: 'ضمن الموعد / مفتوح', tone: 'b', count: 0, amount: 0, pct: 0 }
  };

  let totalOpenRemaining = 0;
  const list = Array.isArray(creditsList) ? creditsList.filter(Boolean) : [];

  list.forEach(c => {
    if (!isCreditOpen(c)) return;
    const rem = computeCreditRemaining(c.totalAmount, c.paidAmount);
    if (rem <= 0) return;

    totalOpenRemaining = roundMoney(totalOpenRemaining + rem);
    if (isCreditOverdue(c, todayYmd)) {
      const days = getDaysOverdue(c, todayYmd);
      const target = days >= 15 ? buckets.overdue_15 : buckets.overdue_1_14;
      target.count += 1;
      target.amount = roundMoney(target.amount + rem);
    } else {
      const due = String(c.dueDate || '').trim();
      const daysUntil = due ? diffDaysYmd(todayYmd, due) : 999;
      const target = due && daysUntil >= 0 && daysUntil <= 7 ? buckets.due_soon : buckets.current;
      target.count += 1;
      target.amount = roundMoney(target.amount + rem);
    }
  });

  return Object.values(buckets).map(b => ({
    ...b,
    pct: totalOpenRemaining > 0 ? Math.round((b.amount / totalOpenRemaining) * 100) : 0
  }));
}

export function computeTopDebtorClients(creditsList, limit = 5, todayYmd = getTodayYmd()) {
  const byClient = new Map();
  const list = Array.isArray(creditsList) ? creditsList.filter(Boolean) : [];

  list.forEach(c => {
    if (!isCreditOpen(c)) return;
    const rem = computeCreditRemaining(c.totalAmount, c.paidAmount);
    if (rem <= 0) return;

    const cid = c.clientId ? String(c.clientId) : `name:${c.clientName || 'عميل'}`;
    if (!byClient.has(cid)) {
      byClient.set(cid, {
        clientId: c.clientId ? Number(c.clientId) : 0,
        clientName: c.clientName || 'عميل',
        clientCompany: c.clientCompany || '',
        clientWilaya: c.clientWilaya || '',
        total: 0,
        paid: 0,
        remaining: 0,
        openCount: 0,
        overdueCount: 0,
        overdueAmount: 0
      });
    }
    const entry = byClient.get(cid);
    const total = roundMoney(c.totalAmount);
    const paid = Math.min(total, roundMoney(c.paidAmount));
    entry.total = roundMoney(entry.total + total);
    entry.paid = roundMoney(entry.paid + paid);
    entry.remaining = roundMoney(entry.remaining + rem);
    entry.openCount += 1;
    if (isCreditOverdue(c, todayYmd)) {
      entry.overdueCount += 1;
      entry.overdueAmount = roundMoney(entry.overdueAmount + rem);
    }
  });

  return Array.from(byClient.values())
    .sort((a, b) => (b.remaining - a.remaining) || (b.overdueAmount - a.overdueAmount))
    .slice(0, Math.max(1, Number(limit) || 5));
}

export function filterModalClients(clientsList, query = '', wilaya = 'all') {
  const list = Array.isArray(clientsList) ? clientsList.filter(Boolean) : [];
  const cleanWilaya = String(wilaya || 'all').trim();
  const cleanQuery = String(query || '').trim().toLowerCase();
  const terms = cleanQuery ? cleanQuery.split(/\s+/).filter(Boolean) : [];

  return list
    .filter(c => {
      if (cleanWilaya && cleanWilaya !== 'all') {
        if (String(c.wilaya || '').trim() !== cleanWilaya) return false;
      }
      if (terms.length > 0) {
        const hay = [
          c.fullName,
          c.company,
          c.wilaya,
          c.phone,
          c.businessType,
          c.activityType,
          c.email
        ].filter(Boolean).join(' ').toLowerCase();
        if (!terms.every(term => hay.includes(term))) return false;
      }
      return true;
    })
    .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'ar'));
}

