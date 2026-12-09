/**
 * PROGILIC CRM v3 - Client Credits & Receivables Actions
 */

import {
  S,
  clients,
  updateState,
  currentUser,
  currentStaffUser,
  hasPermission,
  getActiveTenantId
} from '../../state/store.js';
import { auth } from '../../firebase/config.js';
import { CREDIT_METHODS, CREDIT_SERVICE_TYPES } from '../../constants/index.js';
import {
  saveCreditForTenant,
  deleteCreditForTenant,
  saveTaskForTenant
} from '../../firebase/service.js';
import {
  roundMoney,
  formatDzd,
  getTodayYmd,
  computeCreditRemaining,
  computeCreditStatus,
  isCreditOpen,
  isCreditOverdue,
  normalizeCreditRecord,
  applyCreditPayment,
  filterCredits,
  filterModalClients
} from '../creditService.js';
import { logActivity, ActivityType } from '../timelineService.js';
import { R } from '../../presentation/render-core.js';
import { renderCreditClientPickerOptionsHtml } from '../../presentation/render-credits.js';
import { gv, td, esc } from '../../utils/index.js';
import { showToast } from '../../utils/toast.js';
import { showConfirm } from '../../utils/confirm.js';
import { t } from '../../utils/i18n.js';
import { closeModal, openModal } from './uiActions.js';

function resolveTenantUid() {
  return (auth && auth.currentUser && auth.currentUser.uid)
    || (currentUser && currentUser.tenantId)
    || getActiveTenantId()
    || currentUser?.uid
    || null;
}

function getActorDisplayName() {
  return (
    currentStaffUser?.name ||
    currentStaffUser?.fullName ||
    currentUser?.displayName ||
    currentUser?.email ||
    'مستخدم النظام'
  );
}

function ensureOnlineForCreditMutation() {
  const browserOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (!S.isOnline || !browserOnline) {
    showToast(t('الاتصال بالإنترنت مقطوع. لا يمكن حفظ سجلات الكريدي بدون تأكيد السحابة.'), 'error');
    return false;
  }
  if (S.quotaExceeded || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded)) {
    showToast(t('تم تجاوز الحصة اليومية لـ Firestore. التعديلات موقوفة مؤقتاً.'), 'error');
    return false;
  }
  return true;
}

function findClientById(clientId) {
  if (clientId === null || clientId === undefined || clientId === '') return null;
  return (clients || []).find(c => c && String(c.id) === String(clientId)) || null;
}

export function openAddCreditModal(prefillClientId = null, prefillService = '') {
  if (!hasPermission('credits.create')) {
    showToast(t('⚠️ لا تملك صلاحية تسجيل سجل كريدي جديد.'), 'error');
    return;
  }
  const clientId = prefillClientId !== null && prefillClientId !== undefined && prefillClientId !== ''
    ? String(prefillClientId)
    : (S.selId ? String(S.selId) : '');
  openModal('addCredit', {
    clientId,
    serviceType: prefillService || CREDIT_SERVICE_TYPES[0]
  });
}

export function editCredit(creditId) {
  if (!hasPermission('credits.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل سجلات الكريدي.'), 'error');
    return;
  }
  const target = (S.credits || []).find(c => c && String(c.id) === String(creditId));
  if (!target) {
    showToast(t('تعذر العثور على سجل الكريدي المطلوب.'), 'error');
    return;
  }
  openModal('editCredit', { creditId: String(creditId) });
}

export function openRecordPaymentModal(creditId) {
  if (!hasPermission('credits.collect')) {
    showToast(t('⚠️ لا تملك صلاحية تحصيل أو تسجيل دفعات الكريدي.'), 'error');
    return;
  }
  const target = (S.credits || []).find(c => c && String(c.id) === String(creditId));
  if (!target) {
    showToast(t('تعذر العثور على سجل الكريدي المطلوب.'), 'error');
    return;
  }
  if (!isCreditOpen(target)) {
    showToast(t('هذا المستحق مسدد بالكامل أو ملغى ولا يتطلب دفعات جديدة.'), 'info');
    return;
  }
  openModal('recordCreditPayment', { creditId: String(creditId) });
}

