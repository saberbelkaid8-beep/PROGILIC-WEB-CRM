import { S, clients, currentUser, currentStaffUser, isGerant, hasPermission, scheduleRender } from '../state/store.js';
import { _isSyncing, _lastSyncedTime, _saveError } from '../business/storage.js';
import { computeAlerts, autoDetectFeatureOpp } from '../business/intelligence.js';
import { esc } from '../utils/index.js';
import { renderLogin } from './render-login.js';
import { renderStaffLogin, renderStaffManagerModal } from './render-staff.js';
import { renderList, renderDetail, renderGlobalIntelligence, renderDashboard } from './render-views.js';
import { renderGlobalTimeline } from './render-timeline-view.js';
import { renderModal } from './render-modals.js';
import { renderAiAssistantWidget } from './ai/assistantWidget.js';
import { renderEmployeesView } from './render-employees.js';
import { renderCreditsView } from './render-credits.js';
import { renderTasksView } from './render-tasks.js';
import { computeCreditAnalytics } from '../business/creditService.js';
import { isConfirmedClientStatus, isUnconfirmedClientStatus } from '../business/clientStatus.js';
import { filterNotificationsForStaff } from '../business/notificationPolicy.js';


// DOM Morphing/Reconciliation Engine (Reuses DOM, prevents recreation, maintains inputs, selection and focus)
export function morph(dom, vdom) {
  // 1. Handle mismatched Node Types - Replace the entire subtree
  if (dom.nodeType !== vdom.nodeType) {
    if (dom.parentNode) {
      try { dom.parentNode.replaceChild(vdom.cloneNode(true), dom); } catch(e) {}
    }
    if (window.__renderAudit) window.__renderAudit.domNodesRecreated++;
    return;
  }

  // 2. Handle Text and Comment Nodes - Update textContent inline and reset cached localization key
  if (dom.nodeType === Node.TEXT_NODE || dom.nodeType === Node.COMMENT_NODE) {
    if (dom.nodeValue !== vdom.nodeValue) {
      dom.nodeValue = vdom.nodeValue;
      if (dom.__crm_orig !== undefined) delete dom.__crm_orig;
      if (window.__renderAudit) window.__renderAudit.domNodesReused++;
    }
    return;
  }

  // 3. Handle mismatched Tag Names - Replace element entirely
  if (dom.nodeName !== vdom.nodeName) {
    if (dom.parentNode) {
      try { dom.parentNode.replaceChild(vdom.cloneNode(true), dom); } catch(e) {}
    }
    if (window.__renderAudit) window.__renderAudit.domNodesRecreated++;
    return;
  }

  // Skip morphing for 3rd party managed containers
  if (dom.nodeType === Node.ELEMENT_NODE && dom.id === 'recharts-chart-container') {
    return;
  }

  // 4. Handle Element Nodes - Synchronize attributes, properties, and states
  if (dom.nodeType === Node.ELEMENT_NODE) {
    if (window.__renderAudit) window.__renderAudit.domNodesReused++;
    const isInput = dom.tagName === 'INPUT' || dom.tagName === 'TEXTAREA';
    
    // Preserve focus and text selection ranges on input fields
    let hasFocus = false;
    let selStart = 0;
    let selEnd = 0;
    if (isInput && document.activeElement === dom) {
      hasFocus = true;
      try {
        selStart = dom.selectionStart;
        selEnd = dom.selectionEnd;
      } catch (e) {}
    }

    // Sync input specific values and selection values
    if (isInput) {
      if (dom.value !== vdom.value) {
        dom.value = vdom.value;
      }
      if (dom.checked !== vdom.checked) {
        dom.checked = vdom.checked;
      }
    } else if (dom.tagName === 'SELECT') {
      if (dom.value !== vdom.value) {
        dom.value = vdom.value;
      }
    } else if (dom.tagName === 'OPTION') {
      if (dom.selected !== vdom.selected) {
        dom.selected = vdom.selected;
      }
    }

    // Sync HTML attributes
    const domAttrs = dom.attributes;
    const vdomAttrs = vdom.attributes;

    // Remove old attributes that are no longer present
    for (let i = domAttrs.length - 1; i >= 0; i--) {
      const name = domAttrs[i].name;
      if (!vdom.hasAttribute(name)) {
        dom.removeAttribute(name);
      }
    }

    // Add or update attributes
    for (let i = 0; i < vdomAttrs.length; i++) {
      const attr = vdomAttrs[i];
      if (dom.getAttribute(attr.name) !== attr.value) {
        dom.setAttribute(attr.name, attr.value);
      }
    }

    // Restore focus and precise cursor/selection coordinates
    if (hasFocus) {
      dom.focus();
      try {
        dom.setSelectionRange(selStart, selEnd);
      } catch (e) {}
    }
  }

  // 5. Morph Child Nodes Recursively using key-aware optimization (ID matching)
  const domChildren = Array.from(dom.childNodes);
  const vdomChildren = Array.from(vdom.childNodes);

  const domLen = domChildren.length;
  const vdomLen = vdomChildren.length;

  let dIdx = 0;
  let vIdx = 0;

  while (dIdx < domLen || vIdx < vdomLen) {
    const dChild = domChildren[dIdx];
    const vChild = vdomChildren[vIdx];

    if (!dChild && vChild) {
      // Append extra new children
      dom.appendChild(vChild.cloneNode(true));
      if (window.__renderAudit) window.__renderAudit.domNodesRecreated++;
      vIdx++;
    } else if (dChild && !vChild) {
      // Remove excess old children
      try { dom.removeChild(dChild); } catch(e) {}
      dIdx++;
    } else {
      // Both children exist, check for unique 'id' attributes to optimize updates
      const dId = dChild.nodeType === Node.ELEMENT_NODE ? dChild.getAttribute('id') : null;
      const vId = vChild.nodeType === Node.ELEMENT_NODE ? vChild.getAttribute('id') : null;

      if (dId && vId && dId !== vId) {
        // Look ahead in the remaining live children to find the matching element
        let matchedIdx = -1;
        for (let j = dIdx + 1; j < domLen; j++) {
          const sib = domChildren[j];
          if (sib.nodeType === Node.ELEMENT_NODE && sib.getAttribute('id') === vId) {
            matchedIdx = j;
            break;
          }
        }

        if (matchedIdx !== -1) {
          // Found matching sibling: bring it forward and morph it recursively
          const sibNode = domChildren[matchedIdx];
          try { dom.insertBefore(sibNode, dChild); } catch(e) {}
          morph(sibNode, vChild);
          
          // Re-index remaining array to reflect DOM insertion
          domChildren.splice(matchedIdx, 1);
          domChildren.splice(dIdx, 0, sibNode);
          dIdx++;
          vIdx++;
        } else {
          // No match found: replace the current DOM node with a clone of the vDOM node
          try { dom.replaceChild(vChild.cloneNode(true), dChild); } catch(e) {}
          if (window.__renderAudit) window.__renderAudit.domNodesRecreated++;
          dIdx++;
          vIdx++;
        }
      } else {
        // ID matching or both lack IDs: morph in-place recursively
        morph(dChild, vChild);
        dIdx++;
        vIdx++;
      }
    }
  }
}