export function openCreditDetailModal(creditId) {
  if (!hasPermission('credits.view')) {
    showToast(t('⚠️ لا تملك صلاحية الاطلاع على تفاصيل الكريدي.'), 'error');
    return;
  }
  const target = (S.credits || []).find(c => c && String(c.id) === String(creditId));
  if (!target) {
    showToast(t('تعذر العثور على سجل الكريدي المطلوب.'), 'error');
    return;
  }
  openModal('viewCreditPayments', { creditId: String(creditId) });
}

export function setCreditFilter(key, val) {
  if (!hasPermission('credits.view')) return;
  const allowed = ['creditFilter', 'creditMethodFilter', 'creditClientFilter', 'creditSearch', 'creditSortBy'];
  if (!allowed.includes(key)) return;
  updateState({ [key]: val });
  R();
}

export function resetCreditFilters() {
  if (!hasPermission('credits.view')) return;
  updateState({
    creditFilter: 'all',
    creditMethodFilter: 'all',
    creditClientFilter: 'all',
    creditSearch: '',
    creditSortBy: 'dueDate'
  });
  R();
}

export function fillFullCreditPaymentAmount(remainingAmount) {
  if (typeof document === 'undefined') return;
  const input = document.getElementById('pay_amount');
  if (!input) return;
  input.value = String(roundMoney(remainingAmount));
  input.focus();
}

export function filterCreditModalClients() {
  if (typeof document === 'undefined') return;
  const query = document.getElementById('crd_clientSearch')?.value || '';
  const wilaya = document.getElementById('crd_clientWilaya')?.value || 'all';
  const selectedId = document.getElementById('crd_clientId')?.value || '';

  if (S.form) {
    S.form.clientSearchQuery = query;
    S.form.clientSearchWilaya = wilaya;
  }

  const matched = filterModalClients(clients || [], query, wilaya);
  const listEl = document.getElementById('crd_clientList');
  if (listEl) {
    listEl.innerHTML = renderCreditClientPickerOptionsHtml(matched, selectedId);
  }
  const cntEl = document.getElementById('crd_clientCount');
  if (cntEl) {
    const total = Array.isArray(clients) ? clients.filter(Boolean).length : 0;
    cntEl.textContent = `${matched.length} / ${total}`;
  }
  const dropEl = document.getElementById('crd_clientDropdown');
  if (dropEl) {
    dropEl.classList.add('is-open');
  }
}

export function toggleCreditClientDropdown(forceOpen = null) {
  if (typeof document === 'undefined') return;
  const dropEl = document.getElementById('crd_clientDropdown');
  const boxEl = document.getElementById('crd_selectedClientBox');
  if (!dropEl) return;
  const shouldOpen = forceOpen === null ? !dropEl.classList.contains('is-open') : Boolean(forceOpen);
  dropEl.classList.toggle('is-open', shouldOpen);
  if (boxEl) {
    boxEl.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
  }
  if (shouldOpen) {
    const searchEl = document.getElementById('crd_clientSearch');
    if (searchEl) searchEl.focus();
  }
}

export function selectCreditModalClient(clientId) {
  if (typeof document === 'undefined') return;
  const cid = String(clientId || '').trim();
  const hiddenInput = document.getElementById('crd_clientId');
  if (hiddenInput) hiddenInput.value = cid;
  if (S.form) {
    S.form.clientId = cid;
  }

  const clientObj = findClientById(cid);
  const boxEl = document.getElementById('crd_selectedClientBox');
  const canViewPhone = hasPermission('clients.view_sensitive');
  if (boxEl && clientObj) {
    const phoneDisp = clientObj.phone ? (canViewPhone ? esc(clientObj.phone) : '0550•• ••••') : '';
    const subParts = [
      clientObj.company ? esc(clientObj.company) : '',
      clientObj.wilaya ? esc(clientObj.wilaya) : '',
      phoneDisp ? `<bdi class="num" dir="ltr">${phoneDisp}</bdi>` : ''
    ].filter(Boolean).join(' · ');

    boxEl.innerHTML = `
      <div class="credit-cp-selected-info">
        <strong class="credit-cp-selected-name">${esc(clientObj.fullName || 'زبون')}</strong>
        ${subParts ? `<span class="credit-cp-selected-sub">${subParts}</span>` : ''}
      </div>
      <div class="credit-cp-selected-acts">
        <button type="button" class="credit-cp-action-btn" onclick="event.stopPropagation(); toggleCreditClientDropdown(true)">${t('تغيير')}</button>
        <button type="button" class="credit-cp-clear-btn" onclick="event.stopPropagation(); clearCreditModalClient()" title="${t('إلغاء الاختيار')}">×</button>
      </div>
    `;
    boxEl.classList.add('has-value');
    boxEl.setAttribute('aria-expanded', 'false');
  }

  const dropEl = document.getElementById('crd_clientDropdown');
  if (dropEl) dropEl.classList.remove('is-open');

  // Refresh selected highlight in options list
  filterCreditModalClientsFromSelectState(cid);
}

function filterCreditModalClientsFromSelectState(selectedId) {
  if (typeof document === 'undefined') return;
  const query = document.getElementById('crd_clientSearch')?.value || '';
  const wilaya = document.getElementById('crd_clientWilaya')?.value || 'all';
  const matched = filterModalClients(clients || [], query, wilaya);
  const listEl = document.getElementById('crd_clientList');
  if (listEl) {
    listEl.innerHTML = renderCreditClientPickerOptionsHtml(matched, selectedId);
  }
}

export function clearCreditModalClient() {
  if (typeof document === 'undefined') return;
  const hiddenInput = document.getElementById('crd_clientId');
  if (hiddenInput) hiddenInput.value = '';
  if (S.form) {
    S.form.clientId = '';
  }
  const boxEl = document.getElementById('crd_selectedClientBox');
  if (boxEl) {
    boxEl.innerHTML = `
      <div class="credit-cp-selected-info">
        <span class="credit-cp-placeholder">${t('— ابحث واختر الزبون بالاسم أو الولاية —')}</span>
      </div>
      <div class="credit-cp-selected-acts">
        <span class="credit-cp-caret">▾</span>
      </div>
    `;
    boxEl.classList.remove('has-value');
    boxEl.setAttribute('aria-expanded', 'true');
  }
  filterCreditModalClientsFromSelectState('');
  toggleCreditClientDropdown(true);
}