// Synchronous Drawing/Rendering Operation
function performRender() { try {
  const app = document.getElementById('app');
  if (!app) return;
  const direction = (S.lang || 'ar') === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.lang = S.lang || 'ar';
  document.documentElement.dir = direction;
  document.body.dir = direction;

  // Dark Mode Configuration safely (Dark Glassmorphism ON by default)
  let isDark = true;
  try {
    const stored = localStorage.getItem('crm_dark');
    isDark = stored === null ? true : stored === '1';
  } catch (e) {
    console.warn("localStorage read blocked for dark mode config:", e);
  }

  if (isDark) {
    document.body.classList.add('dark');
  } else {
    document.body.classList.remove('dark');
  }

  // Floating Action Button Responsive State Sync (Respects clients.create permission)
  const fab = document.querySelector(".fab");
  if (fab) {
    fab.style.display = currentUser && S.view === "list" && hasPermission('clients.create') ? 'flex' : 'none';
  }

  // Login View Router - Direct clean HTML render to avoid morph collision with desktop UI
  if (!currentUser) {
    app.innerHTML = renderLogin();
    localizeRenderedDom(app);
    return;
  }

  // Verification Pending View Router
  if (currentUser && !currentUser.emailVerified) {
    window.loginMode = 'verificationPending';
    app.innerHTML = renderLogin();
    localizeRenderedDom(app);
    return;
  }

  // Users Login Portal Router (Shows users login page after Gmail login until a user logs in)
  if (currentUser && (!currentStaffUser || S.showStaffPortal)) {
    let modalHTML = '';
    if (S.modal) {
      modalHTML = renderModal();
    }
    app.innerHTML = renderStaffLogin() + modalHTML + renderStaffManagerModal();
    localizeRenderedDom(app);
    return;
  }
  
  const alerts = computeAlerts();
  try { (clients || []).filter(Boolean).forEach(c => autoDetectFeatureOpp(c.issues || [])); } catch(e) { console.error("Error in autoDetectFeatureOpp:", e); }

  let modalHTML = '';
  if (S.modal) {
    modalHTML = renderModal();
  }

  // Build the complete next UI frame with real-time permission enforcement
  const canViewDash = hasPermission('dashboard.view') || hasPermission('reports.view') || hasPermission('reports.weekly');
  const canViewClients = hasPermission('clients.view');
  const canViewTimeline = hasPermission('timeline.view');
  const canViewCredits = hasPermission('credits.view');
  const canViewTasks = hasPermission('tasks.view');
  const canViewEmployees = isGerant() || hasPermission('users.view') || hasPermission('departments.view') || hasPermission('permissions.view');
  const fallbackTarget = canViewDash
    ? `setView('dashboard')`
    : (canViewClients ? `setView('list')` : (canViewCredits ? `setView('credits')` : (canViewTasks ? `setView('tasks')` : (canViewTimeline ? `setView('global-timeline')` : ''))));
  const renderLockedView = (msg) => `
    <div class="dashboard-root">
      <div class="card" style="max-width:560px;margin:40px auto;padding:28px;text-align:center;gap:12px">
        <div style="display:flex;justify-content:center;color:var(--wt)">${hIc('shieldCheck', 28, 1.9)}</div>
        <h2 style="margin:0;color:var(--t1)">${t('صلاحية مقيدة')}</h2>
        <p style="margin:0;color:var(--t2);font-size:13.5px">${t(msg)}</p>
        ${fallbackTarget ? `<div style="display:flex;justify-content:center;margin-top:8px"><button class="btn btn-primary btn-sm" onclick="${fallbackTarget}">${t('الانتقال للصفحة المتاحة')}</button></div>` : ''}
      </div>
    </div>
  `;

  let pageContent = '';
  try {
    if (S.view === 'dashboard') {
      pageContent = canViewDash ? renderDashboard() : renderLockedView('⚠️ لا تملك صلاحية عرض لوحة القيادة.');
    } else if (S.view === 'list') {
      pageContent = canViewClients ? renderList() : renderLockedView('⚠️ لا تملك صلاحية عرض قائمة العملاء.');
    } else if (S.view === 'credits') {
      pageContent = canViewCredits ? renderCreditsView() : renderLockedView('⚠️ لا تملك صلاحية الوصول إلى إدارة الكريدي والمستحقات.');
    } else if (S.view === 'tasks') {
      pageContent = canViewTasks ? renderTasksView() : renderLockedView('⚠️ لا تملك صلاحية عرض المهام والمتابعات.');
    } else if (S.view === 'global-timeline' || S.view === 'timeline') {
      pageContent = canViewTimeline ? renderGlobalTimeline() : renderLockedView('⚠️ لا تملك صلاحية عرض المخطط الزمني العام.');
    } else if (S.view === 'employees') {
      pageContent = canViewEmployees ? renderEmployeesView() : renderLockedView('⚠️ هذه الصفحة مخصصة لإدارة الموظفين والأقسام.');
    } else {
      pageContent = canViewClients ? renderDetail() : renderLockedView('⚠️ لا تملك صلاحية عرض ملفات العملاء.');
    }
  } catch (viewError) {
    console.error("View rendering error boundary caught:", viewError);
    pageContent = `
      <div class="dashboard-root">
        <div class="card" style="max-width:620px;margin:32px auto;text-align:center;gap:12px">
          <h2 style="color:var(--bad-t)">${S.lang === 'fr' ? 'Erreur d’affichage' : S.lang === 'en' ? 'Display Error' : 'خطأ في عرض الصفحة'}</h2>
          <p style="color:var(--muted);font-size:13px">${S.lang === 'fr' ? 'Impossible de charger la vue demandée.' : S.lang === 'en' ? 'Unable to render the requested view.' : 'تعذر تحميل الواجهة المطلوبة بسبب خطأ غير متوقع.'}</p>
          <div style="display:flex;justify-content:center">
            <button class="db-btn" onclick="S.view='dashboard'; if(window.R) window.R();">${S.lang === 'fr' ? 'Retour au tableau de bord' : S.lang === 'en' ? 'Back to Dashboard' : 'العودة للوحة القيادة'}</button>
          </div>
        </div>
      </div>
    `;
  }

  const isBrowserOffline = !S.isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false) || S.connectionState === 'offline';
  const isQuotaBlocked = Boolean(S.quotaExceeded || S.connectionState === 'quota-exceeded' || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded));
  const pendingCount = Number(S.pendingSyncCount || (Array.isArray(S.syncQueue) ? S.syncQueue.length : 0) || 0);
  const offlineWarningBanner = isBrowserOffline ? `
    <div id="offline-warning-banner" style="background:rgba(180,83,9,0.96); backdrop-filter:blur(12px); color:#ffffff; padding:10px 16px; font-weight:700; font-size:12.5px; text-align:center; display:flex; align-items:center; justify-content:center; gap:8px; flex-wrap:wrap; border-bottom:1px solid rgba(255,255,255,0.2); position:sticky; top:0; z-index:9999;">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
      <span>${S.lang === 'fr' ? 'Hors ligne : vos modifications sont enregistrées localement et seront synchronisées automatiquement avec Firestore dès le retour de la connexion' : S.lang === 'en' ? 'Offline mode: your changes are saved locally and will automatically sync to Firestore once reconnected' : 'أنت غير متصل بالإنترنت: يتم حفظ تعديلاتك محلياً وستُزامن تلقائياً مع Firestore فور عودة الاتصال'}${pendingCount > 0 ? ` · <span class="num">${pendingCount}</span> ${S.lang === 'fr' ? 'en attente' : S.lang === 'en' ? 'pending' : 'تعديل معلق'}` : ''}</span>
    </div>
  ` : '';

  const quotaWarningBanner = (!isBrowserOffline && isQuotaBlocked) ? `
    <div style="background:rgba(217,119,6,0.94); backdrop-filter:blur(12px); color:#ffffff; padding:10px 16px; font-weight:700; font-size:12.5px; text-align:center; display:flex; align-items:center; justify-content:center; gap:10px; flex-wrap:wrap; border-bottom:1px solid rgba(255,255,255,0.25); position:sticky; top:0; z-index:9998;">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
      <span>${S.lang === 'fr' ? 'Quota Firestore atteint : synchronisation temps réel et écritures suspendues (affichage des dernières données confirmées).' : S.lang === 'en' ? 'Firestore quota exceeded: real-time listeners and writes paused (showing last confirmed state, may be stale).' : 'تنبيه حماية الحصة: تم تجاوز حد القراءات اليومي لـ Firestore — تم إيقاف المزامنة التلقائية والتعديلات مؤقتاً، مع الاحتفاظ بآخر بيانات مؤكدة (قد تكون قديمة).'}</span>
      <button class="btn btn-xs" style="background:#ffffff;color:#92400e;border:none;font-weight:800;padding:4px 10px;border-radius:8px;cursor:pointer;" onclick="reconnectRealtimeSync()">${t('إعادة الاتصال والمزامنة')}</button>
    </div>
  ` : '';

  const pendingSyncBanner = (!isBrowserOffline && !isQuotaBlocked && pendingCount > 0 && S.view !== 'list') ? `
    <div id="pending-sync-banner" style="background:rgba(37,99,235,0.94); backdrop-filter:blur(10px); color:#ffffff; padding:8px 16px; font-weight:700; font-size:12px; text-align:center; display:flex; align-items:center; justify-content:center; gap:10px; flex-wrap:wrap; border-bottom:1px solid rgba(255,255,255,0.2); position:sticky; top:0; z-index:9997;">
      <span>${t('يوجد')} <span class="num">${pendingCount}</span> ${t('تعديل معلق بانتظار إتمام المزامنة التلقائية')}</span>
      <button class="btn btn-xs" style="background:#ffffff;color:#1d4ed8;border:none;font-weight:800;padding:3px 10px;border-radius:8px;cursor:pointer;" onclick="flushSyncQueue()">${t('مزامنة المعلق الآن')}</button>
    </div>
  ` : '';

  const isReconnecting = !isBrowserOffline && !isQuotaBlocked && (S.connectionState === 'reconnecting' || S.connectionState === 'connecting');
  const staleWarningBanner = (!isBrowserOffline && !isQuotaBlocked && (isReconnecting || S.dataIsStale || S.clientsFromCache)) ? `
    <div style="background:${isReconnecting ? 'rgba(59,130,246,0.16)' : 'rgba(245,158,11,0.2)'}; backdrop-filter:blur(10px); color:${isReconnecting ? 'var(--bt, #60a5fa)' : 'var(--wt, #fbbf24)'}; padding:7px 14px; font-weight:600; font-size:12px; text-align:center; display:flex; align-items:center; justify-content:center; gap:10px; flex-wrap:wrap; border-bottom:1px solid ${isReconnecting ? 'rgba(59,130,246,0.28)' : 'rgba(245,158,11,0.3)'};">
      <span>${isReconnecting ? t('جاري إعادة المزامنة التلقائية مع السحابة...') : t('عرض مؤقت من الذاكرة المحلية — في انتظار تأكيد الخادم للتحديث اللحظي.')}</span>
      ${(S.connectionState === 'error' || _saveError) ? `<button class="btn btn-xs" style="background:rgba(255,255,255,0.14);color:inherit;border:1px solid currentColor;font-weight:700;padding:2px 9px;border-radius:7px;cursor:pointer;" onclick="reconnectRealtimeSync()">${t('إعادة الاتصال')}</button>` : ''}
    </div>
  ` : '';

  const nextHTML = `
    <div class="crm-shell ${S.sidebarCollapsed ? 'is-collapsed' : ''} ${S.sidebarMobileOpen ? 'is-mobile-open' : ''}">
      ${renderSidebar(safeClientsCount())}
      <div class="crm-sb-backdrop" onclick="toggleSidebar(false)" aria-hidden="true"></div>
      <div class="crm-main">
        ${offlineWarningBanner}
        ${quotaWarningBanner}
        ${pendingSyncBanner}
        ${staleWarningBanner}
        ${renderHdr(alerts.length, isDark)}
        <main class="crm-content">
          ${S.view === 'list' && canViewClients ? renderAlertBanner(alerts) : ''}
          ${pageContent}
          ${S.view === 'list' && canViewClients ? renderStorageBar() : ''}
        </main>
      </div>
    </div>
    ${modalHTML}
    ${renderStaffManagerModal()}
    ${S.gi && hasPermission('analytics.view') ? renderGlobalIntelligence() : ''}
    ${(hasPermission('analytics.view_insights') || hasPermission('ai.execute_actions')) ? renderAiAssistantWidget() : ''}
  `;

  // Parse HTML safely without triggering image loads or inline scripts
  const doc = new DOMParser().parseFromString(nextHTML, 'text/html');
  const tempWrapper = document.createElement('div');
  tempWrapper.id = app.id;
  tempWrapper.className = app.className;
  while (doc.body.firstChild) {
    tempWrapper.appendChild(doc.body.firstChild);
  }
  localizeRenderedDom(tempWrapper, { queueOnline: false });

  // Perform surgical DOM updates using Morphing Reconciliation with graceful fallback
  try {
    morph(app, tempWrapper);
  } catch (morphErr) {
    console.warn("DOM Morph notice, falling back to innerHTML:", morphErr);
    app.innerHTML = tempWrapper.innerHTML;
  }
  if ((S.lang || 'ar') !== 'ar') {
    scheduleOnlineTranslationSweep(app);
  }
} catch(e) {
  console.error("performRender recovery caught:", e);
  const appEl = document.getElementById("app");
  if (appEl) {
    if (!currentUser) {
      appEl.innerHTML = renderLogin();
    } else {
      appEl.innerHTML = `
        <div class="dashboard-root">
          <div class="card" style="padding:2rem; max-width:640px; margin:2rem auto; border-color:rgba(255,69,58,0.35); text-align:center; gap:12px">
            <h2 style="color:var(--bad-t); margin-top:0">${t('خطأ في معالجة واجهة التطبيق')}</h2>
            <p style="color:var(--t2); font-size:14px">${t('تم تحديث واجهة المستخدم. يمكنك العودة للقائمة الرئيسية أو إعادة المحاولة.')}</p>
            <div style="display:flex; justify-content:center; gap:10px; margin-top:0.5rem">
              <button class="btn btn-primary" onclick="if(window.S) window.S.view='list'; if(window.R) window.R();">${t('العودة للواجهة الرئيسية')}</button>
              <button class="btn btn-outline" onclick="window.location.reload();">${t('إعادة تحميل الصفحة')}</button>
            </div>
          </div>
        </div>
      `;
    }
    localizeRenderedDom(appEl);
  }
} }