export async function saveCredit(editCreditId = null) {
  const eid = editCreditId && editCreditId !== 'null' ? String(editCreditId) : null;

  if (eid === null && !hasPermission('credits.create')) {
    showToast(t('⚠️ لا تملك صلاحية تسجيل سجل كريدي جديد.'), 'error');
    return;
  }
  if (eid !== null && !hasPermission('credits.edit')) {
    showToast(t('⚠️ لا تملك صلاحية تعديل سجلات الكريدي.'), 'error');
    return;
  }
  if (!ensureOnlineForCreditMutation()) return;

  const uid = resolveTenantUid();
  if (!uid) {
    showToast(t('يرجى تسجيل الدخول بحساب سحابي صالح أولاً.'), 'error');
    return;
  }

  const existing = eid ? (S.credits || []).find(c => c && String(c.id) === eid) : null;
  if (eid && !existing) {
    showToast(t('سجل الكريدي غير موجود للتعديل.'), 'error');
    return;
  }

  const rawClientId = (gv('crd_clientId') || '').trim();
  const clientObj = findClientById(rawClientId || existing?.clientId);
  if (!clientObj && !existing) {
    showToast(t('يرجى اختيار الزبون المعني بهذا الكريدي *'), 'error');
    return;
  }

  const totalAmount = roundMoney(gv('crd_totalAmount'));
  if (totalAmount <= 0) {
    showToast(t('يرجى إدخال المبلغ الإجمالي للخدمة بشكل صحيح (> 0 دج) *'), 'error');
    return;
  }

  const serviceType = (gv('crd_serviceType') || existing?.serviceType || CREDIT_SERVICE_TYPES[0]).trim();
  const serviceDescription = (gv('crd_serviceDesc') || '').trim();
  const serviceDate = (gv('crd_serviceDate') || existing?.serviceDate || td()).trim();
  const paymentMethod = (gv('crd_method') || existing?.paymentMethod || CREDIT_METHODS[0]).trim();
  const paymentAccountRef = (gv('crd_accountRef') || '').trim();
  const dueDate = (gv('crd_dueDate') || '').trim();
  const notes = (gv('crd_notes') || '').trim();
  const statusInput = eid ? (gv('crd_status') || '').trim() : '';

  const actorName = getActorDisplayName();
  const nowIso = new Date().toISOString();

  let payments = Array.isArray(existing?.payments) ? [...existing.payments] : [];
  let paidAmount = existing ? roundMoney(existing.paidAmount) : 0;

  if (!eid) {
    const initialPaid = roundMoney(gv('crd_initialPaid'));
    if (initialPaid > totalAmount + 0.01) {
      showToast(t('الدفعة الأولى لا يمكن أن تتجاوز المبلغ الإجمالي للخدمة.'), 'error');
      return;
    }
    if (initialPaid > 0) {
      paidAmount = initialPaid;
      payments = [{
        id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        amount: initialPaid,
        date: serviceDate || getTodayYmd(),
        method: CREDIT_METHODS.includes(paymentMethod) ? paymentMethod : CREDIT_METHODS[0],
        reference: paymentAccountRef,
        note: 'دفعة أولى عند تسجيل الكريدي',
        recordedBy: actorName,
        recordedAt: nowIso
      }];
    }
  } else {
    const loggedPaid = payments.length > 0
      ? roundMoney(payments.reduce((sum, p) => sum + roundMoney(p.amount), 0))
      : roundMoney(existing.paidAmount);
    if (totalAmount < loggedPaid - 0.01) {
      showToast(t(`لا يمكن تقليص المبلغ الإجمالي إلى أقل من المبلغ المحصل فعلياً (${formatDzd(loggedPaid)}).`), 'error');
      return;
    }
    paidAmount = loggedPaid;
  }

  const remainingAmount = computeCreditRemaining(totalAmount, paidAmount);
  const nextStatus = statusInput === 'ملغى'
    ? 'ملغى'
    : computeCreditStatus(totalAmount, paidAmount);

  const normalized = normalizeCreditRecord({
    id: eid || `crd_${Date.now()}_${Math.floor(Math.random() * 900 + 100)}`,
    uid,
    clientId: Number(clientObj?.id ?? existing?.clientId ?? 0),
    clientName: clientObj?.fullName || existing?.clientName || 'زبون',
    clientCompany: clientObj?.company ?? existing?.clientCompany ?? '',
    clientPhone: clientObj?.phone ?? existing?.clientPhone ?? '',
    clientWilaya: clientObj?.wilaya ?? existing?.clientWilaya ?? '',
    serviceType,
    serviceDescription,
    serviceDate,
    totalAmount,
    paidAmount,
    remainingAmount,
    currency: 'DZD',
    paymentMethod,
    paymentAccountRef,
    dueDate,
    status: nextStatus,
    lastPaymentDate: payments.length > 0
      ? (payments.map(p => p.date).filter(Boolean).sort().pop() || existing?.lastPaymentDate || '')
      : (existing?.lastPaymentDate || ''),
    lastReminderAt: existing?.lastReminderAt || '',
    reminderCount: existing?.reminderCount || 0,
    notes,
    payments,
    createdBy: existing?.createdBy || actorName,
    updatedBy: actorName,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso
  }, clientObj);

  try {
    const saved = await saveCreditForTenant(uid, normalized);
    const nextList = eid
      ? (S.credits || []).map(x => (x && String(x.id) === eid ? saved : x))
      : [saved, ...(S.credits || [])];
    updateState({ credits: nextList });

    logActivity(
      saved.clientId || null,
      eid ? ActivityType.CREDIT_UPDATED : ActivityType.CREDIT_ADDED,
      eid
        ? `تعديل سجل كريدي: ${saved.clientName} (${formatDzd(saved.remainingAmount)} متبقي)`
        : `تسجيل كريدي جديد: ${saved.clientName} (${formatDzd(saved.totalAmount)})`,
      `الخدمة: ${saved.serviceType} (${saved.serviceDate}) | الإجمالي: ${formatDzd(saved.totalAmount)} | المدفوع: ${formatDzd(saved.paidAmount)} | المتبقي: ${formatDzd(saved.remainingAmount)} | القناة: ${saved.paymentMethod}${saved.paymentAccountRef ? ` (${saved.paymentAccountRef})` : ''}${saved.dueDate ? ` | الوعد بالسداد: ${saved.dueDate}` : ''}`,
      'online-crm',
      {
        clientName: saved.clientName,
        creditId: saved.id,
        totalAmount: saved.totalAmount,
        remainingAmount: saved.remainingAmount,
        paymentMethod: saved.paymentMethod
      }
    ).catch(console.warn);

    showToast(
      eid ? t('تم تحديث سجل الكريدي ومزامنته مع السحابة بنجاح.') : t('تم تسجيل الكريدي ومزامنته مع السحابة بنجاح.'),
      'success'
    );
    closeModal();
  } catch (err) {
    showToast(t('فشل حفظ سجل الكريدي في السحابة: ') + (err?.message || ''), 'error');
  }
}

export async function submitCreditPayment(creditId) {
  if (!hasPermission('credits.collect')) {
    showToast(t('⚠️ لا تملك صلاحية تحصيل أو تسجيل دفعات الكريدي.'), 'error');
    return;
  }
  if (!ensureOnlineForCreditMutation()) return;

  const uid = resolveTenantUid();
  if (!uid) {
    showToast(t('يرجى تسجيل الدخول بحساب سحابي صالح أولاً.'), 'error');
    return;
  }

  const target = (S.credits || []).find(c => c && String(c.id) === String(creditId));
  if (!target) {
    showToast(t('تعذر العثور على سجل الكريدي.'), 'error');
    return;
  }

  const amount = roundMoney(gv('pay_amount'));
  const date = (gv('pay_date') || td()).trim();
  const method = (gv('pay_method') || target.paymentMethod || CREDIT_METHODS[0]).trim();
  const reference = (gv('pay_ref') || '').trim();
  const note = (gv('pay_note') || '').trim();

  let applied;
  try {
    applied = applyCreditPayment(target, { amount, date, method, reference, note }, getActorDisplayName());
  } catch (validationErr) {
    showToast(t(validationErr?.message || 'بيانات الدفعة غير صالحة.'), 'error');
    return;
  }

  try {
    const saved = await saveCreditForTenant(uid, applied.credit);
    updateState({
      credits: (S.credits || []).map(x => (x && String(x.id) === String(creditId) ? saved : x))
    });

    logActivity(
      saved.clientId || null,
      ActivityType.CREDIT_PAYMENT_RECORDED,
      `تحصيل دفعة كريدي: ${saved.clientName} (+${formatDzd(applied.payment.amount)})`,
      `الخدمة: ${saved.serviceType} | القناة: ${applied.payment.method}${applied.payment.reference ? ` (${applied.payment.reference})` : ''} | المتبقي بعد الدفعة: ${formatDzd(saved.remainingAmount)} | الحالة: ${saved.status}`,
      'online-crm',
      {
        clientName: saved.clientName,
        creditId: saved.id,
        paymentId: applied.payment.id,
        amount: applied.payment.amount,
        remainingAmount: saved.remainingAmount
      }
    ).catch(console.warn);

    showToast(
      saved.remainingAmount <= 0
        ? t('تم تحصيل الدفعة وتسديد الكريدي بالكامل!')
        : t('تم تسجيل الدفعة وتحديث المتبقي في السحابة بنجاح.'),
      'success'
    );
    closeModal();
  } catch (err) {
    showToast(t('فشل تسجيل الدفعة في السحابة: ') + (err?.message || ''), 'error');
  }
}