// Master Render Function - Automatically debounces and schedules on microtask queue
export function R() {
  if (window.__isProcessingMicrotasks) {
    performRender();
  } else {
    scheduleRender();
  }
}

import { t, toggleLanguage, setLanguage, localizeRenderedDom, scheduleOnlineTranslationSweep } from '../utils/i18n.js';

const HDR_SVG = {
  brandLayers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  dash: '<rect width="7" height="9" x="3" y="3" rx="1.5"/><rect width="7" height="5" x="14" y="3" rx="1.5"/><rect width="7" height="9" x="14" y="12" rx="1.5"/><rect width="7" height="5" x="3" y="16" rx="1.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  timeline: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  departments: '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/>',
  weeklyReport: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 18v-2"/><path d="M12 18v-4"/><path d="M16 18v-6"/>',
  sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/>',
  shieldCheck: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  panelLeftClose: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',
  panelLeftOpen: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/>',
  switchUser: '<path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  warn: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
  menu: '<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'
};

const hIc = (name, size = 16, sw = 1.85) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HDR_SVG[name] || ''}</svg>`;

function safeClientsCount() {
  return (clients || []).filter(Boolean).length;
}

function getActiveViewTitle() {
  if (S.view === 'dashboard') return t('لوحة القيادة');
  if (S.view === 'list') return t('العملاء');
  if (S.view === 'credits') return t('الكريدي والمستحقات');
  if (S.view === 'tasks') return t('المهام والمتابعات');
  if (S.view === 'global-timeline' || S.view === 'timeline') return t('المخطط الزمني العام');
  if (S.view === 'employees') return t('الموظفون والأقسام');
  return t('ملف العميل');
}

const PROGILIC_LOGO_SRC = '/assets/aistudio/progilic-logo-p.png';

// Helper to render Official Always-Left CRM Navigation Sidebar
function renderSidebar(totalClientsCount = 0) {
  const activeUserLabel = currentStaffUser ? esc(currentStaffUser.name) : (currentUser ? esc(currentUser.email) : '');
  const activeRoleLabel = currentStaffUser
    ? esc(currentStaffUser.position || currentStaffUser.role || t('موظف'))
    : t('المدير العام');
  const userInitials = (activeUserLabel || 'P').trim().slice(0, 2).toUpperCase();
  const collapseIcon = S.sidebarCollapsed
    ? hIc('panelLeftOpen', 16, 1.9)
    : hIc('panelLeftClose', 16, 1.9);

  const canViewDash = hasPermission('dashboard.view') || hasPermission('reports.view') || hasPermission('reports.weekly');
  const canViewClients = hasPermission('clients.view');
  const canViewCredits = hasPermission('credits.view');
  const creditSummary = canViewCredits ? computeCreditAnalytics(S.credits || []) : null;
  const canManagePermissions = isGerant() || hasPermission('permissions.view') || hasPermission('permissions.assign') || hasPermission('permissions.revoke');
  const brandClick = canViewDash ? `onclick="setView('dashboard')"` : (canViewClients ? `onclick="setView('list')"` : '');

  return `<aside class="crm-sidebar" aria-label="${t('القائمة الرئيسية')}">
    <div class="crm-sb-head">
      <div class="hdr-brand" ${brandClick} title="${t('الرئيسية')}">
        <div class="hdr-brand-mark"><img src="${PROGILIC_LOGO_SRC}" alt="PROGILIC" class="crm-brand-logo-img" /></div>
        <div class="logo crm-sb-brand-text">PROGI<em>LIC</em></div>
      </div>
      <button
        type="button"
        class="crm-sb-collapse-btn"
        onclick="toggleSidebarCollapse()"
        title="${S.sidebarCollapsed ? t('توسيع القائمة') : t('طي القائمة')}"
        aria-label="${S.sidebarCollapsed ? t('توسيع القائمة') : t('طي القائمة')}"
      >
        ${collapseIcon}
      </button>
      <button
        type="button"
        class="crm-sb-close-btn"
        onclick="toggleSidebar(false)"
        title="${t('إغلاق القائمة')}"
        aria-label="${t('إغلاق القائمة')}"
      >
        ${hIc('x', 16, 2)}
      </button>
    </div>

    <div class="crm-sb-scroll">
      <div class="crm-sb-section">
        <div class="crm-sb-label">${t('القائمة الرئيسية')}</div>
        <nav class="crm-sb-nav" aria-label="${t('التنقل')}">
          ${canViewDash ? `
            <button
              type="button"
              class="crm-sb-btn ${S.view === 'dashboard' ? 'on' : ''}"
              onclick="setView('dashboard')"
              title="${t('لوحة القيادة')}"
            >
              <span class="crm-sb-ico">${hIc('dash', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('لوحة القيادة')}</span>
            </button>
          ` : ''}

          ${canViewClients ? `
            <button
              type="button"
              class="crm-sb-btn ${S.view === 'list' || S.view === 'detail' ? 'on' : ''}"
              onclick="setView('list')"
              title="${t('العملاء')}"
            >
              <span class="crm-sb-ico">${hIc('users', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('العملاء')}</span>
              <span class="crm-sb-count num">${totalClientsCount}</span>
            </button>
          ` : ''}

          ${canViewCredits ? `
            <button
              type="button"
              class="crm-sb-btn ${S.view === 'credits' ? 'on' : ''}"
              onclick="setView('credits')"
              title="${t('الكريدي والمستحقات')}"
            >
              <span class="crm-sb-ico">${hIc('wallet', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('الكريدي والمستحقات')}</span>
              ${creditSummary && creditSummary.openCount > 0 ? `<span class="crm-sb-count num${creditSummary.overdueCount > 0 ? ' urgent' : ''}">${creditSummary.openCount}</span>` : ''}
            </button>
          ` : ''}

          ${hasPermission('tasks.view') ? `
            <button
              type="button"
              class="crm-sb-btn ${S.view === 'tasks' ? 'on' : ''}"
              onclick="setView('tasks')"
              title="${t('المهام والمتابعات')}"
            >
              <span class="crm-sb-ico">${hIc('shieldCheck', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('المهام والمتابعات')}</span>
            </button>
          ` : ''}

          ${hasPermission('timeline.view') ? `
            <button
              type="button"
              class="crm-sb-btn ${S.view === 'global-timeline' || S.view === 'timeline' ? 'on' : ''}"
              onclick="setView('global-timeline')"
              title="${t('المخطط الزمني العام')}"
            >
              <span class="crm-sb-ico">${hIc('timeline', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('المخطط الزمني العام')}</span>
            </button>
          ` : ''}
        </nav>
      </div>

      <div class="crm-sb-section">
        <div class="crm-sb-label">${t('التقارير والأدوات')}</div>
        <nav class="crm-sb-nav" aria-label="${t('التقارير والأدوات')}">
          ${hasPermission('reports.weekly') || hasPermission('reports.view') ? `
            <button
              type="button"
              class="crm-sb-btn"
              onclick="openWeeklyReportFromSidebar()"
              title="${t('التقرير الأسبوعي')}"
            >
              <span class="crm-sb-ico">${hIc('weeklyReport', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('التقرير الأسبوعي')}</span>
            </button>
          ` : ''}

          ${hasPermission('analytics.view') ? `
            <button
              type="button"
              class="crm-sb-btn ${S.gi ? 'on' : ''}"
              onclick="S.gi=!S.gi; S.sidebarMobileOpen=false; R()"
              title="${t('لوحة الذكاء العالمي')}"
            >
              <span class="crm-sb-ico">${hIc('sparkles', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('لوحة الذكاء العالمي')}</span>
            </button>
          ` : ''}

          ${canManagePermissions ? `
            <button
              type="button"
              class="crm-sb-btn"
              onclick="toggleStaffManagerModal(true); toggleSidebar(false)"
              title="${t('إدارة الصلاحيات')}"
            >
              <span class="crm-sb-ico">${hIc('shieldCheck', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('إدارة الصلاحيات')}</span>
            </button>
          ` : ''}

          ${hasPermission('backup.view') ? `
            <button
              type="button"
              class="crm-sb-btn"
              onclick="openModal('backupManager'); toggleSidebar(false)"
              title="${t('النسخ الاحتياطية')}"
            >
              <span class="crm-sb-ico">${hIc('db', 17, 1.9)}</span>
              <span class="crm-sb-txt">${t('النسخ الاحتياطية')}</span>
            </button>
          ` : ''}
        </nav>
      </div>
    </div>

    <div class="crm-sb-footer">
      <div class="crm-sb-user" title="${activeUserLabel}">
        <div class="crm-sb-avatar">${userInitials}</div>
        <div class="crm-sb-user-info">
          <div class="crm-sb-user-name">${activeUserLabel}</div>
          <div class="crm-sb-user-role">${activeRoleLabel}</div>
        </div>
      </div>
      <div class="crm-sb-footer-acts">
        <button type="button" class="crm-sb-foot-btn" onclick="logoutStaff()" title="${t('تبديل المستخدم')}">
          ${hIc('switchUser', 14, 1.9)}
          <span>${t('تبديل المستخدم')}</span>
        </button>
        <button type="button" class="crm-sb-foot-btn danger" onclick="logout()" title="${t('تسجيل الخروج')}">
          ${hIc('logout', 14, 1.9)}
          <span>${t('تسجيل الخروج')}</span>
        </button>
      </div>
    </div>
  </aside>`;
}

// Helper to render Top Utility Bar (Breadcrumbs + Actions)
function renderHdr(alertCount, isDark) {
  const safeClients = (clients || []).filter(Boolean);
  const confirmedCount = safeClients.filter(c => isConfirmedClientStatus(c.status)).length;
  const unconfirmedCount = safeClients.filter(c => isUnconfirmedClientStatus(c.status)).length;
  const viewTitle = getActiveViewTitle();

  const canEditSettings = hasPermission('settings.edit');
  const canViewDash = hasPermission('dashboard.view') || hasPermission('reports.view') || hasPermission('reports.weekly');

  return `<header class="hdr">
    <div class="hdr-start">
      <button
        type="button"
        class="crm-sb-mobile-btn"
        onclick="toggleSidebar(true)"
        title="${t('فتح القائمة')}"
        aria-label="${t('فتح القائمة')}"
      >
        ${hIc('menu', 18, 2)}
      </button>

      <div class="hdr-breadcrumb">
        <span class="hdr-crumb-root" ${canViewDash ? `onclick="setView('dashboard')"` : ''}>PROGILIC</span>
        <span class="hdr-crumb-sep" aria-hidden="true">/</span>
        <span class="hdr-crumb-cur">${esc(viewTitle)}</span>
      </div>

      <span class="hdr-count-meta num">${confirmedCount} ${t('مؤكد')} · ${unconfirmedCount} ${t('غير مؤكد')} · ${safeClients.length}</span>
    </div>

    <div class="hdr-right">
      <!-- 3-Way Language Selector -->
      <div class="hdr-lang language-toggle" id="lang-toggle" role="group" aria-label="${t('تغيير اللغة')}">
        <button class="hdr-lang-btn ${S.lang === 'ar' ? 'on' : ''}" ${canEditSettings ? `onclick="setLanguage('ar')"` : 'disabled style="opacity:0.45;cursor:not-allowed"'} title="${canEditSettings ? t('اللغة العربية') : t('⚠️ لا تملك صلاحية تعديل الإعدادات.')}">${t('العربية')}</button>
        <button class="hdr-lang-btn ${S.lang === 'fr' ? 'on' : ''}" ${canEditSettings ? `onclick="setLanguage('fr')"` : 'disabled style="opacity:0.45;cursor:not-allowed"'} title="${canEditSettings ? 'Français' : t('⚠️ لا تملك صلاحية تعديل الإعدادات.')}">FR</button>
        <button class="hdr-lang-btn ${S.lang === 'en' ? 'on' : ''}" ${canEditSettings ? `onclick="setLanguage('en')"` : 'disabled style="opacity:0.45;cursor:not-allowed"'} title="${canEditSettings ? 'English' : t('⚠️ لا تملك صلاحية تعديل الإعدادات.')}">EN</button>
      </div>

      <button class="dm-btn" title="${canEditSettings ? t('الوضع الليلي') : t('⚠️ لا تملك صلاحية تعديل الإعدادات.')}" ${canEditSettings ? 'onclick="toggleDark()"' : 'disabled style="opacity:0.45;cursor:not-allowed"'} id="dmBtn">
        ${isDark ? hIc('sun', 16, 1.9) : hIc('moon', 16, 1.9)}
      </button>
      ${(() => {
        const visibleNotifs = filterNotificationsForStaff(S.notifications || [], currentStaffUser || null);
        const unreadNotifs = visibleNotifs.filter((n) => !n.isRead).length;
        const hasAnalyticsAlerts = alertCount > 0 && hasPermission('analytics.view');
        const totalBadge = unreadNotifs > 0 ? unreadNotifs : (hasAnalyticsAlerts ? alertCount : 0);
        const badgeTitle = unreadNotifs > 0
          ? t(`${unreadNotifs} إشعار غير مقروء — فتح مركز الإشعارات`)
          : (hasAnalyticsAlerts ? t(`${alertCount} تنبيه نشط — فتح مركز الإشعارات`) : t('مركز الإشعارات وإعدادات التنبيه الفوري'));
        return `
          <button class="bell-btn" title="${esc(badgeTitle)}" onclick="openNotificationCenter()" aria-label="${esc(badgeTitle)}">
            ${hIc('bell', 16, 1.9)}
            ${unreadNotifs > 0
              ? `<span class="bell-count num">${unreadNotifs > 99 ? '99+' : unreadNotifs}</span>`
              : (totalBadge > 0 ? '<span class="bell-dot"></span>' : '')}
          </button>
        `;
      })()}
      ${hasPermission('clients.create') ? `
        <button class="btn btn-primary btn-sm hdr-add-btn" onclick="openModal('addClient')">
          ${hIc('userPlus', 15, 2)} <span>${t('إضافة عميل')}</span>
        </button>
      ` : ''}
    </div>
  </header>`;
}

// Helper to render Alerts Banner
function renderAlertBanner(alerts) {
  if (!alerts || alerts.length === 0) return '';
  if (!hasPermission('clients.view') && !hasPermission('analytics.view')) return '';
  const canOpenClient = hasPermission('clients.view');
  const top = alerts.slice(0, 3);
  const arr = S.lang === 'ar' ? '←' : '→';
  return `<div class="alert-banner-wrap">
    ${top.map(a => `<div class="abanner ${a.level}" ${canOpenClient ? `onclick="selClient(${a.cid})"` : ''}>
      <span class="ab-icon">${hIc('warn', 15)}</span>
      <div class="ab-body"><div class="ab-title">${esc(t(a.msg))}</div><div class="ab-sub">${esc(t(a.sub))}</div></div>
      ${canOpenClient ? `<span class="ab-arr">${arr}</span>` : ''}
    </div>`).join('')}
    ${alerts.length > 3 ? `<div class="more-alerts num">+ ${alerts.length - 3} ${S.lang === 'fr' ? 'autres alertes...' : S.lang === 'en' ? 'more alerts...' : 'تنبيهات أخرى...'}</div>` : ''}
  </div>`;
}

// Helper to render Storage & Sync Status Bar
function renderStorageBar() {
  const isBrowserOffline = !S.isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false) || S.connectionState === 'offline';
  const isQuotaBlocked = Boolean(S.quotaExceeded || S.connectionState === 'quota-exceeded' || (typeof globalThis !== 'undefined' && globalThis.__progilicFirestoreQuotaExceeded));
  const isMutating = Boolean(S.isMutating || _isSyncing);
  const pendingCount = Number(S.pendingSyncCount || (Array.isArray(S.syncQueue) ? S.syncQueue.length : 0) || 0);
  const isStaleOrCached = Boolean(S.dataIsStale || S.clientsFromCache || !S.hasConfirmedServerSync || _saveError || pendingCount > 0);
  const locale = S.lang === 'fr' ? 'fr-FR' : (S.lang === 'en' ? 'en-US' : 'ar-DZ');
  
  let statusHTML = '';
  if (isBrowserOffline) {
    statusHTML = `
      <span style="color:var(--wt); font-weight:700; display:inline-flex; align-items:center; gap:7px; flex-wrap:wrap;">
        ${hIc('warn', 15)}
        <span>${t('غير متصل — يتم حفظ التعديلات محلياً وستُزامن تلقائياً فور عودة الاتصال')}${pendingCount > 0 ? ` · <span class="num">${pendingCount}</span> ${t('تعديل معلق')}` : ''}</span>
      </span>
    `;
  } else if (isQuotaBlocked) {
    statusHTML = `
      <span style="color:var(--wt); font-weight:700; display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
        ${hIc('warn', 15)}
        <span>${t('تم تجاوز حصة Firestore — المزامنة التلقائية موقوفة (عرض آخر بيانات مؤكدة)')}</span>
        <button class="btn btn-xs btn-primary" onclick="reconnectRealtimeSync()">${t('إعادة الاتصال والمزامنة')}</button>
      </span>
    `;
  } else if (isMutating) {
    statusHTML = `
      <span style="color:var(--bt); font-weight:600; display:inline-flex; align-items:center; gap:7px;">
        ${hIc('cloud', 15)}
        <span>${t('جاري الحفظ والمزامنة الفورية على خادم Firestore...')}</span>
      </span>
    `;
  } else if (pendingCount > 0) {
    statusHTML = `
      <span style="color:var(--wt); font-weight:600; display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
        ${hIc('warn', 15)}
        <span>${t('يوجد')} <span class="num">${pendingCount}</span> ${t('تعديل معلق بانتظار إتمام المزامنة')}</span>
        <button class="btn btn-xs btn-primary" onclick="flushSyncQueue()">${t('مزامنة المعلق الآن')}</button>
      </span>
    `;
  } else if (S.connectionState === 'reconnecting' || S.connectionState === 'connecting') {
    statusHTML = `
      <span style="color:var(--bt); font-weight:600; display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
        ${hIc('cloud', 15)}
        <span>${t('جاري إعادة المزامنة التلقائية مع السحابة...')}</span>
      </span>
    `;
  } else if (isStaleOrCached) {
    statusHTML = `
      <span style="color:var(--wt); font-weight:600; display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
        ${hIc('warn', 15)}
        <span>${t('بيانات مؤقتة — في انتظار تأكيد الخادم للمزامنة الحية')}</span>
        ${_saveError || S.connectionState === 'error' ? `<button class="btn btn-xs btn-outline" onclick="reconnectRealtimeSync()">${t('إعادة الاتصال')}</button>` : ''}
      </span>
    `;
  } else {
    statusHTML = `
      <span style="color:var(--gt); font-weight:600; display:inline-flex; align-items:center; gap:7px;">
        ${hIc('cloud', 15)}
        <span>${t('متصل بالسحابة أونلاين')} (${t('مزامنة فورية تلقائية مفعّلة')})${_lastSyncedTime ? ` · <span class="num">${_lastSyncedTime.toLocaleTimeString(locale)}</span>` : ''}</span>
      </span>
    `;
  }

  return `<div class="sync-bar-wrap">
    <div class="sync-bar-card">
      <div id="sync-status-container" style="display:flex;align-items:center;font-size:12px;">
        ${statusHTML}
      </div>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
        ${hasPermission('backup.view') ? `<button class="btn btn-outline btn-xs" onclick="openModal('backupManager')" title="${t('إدارة النسخ الاحتياطية')}">${hIc('db', 13)} <span>${t('النسخ الاحتياطية')}</span></button>` : ''}
        ${isGerant() || hasPermission('system.purge') ? `<button class="btn btn-danger-soft btn-xs" onclick="openDbPurgeModal()" title="${t('تصفية/محو البيانات')}">${hIc('trash', 13)} <span>${t('تصفية/محو البيانات')}</span></button>` : ''}
        ${hasPermission('clients.export') ? `<button class="btn btn-outline btn-xs" onclick="exportToCSV()" title="${t('تصدير CSV')}">${hIc('download', 13)} <span>${t('تصدير CSV')}</span></button>` : ''}
        ${isGerant() || hasPermission('data.import') || hasPermission('backup.restore') ? `
          <label class="btn btn-outline btn-xs" title="${t('استيراد ملف JSON أو DUM')}" style="cursor:pointer;margin:0">
            ${hIc('upload', 13)} <span>${t('استيراد (.json / .dum)')}</span>
            <input type="file" accept=".json,.dum,.dump,.txt,.csv" style="display:none" onchange="importData(this.files[0]);this.value=''">
          </label>
        ` : ''}
      </div>
    </div>
  </div>`;
}

// Clean UI: No telemetry indicators
function updateAuditorHUD() {}
window.__updateAuditorUI = updateAuditorHUD;