export async function delCredit(creditId) {
  if (!hasPermission('credits.delete')) {
    showToast(t('⚠️ لا تملك صلاحية حذف سجلات الكريدي.'), 'error');
    return;
  }
  if (!ensureOnlineForCreditMutation()) return;

  const target = (S.credits || []).find(c => c && String(c.id) === String(creditId));
  if (!target) return;

  const ok = await showConfirm(
    `هل أنت متأكد من حذف سجل الكريدي الخاص بالزبون "${target.clientName}" (${target.serviceType} — المتبقي: ${formatDzd(target.remainingAmount)})؟\nهذا الإجراء نهائي ولا يمكن التراجع عنه.`,
    'تأكيد حذف سجل الكريدي'
  );
  if (!ok) return;

  const uid = resolveTenantUid();
  if (!uid) return;

  try {
    await deleteCreditForTenant(uid, creditId);
    updateState({
      credits: (S.credits || []).filter(x => x && String(x.id) !== String(creditId))
    });

    logActivity(
      target.clientId || null,
      ActivityType.CREDIT_DELETED,
      `حذف سجل كريدي: ${target.clientName} (${formatDzd(target.totalAmount)})`,
      `الخدمة: ${target.serviceType} (${target.serviceDate}) | المتبقي عند الحذف: ${formatDzd(target.remainingAmount)}`,
      'online-crm',
      { clientName: target.clientName, creditId: target.id }
    ).catch(console.warn);

    showToast(t('تم حذف سجل الكريدي نهائياً من النظام.'), 'success');
    if (S.modal === 'viewCreditPayments' || S.modal === 'editCredit' || S.modal === 'recordCreditPayment') {
      closeModal();
    } else {
      R();
    }
  } catch (err) {
    showToast(t('فشل حذف سجل الكريدي: ') + (err?.message || ''), 'error');
  }
}

export async function createCreditFollowUpTask(creditId) {
  if (!hasPermission('credits.view')) {
    showToast(t('⚠️ لا تملك صلاحية الوصول لسجلات الكريدي.'), 'error');
    return;
  }
  if (!hasPermission('tasks.create')) {
    showToast(t('⚠️ لا تملك صلاحية إنشاء مهام المتابعة.'), 'error');
    return;
  }
  if (!ensureOnlineForCreditMutation()) return;

  const uid = resolveTenantUid();
  if (!uid) return;

  const target = (S.credits || []).find(c => c && String(c.id) === String(creditId));
  if (!target) {
    showToast(t('تعذر العثور على سجل الكريدي.'), 'error');
    return;
  }

  const nowIso = new Date().toISOString();
  const remaining = computeCreditRemaining(target.totalAmount, target.paidAmount);
  const taskPayload = {
    id: `task_${Date.now()}_${Math.floor(Math.random() * 900 + 100)}`,
    uid,
    title: `متابعة تحصيل كريدي: ${target.clientName} (${formatDzd(remaining)})`,
    description: `الخدمة: ${target.serviceType} (${target.serviceDate}) | القناة: ${target.paymentMethod}${target.paymentAccountRef ? ` (${target.paymentAccountRef})` : ''} | المبلغ المتبقي: ${formatDzd(remaining)}${target.dueDate ? ` | الوعد بالسداد: ${target.dueDate}` : ''}`,
    clientId: target.clientId || null,
    clientName: target.clientName || '',
    contactId: null,
    assignedStaffId: currentStaffUser?.id || '',
    assignedStaffName: getActorDisplayName(),
    department: 'commercial',
    dueDate: target.dueDate || td(),
    priority: isCreditOverdue(target) ? 'عاجل' : 'عالية',
    status: 'مفتوحة',
    resultNote: '',
    completedAt: '',
    createdAt: nowIso,
    updatedAt: nowIso
  };

  try {
    const savedTask = await saveTaskForTenant(uid, taskPayload);
    updateState({ tasks: [savedTask, ...(S.tasks || [])] });

    const updatedCredit = {
      ...target,
      lastReminderAt: nowIso,
      reminderCount: (Number(target.reminderCount) || 0) + 1,
      updatedBy: getActorDisplayName(),
      updatedAt: nowIso
    };
    const savedCredit = await saveCreditForTenant(uid, updatedCredit);
    updateState({
      credits: (S.credits || []).map(x => (x && String(x.id) === String(creditId) ? savedCredit : x))
    });

    logActivity(
      savedTask.clientId || null,
      ActivityType.TASK_ADDED,
      `مهمة متابعة تحصيل: ${target.clientName}`,
      taskPayload.description,
      'online-crm',
      {
        clientName: target.clientName,
        taskId: savedTask.id,
        creditId: target.id,
        department: 'commercial',
        assignedStaffId: savedTask.assignedStaffId || ''
      }
    ).catch(console.warn);

    showToast(t('تم إنشاء مهمة متابعة للتحصيل وربطها بسجل الكريدي.'), 'success');
    R();
  } catch (err) {
    showToast(t('فشل إنشاء مهمة المتابعة: ') + (err?.message || ''), 'error');
  }
}

function escapeCsvCell(val) {
  let str = val === null || val === undefined ? '' : String(val);
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function exportCreditsCSV() {
  if (!hasPermission('credits.view') || !hasPermission('credits.export')) {
    showToast(t('⚠️ لا تملك صلاحية تصدير تقارير الكريدي والمستحقات.'), 'error');
    return;
  }

  const rows = filterCredits(S.credits || [], {
    clientId: S.creditClientFilter || 'all',
    statusFilter: S.creditFilter || 'all',
    methodFilter: S.creditMethodFilter || 'all',
    search: S.creditSearch || '',
    sortBy: S.creditSortBy || 'dueDate'
  });

  if (rows.length === 0) {
    showToast(t('لا توجد سجلات كريدي مطابقة للتصدير.'), 'info');
    return;
  }

  const canSeePhone = hasPermission('clients.view_sensitive');
  const headers = [
    'الزبون',
    'الشركة',
    'الهاتف',
    'الولاية',
    'نوع الخدمة',
    'وصف الخدمة',
    'تاريخ الخدمة',
    'المبلغ الإجمالي (دج)',
    'المدفوع (دج)',
    'المتبقي (دج)',
    'طريقة الدفع',
    'رقم الحساب / المرجع',
    'تاريخ الوعد بالسداد',
    'الحالة',
    'آخر دفعة',
    'عدد الدفعات',
    'ملاحظات'
  ];

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map(c => [
      c.clientName,
      c.clientCompany,
      canSeePhone ? (c.clientPhone || '') : (c.clientPhone ? '0550••••••' : ''),
      c.clientWilaya,
      c.serviceType,
      c.serviceDescription,
      c.serviceDate,
      roundMoney(c.totalAmount),
      roundMoney(c.paidAmount),
      computeCreditRemaining(c.totalAmount, c.paidAmount),
      c.paymentMethod,
      c.paymentAccountRef,
      c.dueDate || 'غير محدد',
      c.status,
      c.lastPaymentDate || '',
      Array.isArray(c.payments) ? c.payments.length : 0,
      c.notes
    ].map(escapeCsvCell).join(','))
  ];

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `progilic_credits_${td()}.csv`;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 150);

  logActivity(
    null,
    ActivityType.DATA_EXPORTED,
    `تصدير تقرير الكريدي والمستحقات (${rows.length} سجل)`,
    'تم تصدير قائمة المستحقات والديون بصيغة CSV.',
    'online-crm',
    { count: rows.length }
  ).catch(console.warn);

  showToast(t('تم تصدير جدول الكريدي بصيغة CSV بنجاح.'), 'success');
}
