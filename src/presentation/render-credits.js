/**
 * PROGILIC CRM v3 - Client Credits & Receivables Presentation Layer
 * Renders the dedicated Credits Workspace, Client Detail Credits Tab,
 * and Credits CRUD / Installment Collection / Detail Modals.
 */

import { S, clients, hasPermission } from '../state/store.js';
import { CREDIT_METHODS, CREDIT_SERVICE_TYPES } from '../constants/index.js';
import {
  formatDzd,
  roundMoney,
  getTodayYmd,
  computeCreditRemaining,
  isCreditOpen,
  getDisplayCreditStatus,
  filterCredits,
  computeCreditAnalytics,
  getClientCreditSummary,
  computeCreditMonthlySeries,
  computeCreditAgingBuckets,
  computeTopDebtorClients,
  filterModalClients
} from '../business/creditService.js';
import { esc, fmtD, td } from '../utils/index.js';
import { t } from '../utils/i18n.js';

const CRD_SVG = {
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  plus: '<line x1="12" x2="12" y1="5" y2="19"/><line x1="5" x2="19" y1="12" y2="12"/>',
  check: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/>',
  warn: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  cal: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  edit: '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  banknote: '<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  building: '<rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  barChart: '<line x1="12" x2="12" y1="20" y2="10"/><line x1="18" x2="18" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="16"/>',
  pieChart: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>'
};

const cIc = (name, size = 15, sw = 2) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0">${CRD_SVG[name] || CRD_SVG.wallet}</svg>`;

function creditStatusPill(credit, todayYmd) {
  const disp = getDisplayCreditStatus(credit, todayYmd);
  const clsMap = {
    overdue: 'credit-pill credit-pill-r',
    due_today: 'credit-pill credit-pill-w',
    partial: 'credit-pill credit-pill-w',
    unpaid: 'credit-pill credit-pill-b',
    paid: 'credit-pill credit-pill-g',
    cancelled: 'credit-pill credit-pill-n'
  };
  return `<span class="${clsMap[disp.key] || 'credit-pill credit-pill-b'}">${esc(t(disp.label))}</span>`;
}

function paymentMethodBadge(method) {
  let cls = 'credit-method-badge';
  if (method === 'CCP / بريدي موب') cls += ' is-ccp';
  else if (method === 'حساب بنكي') cls += ' is-bank';
  else if (method === 'نقداً (Espèces)') cls += ' is-cash';
  return `<span class="${cls}">${esc(t(method || 'CCP / بريدي موب'))}</span>`;
}

function formatCompactDzdAxis(val) {
  const n = Number(val) || 0;
  if (n >= 1000000) return `${(n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(Math.round(n));
}

function buildMonthlyCreditsSvg(monthlyData) {
  const W = 640, H = 228, pl = 48, pr = 18, pt = 18, pb = 34;
  const chartW = W - pl - pr;
  const chartH = H - pt - pb;
  const series = monthlyData?.series || [];
  const n = Math.max(1, series.length);
  const rawMax = Number(monthlyData?.maxVal) || 0;
  const yMax = rawMax > 0 ? Math.ceil(rawMax * 1.18) : 10000;
  const Y = v => pt + (1 - Math.min(v, yMax) / yMax) * chartH;

  let svgParts = '';
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const val = (yMax / ticks) * i;
    const y = Y(val);
    svgParts += `
      <line x1="${pl}" x2="${W - pr}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${i === 0 ? 'var(--border)' : 'var(--border-soft, rgba(148,163,184,0.18))'}" stroke-width="1"/>
      <text x="${pl - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="var(--muted)" font-family="ui-monospace, monospace">${esc(formatCompactDzdAxis(val))}</text>
    `;
  }

  const slotW = chartW / n;
  const barW = Math.min(22, Math.max(12, Math.floor(slotW * 0.28)));
  const gap = 5;

  series.forEach((b, idx) => {
    const cx = pl + slotW * idx + slotW / 2;
    const billedH = rawMax > 0 ? Math.max(b.billed > 0 ? 4 : 0, (b.billed / yMax) * chartH) : 0;
    const collH = rawMax > 0 ? Math.max(b.collected > 0 ? 4 : 0, (b.collected / yMax) * chartH) : 0;
    const xBilled = cx - barW - gap / 2;
    const xColl = cx + gap / 2;
    const yBilled = pt + chartH - billedH;
    const yColl = pt + chartH - collH;

    svgParts += `
      <g class="credit-svg-group">
        <rect x="${xBilled.toFixed(1)}" y="${yBilled.toFixed(1)}" width="${barW}" height="${billedH.toFixed(1)}" rx="4" fill="#2a78d6" opacity="0.9">
          <title>${esc(b.label)} — ${esc(t('كريدي مسجّل'))}: ${esc(formatDzd(b.billed))}</title>
        </rect>
        <rect x="${xColl.toFixed(1)}" y="${yColl.toFixed(1)}" width="${barW}" height="${collH.toFixed(1)}" rx="4" fill="#10b981" opacity="0.92">
          <title>${esc(b.label)} — ${esc(t('تحصيل فعلي'))}: ${esc(formatDzd(b.collected))}</title>
        </rect>
        ${b.billed > 0 ? `<text x="${(xBilled + barW / 2).toFixed(1)}" y="${Math.max(11, yBilled - 4).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--t2)" font-family="ui-monospace, monospace">${esc(formatCompactDzdAxis(b.billed))}</text>` : ''}
        ${b.collected > 0 ? `<text x="${(xColl + barW / 2).toFixed(1)}" y="${Math.max(11, yColl - 4).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#10b981" font-family="ui-monospace, monospace">${esc(formatCompactDzdAxis(b.collected))}</text>` : ''}
        <text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="11" fill="var(--t2)">${esc(t(b.monthName))} ${esc(b.ym.slice(2, 4))}</text>
      </g>
    `;
  });

  if (rawMax === 0) {
    svgParts += `
      <text x="${W / 2}" y="${pt + chartH / 2}" text-anchor="middle" font-size="12" fill="var(--muted)">
        ${esc(t('ستظهر أعمدة التدفق المالي هنا عند تسجيل أول مستحق'))}
      </text>
    `;
  }

  return `<svg width="100%" viewBox="0 0 ${W} ${H}" class="credit-svg-chart" style="direction:ltr" role="img" aria-label="${esc(t('التدفق المالي الشهري للكريدي والتحصيل'))}">${svgParts}</svg>`;
}

function buildPortfolioDonutSvg(analytics) {
  const billed = Number(analytics?.totalBilled) || 0;
  const collected = Number(analytics?.totalCollected) || 0;
  const overdue = Math.min(Number(analytics?.totalRemaining) || 0, Number(analytics?.overdueAmount) || 0);
  const currentOpen = Math.max(0, (Number(analytics?.totalRemaining) || 0) - overdue);

  const r = 46;
  const c = 2 * Math.PI * r;
  const cx = 64, cy = 64;

  if (billed <= 0) {
    return `
      <svg width="128" height="128" viewBox="0 0 128 128" class="credit-donut-svg" role="img" aria-label="${esc(t('توزيع المحفظة'))}">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--border)" stroke-width="14"/>
        <text x="${cx}" y="${cy + 3}" text-anchor="middle" font-size="18" font-weight="800" fill="var(--t1)" font-family="ui-monospace, monospace">0%</text>
      </svg>
    `;
  }

  const segs = [
    { val: collected, color: '#10b981', label: t('المحصّل') },
    { val: currentOpen, color: '#2a78d6', label: t('مفتوح في الموعد') },
    { val: overdue, color: '#ef4444', label: t('متأخر السداد') }
  ].filter(s => s.val > 0);

  let offset = 0;
  const circles = segs.map(seg => {
    const len = (seg.val / billed) * c;
    const el = `
      <circle
        cx="${cx}" cy="${cy}" r="${r}"
        fill="none"
        stroke="${seg.color}"
        stroke-width="14"
        stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"
      >
        <title>${esc(seg.label)}: ${esc(formatDzd(seg.val))}</title>
      </circle>
    `;
    offset += len;
    return el;
  }).join('');

  return `
    <svg width="128" height="128" viewBox="0 0 128 128" class="credit-donut-svg" role="img" aria-label="${esc(t('توزيع المحفظة'))}">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--border-soft, rgba(148,163,184,0.16))" stroke-width="14"/>
      ${circles}
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="19" font-weight="800" fill="var(--t1)" font-family="ui-monospace, monospace">${analytics.collectionRate}%</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(t('محصّل'))}</text>
    </svg>
  `;
}

function buildCreditsAnalyticsDashboard(allCredits, analytics, todayYmd) {
  const monthly = computeCreditMonthlySeries(allCredits, 6, todayYmd);
  const aging = computeCreditAgingBuckets(allCredits, todayYmd);
  const topDebtors = computeTopDebtorClients(allCredits, 5, todayYmd);
  const overdueAmt = Math.min(analytics.totalRemaining, analytics.overdueAmount);
  const openOnTimeAmt = Math.max(0, analytics.totalRemaining - overdueAmt);
  const maxMethodTotal = Math.max(1, ...(analytics.byMethod || []).map(m => m.total));

  return `
    <section class="credit-analytics-section" aria-label="${esc(t('لوحة التحليلات والمؤشرات المالية للكريدي'))}">
      <div class="credit-dash-grid">
        <div class="card credit-chart-card">
          <div class="credit-chart-head">
            <div>
              <h2 class="credit-chart-title">${cIc('barChart', 17)} <span>${t('الأداء الشهري: الكريدي المسجّل مقابل التحصيل')}</span></h2>
              <p class="credit-chart-sub">${t('آخر 6 أشهر — تتبع التدفقات النقدية المستلمة مقارنة بالخدمات المؤجلة')}</p>
            </div>
            <div class="credit-chart-legend">
              <span class="credit-legend-item"><i class="is-billed"></i> ${t('كريدي مسجّل')}</span>
              <span class="credit-legend-item"><i class="is-collected"></i> ${t('تحصيل فعلي')}</span>
            </div>
          </div>

          <div class="credit-chart-totals-bar">
            <div>
              <span>${t('مسجّل (6 أشهر):')}</span>
              <strong class="num">${formatDzd(monthly.totalPeriodBilled)}</strong>
            </div>
            <div>
              <span>${t('محصّل (6 أشهر):')}</span>
              <strong class="num is-green">${formatDzd(monthly.totalPeriodCollected)}</strong>
            </div>
          </div>

          <div class="credit-svg-wrap">
            ${buildMonthlyCreditsSvg(monthly)}
          </div>
        </div>

        <div class="card credit-chart-card">
          <div class="credit-chart-head">
            <div>
              <h2 class="credit-chart-title">${cIc('pieChart', 17)} <span>${t('هيكل المحفظة وأعمار الديون')}</span></h2>
              <p class="credit-chart-sub">${t('نسبة الاسترداد وتصنيف المستحقات المفتوحة حسب التأخير')}</p>
            </div>
          </div>

          <div class="credit-portfolio-body">
            <div class="credit-donut-col">
              ${buildPortfolioDonutSvg(analytics)}
              <div class="credit-donut-legend">
                <div><i style="background:#10b981"></i><span>${t('المحصّل')}</span><strong class="num">${formatDzd(analytics.totalCollected)}</strong></div>
                <div><i style="background:#2a78d6"></i><span>${t('في الموعد')}</span><strong class="num">${formatDzd(openOnTimeAmt)}</strong></div>
                <div><i style="background:#ef4444"></i><span>${t('متأخر')}</span><strong class="num">${formatDzd(overdueAmt)}</strong></div>
              </div>
            </div>

            <div class="credit-aging-col">
              <div class="credit-aging-hdr">${t('أعمار المستحقات المفتوحة')}</div>
              <div class="credit-aging-list">
                ${aging.map(b => `
                  <button
                    type="button"
                    class="credit-aging-row tone-${b.tone}"
                    onclick="setCreditFilter('creditFilter', '${b.key === 'overdue_15' || b.key === 'overdue_1_14' ? 'overdue' : 'open'}')"
                  >
                    <div class="credit-aging-top">
                      <span class="credit-aging-lbl">${esc(t(b.label))} <small class="num">(${b.count})</small></span>
                      <strong class="credit-aging-amt num">${formatDzd(b.amount)}</strong>
                    </div>
                    <div class="credit-aging-track">
                      <div class="credit-aging-fill tone-${b.tone}" style="width:${b.pct}%"></div>
                    </div>
                  </button>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="credit-dash-subgrid">
        <div class="card credit-chart-card">
          <div class="credit-chart-head">
            <div>
              <h3 class="credit-chart-title">${cIc('banknote', 16)} <span>${t('توزيع المستحقات حسب قناة الدفع')}</span></h3>
              <p class="credit-chart-sub">${t('اضغط على أي قناة لتصفية السجلات أدناه')}</p>
            </div>
          </div>
          ${analytics.byMethod.length === 0 ? `
            <div class="credit-dash-empty">${t('لا توجد بيانات قنوات دفع حالياً.')}</div>
          ` : `
            <div class="credit-method-bars">
              ${analytics.byMethod.map(m => {
                const remPct = Math.round((m.remaining / maxMethodTotal) * 100);
                const colPct = Math.round((m.collected / maxMethodTotal) * 100);
                return `
                  <button
                    type="button"
                    class="credit-method-bar-row ${S.creditMethodFilter === m.method ? 'on' : ''}"
                    onclick="setCreditFilter('creditMethodFilter', S.creditMethodFilter === '${esc(m.method)}' ? 'all' : '${esc(m.method)}')"
                  >
                    <div class="credit-method-bar-top">
                      <span>${esc(t(m.method))} <small class="num">(${m.count})</small></span>
                      <span class="num">${t('متبقي:')} <strong>${formatDzd(m.remaining)}</strong> <small>/ ${formatDzd(m.total)}</small></span>
                    </div>
                    <div class="credit-method-bar-track">
                      <div class="credit-method-bar-fill is-collected" style="width:${colPct}%"></div>
                      <div class="credit-method-bar-fill is-rem" style="width:${remPct}%"></div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <div class="card credit-chart-card">
          <div class="credit-chart-head">
            <div>
              <h3 class="credit-chart-title">${cIc('building', 16)} <span>${t('أعلى الزبائن ذمة مالية')}</span></h3>
              <p class="credit-chart-sub">${t('الزبائن ذوو أكبر مبالغ مفتوحة حالياً')}</p>
            </div>
          </div>
          ${topDebtors.length === 0 ? `
            <div class="credit-dash-empty">${t('لا توجد مستحقات مفتوحة على أي زبون حالياً.')}</div>
          ` : `
            <div class="credit-top-debtors">
              ${topDebtors.map((d, idx) => {
                const paidPct = d.total > 0 ? Math.min(100, Math.round((d.paid / d.total) * 100)) : 0;
                return `
                  <button
                    type="button"
                    class="credit-debtor-row ${String(S.creditClientFilter || '') === String(d.clientId) ? 'on' : ''}"
                    onclick="${d.clientId ? `setCreditFilter('creditClientFilter', S.creditClientFilter === '${esc(String(d.clientId))}' ? 'all' : '${esc(String(d.clientId))}')` : ''}"
                  >
                    <span class="credit-debtor-rank num">${idx + 1}</span>
                    <div class="credit-debtor-info">
                      <div class="credit-debtor-name">
                        <strong>${esc(d.clientName)}</strong>
                        ${d.overdueCount > 0 ? `<span class="credit-debtor-overdue num">${d.overdueCount} ${t('متأخر')}</span>` : ''}
                      </div>
                      <div class="credit-debtor-sub">
                        ${[d.clientCompany, d.clientWilaya].filter(Boolean).map(esc).join(' · ') || `${d.openCount} ${t('ملف مفتوح')}`}
                      </div>
                      <div class="credit-prog-track" style="margin-top:4px"><div class="credit-prog-fill" style="width:${paidPct}%"></div></div>
                    </div>
                    <div class="credit-debtor-amt">
                      <strong class="num">${formatDzd(d.remaining)}</strong>
                      <small class="num">${paidPct}% ${t('محصّل')}</small>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          `}
        </div>
      </div>
    </section>
  `;
}

export function renderCreditClientPickerOptionsHtml(list, selectedId = '') {
  const canViewPhone = hasPermission('clients.view_sensitive');
  if (!Array.isArray(list) || list.length === 0) {
    return `<div class="credit-cp-empty">${t('لا يوجد زبون مطابق للبحث أو الولاية المختارة')}</div>`;
  }
  const visible = list.slice(0, 60);
  const rows = visible.map(c => {
    const cid = String(c.id);
    const isSelected = String(selectedId || '') === cid;
    const phoneDisp = c.phone ? (canViewPhone ? esc(c.phone) : '0550•• ••••') : '';
    return `
      <button
        type="button"
        class="credit-cp-option ${isSelected ? 'is-selected' : ''}"
        onclick="selectCreditModalClient('${esc(cid)}')"
      >
        <div class="credit-cp-opt-main">
          <span class="credit-cp-opt-name">${esc(c.fullName || 'زبون')}</span>
          ${c.company ? `<span class="credit-cp-opt-co">${esc(c.company)}</span>` : ''}
        </div>
        <div class="credit-cp-opt-meta">
          ${c.wilaya ? `<span class="credit-cp-opt-wilaya">${esc(c.wilaya)}</span>` : ''}
          ${phoneDisp ? `<span class="num" dir="ltr">${phoneDisp}</span>` : ''}
          ${isSelected ? `<span class="credit-cp-check">✓</span>` : ''}
        </div>
      </button>
    `;
  }).join('');

  const overflowNote = list.length > visible.length
    ? `<div class="credit-cp-more">${t('يتم عرض أول')} <span class="num">${visible.length}</span> ${t('من أصل')} <span class="num">${list.length}</span> ${t('زبون — اكتب للاختصار')}</div>`
    : '';
  return rows + overflowNote;
}

export function renderCreditsView() {
  if (!hasPermission('credits.view')) {
    return `
      <div class="dashboard-root">
        <div class="empty" style="max-width:560px;margin:2rem auto">
          <div class="empty-icon">${cIc('lock', 24)}</div>
          <div class="empty-t">${t('صلاحية مقيدة')}</div>
          <div class="empty-s">${t('⚠️ لا تملك صلاحية الوصول إلى إدارة الكريدي والمستحقات المالية.')}</div>
        </div>
      </div>
    `;
  }

  const todayYmd = getTodayYmd();
  const allCredits = Array.isArray(S.credits) ? S.credits.filter(Boolean) : [];
  const analytics = computeCreditAnalytics(allCredits, todayYmd);

  const filtered = filterCredits(allCredits, {
    clientId: S.creditClientFilter || 'all',
    statusFilter: S.creditFilter || 'all',
    methodFilter: S.creditMethodFilter || 'all',
    search: S.creditSearch || '',
    sortBy: S.creditSortBy || 'dueDate'
  }, todayYmd);

  const canCreate = hasPermission('credits.create');
  const canCollect = hasPermission('credits.collect');
  const canEdit = hasPermission('credits.edit');
  const canDelete = hasPermission('credits.delete');
  const canExport = hasPermission('credits.export');
  const canCreateTask = hasPermission('tasks.create');
  const canViewClients = hasPermission('clients.view');
  const canViewPhone = hasPermission('clients.view_sensitive');

  const clientOptions = [...(clients || [])]
    .filter(Boolean)
    .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'ar'));

  const statusChips = [
    { id: 'all', label: 'الكل', count: allCredits.length },
    { id: 'open', label: 'مفتوحة (غير مسددة)', count: analytics.openCount },
    { id: 'overdue', label: 'متأخرة السداد', count: analytics.overdueCount },
    { id: 'due_today', label: 'مستحقة اليوم', count: analytics.dueTodayCount },
    { id: 'partial', label: 'مدفوعة جزئياً', count: analytics.partialCount },
    { id: 'paid', label: 'مسددة بالكامل', count: analytics.paidCount },
    { id: 'cancelled', label: 'ملغاة', count: analytics.cancelledCount }
  ];

  const hasActiveFilter = (S.creditFilter && S.creditFilter !== 'all') ||
    (S.creditMethodFilter && S.creditMethodFilter !== 'all') ||
    (S.creditClientFilter && S.creditClientFilter !== 'all') ||
    Boolean((S.creditSearch || '').trim());

  return `
    <div class="dashboard-root credit-workspace">
      <div class="credit-hdr-card card">
        <div class="credit-hdr-top">
          <div class="credit-hdr-title-wrap">
            <div class="credit-hdr-ico">${cIc('wallet', 22, 2)}</div>
            <div>
              <h1 class="credit-hdr-title">${t('إدارة الكريدي والمستحقات المالية مع الزبائن')}</h1>
              <p class="credit-hdr-sub">${t('تتبع الدفعات المعلقة عبر CCP والحساب البنكي وEspèces، مواعيد الوعد بالسداد، وتاريخ كل تحصيل لحظياً مع السحابة')}</p>
            </div>
          </div>
          <div class="credit-hdr-actions">
            ${canCreate ? `
              <button type="button" class="btn btn-primary btn-sm" onclick="openAddCreditModal()">
                ${cIc('plus', 15)} <span>${t('تسجيل كريدي جديد')}</span>
              </button>
            ` : ''}
            ${canExport ? `
              <button type="button" class="btn btn-outline btn-sm" onclick="exportCreditsCSV()">
                ${cIc('download', 15)} <span>${t('تصدير CSV')}</span>
              </button>
            ` : ''}
          </div>
        </div>

        <div class="credit-kpi-grid">
          <div class="credit-kpi-card is-primary">
            <div class="credit-kpi-lbl">${t('إجمالي المستحقات المفتوحة')}</div>
            <div class="credit-kpi-val num">${formatDzd(analytics.totalRemaining)}</div>
            <div class="credit-kpi-meta">
              <span class="num">${analytics.openCount}</span> ${t('ملف مفتوح')} · <span class="num">${analytics.activeDebtorClientsCount}</span> ${t('زبون')}
            </div>
          </div>

          <div class="credit-kpi-card ${analytics.overdueCount > 0 ? 'is-danger' : 'is-neutral'}">
            <div class="credit-kpi-lbl">${t('مستحقات متأخرة عن الموعد')}</div>
            <div class="credit-kpi-val num">${formatDzd(analytics.overdueAmount)}</div>
            <div class="credit-kpi-meta">
              <span class="num">${analytics.overdueCount}</span> ${t('مستحق متأخر')}
              ${analytics.overdueCount > 0 ? `<button type="button" class="credit-inline-link" onclick="setCreditFilter('creditFilter', 'overdue')">${t('عرض المتأخرة')}</button>` : ''}
            </div>
          </div>

          <div class="credit-kpi-card ${analytics.dueTodayCount > 0 ? 'is-warn' : 'is-neutral'}">
            <div class="credit-kpi-lbl">${t('مستحقة اليوم')}</div>
            <div class="credit-kpi-val num">${formatDzd(analytics.dueTodayAmount)}</div>
            <div class="credit-kpi-meta"><span class="num">${analytics.dueTodayCount}</span> ${t('موعد تحصيل اليوم')}</div>
          </div>

          <div class="credit-kpi-card is-success">
            <div class="credit-kpi-lbl">${t('المحصّل الفعلي ونسبة التحصيل')}</div>
            <div class="credit-kpi-val num">${formatDzd(analytics.totalCollected)}</div>
            <div class="credit-kpi-meta">${t('نسبة التحصيل:')} <strong class="num">${analytics.collectionRate}%</strong> ${t('من')} <span class="num">${formatDzd(analytics.totalBilled)}</span></div>
          </div>
        </div>

        ${analytics.byMethod.length > 0 ? `
          <div class="credit-method-strip">
            ${analytics.byMethod.map(m => `
              <button
                type="button"
                class="credit-method-chip ${S.creditMethodFilter === m.method ? 'on' : ''}"
                onclick="setCreditFilter('creditMethodFilter', S.creditMethodFilter === '${esc(m.method)}' ? 'all' : '${esc(m.method)}')"
              >
                <span class="credit-method-chip-name">${esc(t(m.method))}</span>
                <span class="credit-method-chip-val num">${formatDzd(m.remaining)}</span>
                <span class="credit-method-chip-cnt num">(${m.count})</span>
              </button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      ${analytics.overdueCount > 0 ? `
        <div class="credit-alert-banner">
          <div class="credit-alert-banner-txt">
            ${cIc('warn', 17)}
            <span>${t('تنبيه تحصيل:')} <strong class="num">${analytics.overdueCount}</strong> ${t('مستحقاً تجاوز تاريخ الوعد بالسداد بقيمة إجمالية')} <strong class="num">${formatDzd(analytics.overdueAmount)}</strong>.</span>
          </div>
          <button type="button" class="btn btn-xs btn-danger-soft" onclick="setCreditFilter('creditFilter', 'overdue')">
            ${t('تصفية المتأخرات الآن')}
          </button>
        </div>
      ` : ''}

      ${buildCreditsAnalyticsDashboard(allCredits, analytics, todayYmd)}

      <div class="card credit-filter-card">
        <div class="credit-chips-row">
          ${statusChips.map(ch => `
            <button
              type="button"
              class="credit-chip ${(S.creditFilter || 'all') === ch.id ? 'on' : ''}"
              onclick="setCreditFilter('creditFilter', '${ch.id}')"
            >
              <span>${esc(t(ch.label))}</span>
              <span class="credit-chip-cnt num">${ch.count}</span>
            </button>
          `).join('')}
        </div>

        <div class="credit-filters-grid">
          <div class="credit-search-wrap">
            ${cIc('search', 15)}
            <input
              type="text"
              id="crd_search"
              class="fctl credit-search-input"
              placeholder="${t('ابحث باسم الزبون، الخدمة، رقم CCP/RIB، أو الملاحظات...')}"
              value="${esc(S.creditSearch || '')}"
              oninput="setCreditFilter('creditSearch', this.value)"
            />
          </div>

          <select class="fctl" id="crd_filter_client" onchange="setCreditFilter('creditClientFilter', this.value)">
            <option value="all">${t('كل الزبائن')}</option>
            ${clientOptions.map(c => `
              <option value="${esc(String(c.id))}" ${String(S.creditClientFilter || 'all') === String(c.id) ? 'selected' : ''}>
                ${esc(c.fullName)}${c.company ? ` — ${esc(c.company)}` : ''}
              </option>
            `).join('')}
          </select>

          <select class="fctl" id="crd_filter_method" onchange="setCreditFilter('creditMethodFilter', this.value)">
            <option value="all">${t('كل طرق الدفع')}</option>
            ${CREDIT_METHODS.map(m => `
              <option value="${esc(m)}" ${S.creditMethodFilter === m ? 'selected' : ''}>${esc(t(m))}</option>
            `).join('')}
          </select>

          <select class="fctl" id="crd_sort_by" onchange="setCreditFilter('creditSortBy', this.value)">
            <option value="dueDate" ${(S.creditSortBy || 'dueDate') === 'dueDate' ? 'selected' : ''}>${t('ترتيب: الأشد استعجالاً وتأخراً')}</option>
            <option value="remaining" ${S.creditSortBy === 'remaining' ? 'selected' : ''}>${t('ترتيب: الأكبر مبلغاً متبقياً')}</option>
            <option value="serviceDate" ${S.creditSortBy === 'serviceDate' ? 'selected' : ''}>${t('ترتيب: أحدث تاريخ خدمة')}</option>
            <option value="clientName" ${S.creditSortBy === 'clientName' ? 'selected' : ''}>${t('ترتيب: اسم الزبون')}</option>
          </select>

          ${hasActiveFilter ? `
            <button type="button" class="btn btn-outline btn-sm" onclick="resetCreditFilters()">
              ${cIc('refresh', 14)} <span>${t('إعادة ضبط')}</span>
            </button>
          ` : ''}
        </div>
      </div>

      ${filtered.length === 0 ? `
        <div class="card">
          <div class="empty">
            <div class="empty-icon">${cIc('wallet', 26)}</div>
            <div class="empty-t">${allCredits.length === 0 ? t('لا توجد سجلات كريدي مسجلة بعد') : t('لا توجد نتائج مطابقة للتصفية الحالية')}</div>
            <div class="empty-s">${allCredits.length === 0
              ? t('ابدأ بتسجيل أول خدمة مؤجلة الدفع (CCP، حساب بنكي، أو Espèces) لمتابعة التحصيل بدقة.')
              : t('جرب تعديل كلمات البحث أو إعادة ضبط فلاتر الحالة وطريقة الدفع.')}</div>
            ${allCredits.length === 0 && canCreate ? `
              <button type="button" class="btn btn-primary btn-sm" style="margin-top:12px" onclick="openAddCreditModal()">
                ${cIc('plus', 15)} <span>${t('تسجيل كريدي جديد')}</span>
              </button>
            ` : (hasActiveFilter ? `
              <button type="button" class="btn btn-outline btn-sm" style="margin-top:12px" onclick="resetCreditFilters()">
                ${t('إظهار كل السجلات')}
              </button>
            ` : '')}
          </div>
        </div>
      ` : `
        <div class="card" style="padding:0;overflow:hidden">
          <div class="table-scroll">
            <table class="glass-table credit-table">
              <thead>
                <tr>
                  <th>${t('الزبون')}</th>
                  <th>${t('الخدمة وتاريخها')}</th>
                  <th>${t('المبالغ (دج)')}</th>
                  <th>${t('قناة الدفع والحساب المُرسل')}</th>
                  <th>${t('الوعد بالسداد والحالة')}</th>
                  <th>${t('الإجراءات')}</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map(c => {
                  const total = roundMoney(c.totalAmount);
                  const paid = roundMoney(c.paidAmount);
                  const rem = computeCreditRemaining(total, paid);
                  const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
                  const open = isCreditOpen(c);
                  const paymentsCount = Array.isArray(c.payments) ? c.payments.length : 0;

                  return `
                    <tr class="${getDisplayCreditStatus(c, todayYmd).key === 'overdue' ? 'is-overdue-row' : ''}">
                      <td>
                        <div class="credit-cell-client">
                          ${canViewClients && c.clientId ? `
                            <button type="button" class="credit-client-btn" onclick="selClient(${Number(c.clientId)}); setTab('credits')">
                              ${esc(c.clientName || 'زبون')}
                            </button>
                          ` : `<strong class="credit-client-name">${esc(c.clientName || 'زبون')}</strong>`}
                          ${c.clientCompany ? `<span class="credit-sub-meta">${esc(c.clientCompany)}</span>` : ''}
                          ${c.clientPhone ? `<span class="credit-sub-meta num" dir="ltr">${canViewPhone ? esc(c.clientPhone) : '0550•• ••••'}</span>` : ''}
                        </div>
                      </td>

                      <td>
                        <div class="credit-cell-service">
                          <span class="credit-srv-type">${esc(t(c.serviceType || 'خدمة'))}</span>
                          ${c.serviceDescription ? `<span class="credit-srv-desc" title="${esc(c.serviceDescription)}">${esc(c.serviceDescription)}</span>` : ''}
                          <span class="credit-sub-meta">${cIc('cal', 12)} <span>${t('تاريخ الخدمة:')} <bdi class="num">${esc(fmtD(c.serviceDate))}</bdi></span></span>
                        </div>
                      </td>

                      <td>
                        <div class="credit-cell-money">
                          <div class="credit-money-rem num ${rem > 0 ? 'has-debt' : 'is-clear'}">${formatDzd(rem)}</div>
                          <div class="credit-money-sub num">
                            <span>${t('من')} ${formatDzd(total)}</span>
                            ${paid > 0 ? `<span class="credit-paid-tag">${t('دُفع:')} ${formatDzd(paid)}</span>` : ''}
                          </div>
                          <div class="credit-prog-track"><div class="credit-prog-fill" style="width:${pct}%"></div></div>
                        </div>
                      </td>

                      <td>
                        <div class="credit-cell-method">
                          ${paymentMethodBadge(c.paymentMethod)}
                          ${c.paymentAccountRef ? `<span class="credit-acc-ref num" dir="ltr">${esc(c.paymentAccountRef)}</span>` : `<span class="credit-sub-meta">${t('بدون مرجع حساب')}</span>`}
                          ${paymentsCount > 0 ? `<span class="credit-sub-meta"><span class="num">${paymentsCount}</span> ${t('دفعة مسجلة')}${c.lastPaymentDate ? ` · ${fmtD(c.lastPaymentDate)}` : ''}</span>` : ''}
                        </div>
                      </td>

                      <td>
                        <div class="credit-cell-status">
                          ${creditStatusPill(c, todayYmd)}
                          <div class="credit-sub-meta" style="margin-top:4px">
                            ${cIc('clock', 12)}
                            <span>${c.dueDate ? `${t('الموعد:')} <bdi class="num">${esc(fmtD(c.dueDate))}</bdi>` : t('بدون تاريخ محدد')}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div class="credit-row-actions">
                          ${canCollect && open ? `
                            <button type="button" class="btn btn-xs btn-primary" onclick="openRecordPaymentModal('${esc(c.id)}')" title="${t('تحصيل دفعة')}">
                              ${cIc('banknote', 13)} <span>${t('تحصيل')}</span>
                            </button>
                          ` : ''}
                          <button type="button" class="btn btn-xs btn-outline" onclick="openCreditDetailModal('${esc(c.id)}')" title="${t('تفاصيل وسجل الدفعات')}">
                            ${cIc('eye', 13)}
                          </button>
                          ${canEdit ? `
                            <button type="button" class="btn btn-xs btn-outline" onclick="editCredit('${esc(c.id)}')" title="${t('تعديل')}">
                              ${cIc('edit', 13)}
                            </button>
                          ` : ''}
                          ${canCreateTask && open ? `
                            <button type="button" class="btn btn-xs btn-blue-soft" onclick="createCreditFollowUpTask('${esc(c.id)}')" title="${t('إنشاء مهمة متابعة للتحصيل')}">
                              ${cIc('bell', 13)}
                            </button>
                          ` : ''}
                          ${canDelete ? `
                            <button type="button" class="btn btn-xs btn-danger-soft" onclick="delCredit('${esc(c.id)}')" title="${t('حذف')}">
                              ${cIc('trash', 13)}
                            </button>
                          ` : ''}
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    </div>
  `;
}

export function renderClientCreditsSection(client) {
  if (!client || !hasPermission('credits.view')) return '';

  const todayYmd = getTodayYmd();
  const summary = getClientCreditSummary(S.credits || [], client.id, todayYmd);
  const canCreate = hasPermission('credits.create');
  const canCollect = hasPermission('credits.collect');
  const canEdit = hasPermission('credits.edit');
  const canDelete = hasPermission('credits.delete');
  const canCreateTask = hasPermission('tasks.create');

  return `
    <div class="credit-client-tab">
      <div class="credit-tab-hdr">
        <div>
          <h3 class="credit-tab-title">${cIc('wallet', 18)} <span>${t('سجل الكريدي والمستحقات للزبون')}</span></h3>
          <p class="credit-tab-sub">${t('كل الخدمات المقدمة بالدين، مراجع CCP/البنك، مواعيد السداد، وسجل التحصيل الجزئي والكلي')}</p>
        </div>
        ${canCreate ? `
          <button type="button" class="btn btn-primary btn-sm" onclick="openAddCreditModal('${esc(String(client.id))}')">
            ${cIc('plus', 15)} <span>${t('تسجيل كريدي لهذا الزبون')}</span>
          </button>
        ` : ''}
      </div>

      <div class="credit-tab-summary">
        <div class="credit-tab-stat">
          <span class="lbl">${t('إجمالي الخدمات بالدين')}</span>
          <strong class="val num">${formatDzd(summary.totalBilled)}</strong>
        </div>
        <div class="credit-tab-stat is-success">
          <span class="lbl">${t('المحصّل من الزبون')}</span>
          <strong class="val num">${formatDzd(summary.totalCollected)}</strong>
        </div>
        <div class="credit-tab-stat ${summary.totalRemaining > 0 ? 'is-warn' : 'is-success'}">
          <span class="lbl">${t('الرصيد المتبقي بذمته')}</span>
          <strong class="val num">${formatDzd(summary.totalRemaining)}</strong>
        </div>
        <div class="credit-tab-stat ${summary.overdueCount > 0 ? 'is-danger' : ''}">
          <span class="lbl">${t('متأخرات السداد')}</span>
          <strong class="val num">${summary.overdueCount} (${formatDzd(summary.overdueAmount)})</strong>
        </div>
      </div>

      ${summary.list.length === 0 ? `
        <div class="empty">
          <div class="empty-icon">${cIc('wallet', 24)}</div>
          <div class="empty-t">${t('لا توجد ديون أو مستحقات مسجلة لهذا الزبون')}</div>
          <div class="empty-s">${t('عند إرسال رقم CCP أو الحساب البنكي أو تقديم خدمة بالدين لهذا الزبون، يمكنك تسجيلها هنا لمتابعة السداد بدقة.')}</div>
          ${canCreate ? `
            <button type="button" class="btn btn-primary btn-sm" style="margin-top:12px" onclick="openAddCreditModal('${esc(String(client.id))}')">
              ${cIc('plus', 15)} <span>${t('تسجيل أول كريدي للزبون')}</span>
            </button>
          ` : ''}
        </div>
      ` : `
        <div class="credit-cards-list">
          ${summary.list.map(c => {
            const total = roundMoney(c.totalAmount);
            const paid = roundMoney(c.paidAmount);
            const rem = computeCreditRemaining(total, paid);
            const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
            const open = isCreditOpen(c);
            const payments = Array.isArray(c.payments) ? c.payments : [];

            return `
              <article class="credit-item-card ${getDisplayCreditStatus(c, todayYmd).key === 'overdue' ? 'is-overdue' : ''}">
                <div class="credit-item-top">
                  <div class="credit-item-title-col">
                    <div class="credit-item-badges">
                      ${creditStatusPill(c, todayYmd)}
                      ${paymentMethodBadge(c.paymentMethod)}
                      <span class="credit-date-tag">${t('الخدمة:')} <bdi class="num">${esc(fmtD(c.serviceDate))}</bdi></span>
                    </div>
                    <h4 class="credit-item-srv">${esc(t(c.serviceType || 'خدمة'))}</h4>
                    ${c.serviceDescription ? `<p class="credit-item-desc">${esc(c.serviceDescription)}</p>` : ''}
                  </div>

                  <div class="credit-item-amount-col">
                    <div class="credit-amount-rem num ${rem > 0 ? 'has-debt' : 'is-clear'}">${formatDzd(rem)}</div>
                    <div class="credit-amount-sub num">${t('المتبقي من')} ${formatDzd(total)}</div>
                    <div class="credit-prog-track" style="margin-top:6px"><div class="credit-prog-fill" style="width:${pct}%"></div></div>
                  </div>
                </div>

                <div class="credit-item-meta-grid">
                  <div class="credit-meta-pill">
                    <span class="k">${t('الحساب / المرجع المُرسل:')}</span>
                    <span class="v num" dir="ltr">${c.paymentAccountRef ? esc(c.paymentAccountRef) : '—'}</span>
                  </div>
                  <div class="credit-meta-pill">
                    <span class="k">${t('تاريخ الوعد بالسداد:')}</span>
                    <span class="v num">${c.dueDate ? esc(fmtD(c.dueDate)) : t('غير محدد')}</span>
                  </div>
                  <div class="credit-meta-pill">
                    <span class="k">${t('إجمالي المدفوع:')}</span>
                    <span class="v num">${formatDzd(paid)} (${payments.length} ${t('دفعة')})</span>
                  </div>
                  ${c.lastPaymentDate ? `
                    <div class="credit-meta-pill">
                      <span class="k">${t('آخر عملية دفع:')}</span>
                      <span class="v num">${esc(fmtD(c.lastPaymentDate))}</span>
                    </div>
                  ` : ''}
                </div>

                ${c.notes ? `<div class="credit-item-notes">${esc(c.notes)}</div>` : ''}

                ${payments.length > 0 ? `
                  <div class="credit-mini-ledger">
                    <div class="credit-mini-ledger-hd">${t('سجل الدفعات المستلمة')}</div>
                    <div class="credit-mini-ledger-rows">
                      ${payments.slice(-3).reverse().map(p => `
                        <div class="credit-mini-ledger-row">
                          <span class="num credit-paid-amt">+${formatDzd(p.amount)}</span>
                          <span class="num">${esc(fmtD(p.date))}</span>
                          <span>${esc(t(p.method))}</span>
                          ${p.reference ? `<span class="num" dir="ltr">${esc(p.reference)}</span>` : ''}
                        </div>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}

                <div class="credit-item-foot">
                  <div class="credit-item-actions">
                    ${canCollect && open ? `
                      <button type="button" class="btn btn-xs btn-primary" onclick="openRecordPaymentModal('${esc(c.id)}')">
                        ${cIc('banknote', 13)} <span>${t('تحصيل دفعة')}</span>
                      </button>
                    ` : ''}
                    <button type="button" class="btn btn-xs btn-outline" onclick="openCreditDetailModal('${esc(c.id)}')">
                      ${cIc('eye', 13)} <span>${t('التفاصيل والسجل')}</span>
                    </button>
                    ${canEdit ? `
                      <button type="button" class="btn btn-xs btn-outline" onclick="editCredit('${esc(c.id)}')">
                        ${cIc('edit', 13)} <span>${t('تعديل')}</span>
                      </button>
                    ` : ''}
                    ${canCreateTask && open ? `
                      <button type="button" class="btn btn-xs btn-blue-soft" onclick="createCreditFollowUpTask('${esc(c.id)}')">
                        ${cIc('bell', 13)} <span>${t('مهمة متابعة')}</span>
                      </button>
                    ` : ''}
                    ${canDelete ? `
                      <button type="button" class="btn btn-xs btn-danger-soft" onclick="delCredit('${esc(c.id)}')">
                        ${cIc('trash', 13)} <span>${t('حذف')}</span>
                      </button>
                    ` : ''}
                  </div>
                  ${c.createdBy ? `<span class="credit-sub-meta">${t('بواسطة:')} ${esc(c.createdBy)}</span>` : ''}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

export function renderCreditFormModal() {
  const isEdit = S.modal === 'editCredit';
  const target = isEdit
    ? (S.credits || []).find(c => c && String(c.id) === String(S.form?.creditId))
    : null;

  if (isEdit && !target) {
    return `
      <div class="mhdr">
        <div class="mtitle">${t('تعديل سجل الكريدي')}</div>
        <button class="mclose" onclick="closeModal()">×</button>
      </div>
      <div class="empty">
        <div class="empty-t">${t('سجل الكريدي غير موجود')}</div>
      </div>
    `;
  }

  const selectedClientId = isEdit
    ? String(target.clientId || '')
    : String(S.form?.clientId || S.selId || '');
  const selectedServiceType = isEdit
    ? (target.serviceType || CREDIT_SERVICE_TYPES[0])
    : (S.form?.serviceType || CREDIT_SERVICE_TYPES[0]);
  const selectedMethod = isEdit
    ? (target.paymentMethod || CREDIT_METHODS[0])
    : CREDIT_METHODS[0];

  const sortedClients = [...(clients || [])]
    .filter(Boolean)
    .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'ar'));

  const selectedClientObj = sortedClients.find(c => String(c.id) === selectedClientId) || null;
  const searchQuery = isEdit ? '' : (S.form?.clientSearchQuery || '');
  const searchWilaya = isEdit ? 'all' : (S.form?.clientSearchWilaya || 'all');
  const filteredModalClients = filterModalClients(sortedClients, searchQuery, searchWilaya);

  const clientWilayas = Array.from(
    new Set(sortedClients.map(c => String(c.wilaya || '').trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'ar'));

  const canViewPhone = hasPermission('clients.view_sensitive');
  const selectedPhone = selectedClientObj?.phone
    ? (canViewPhone ? esc(selectedClientObj.phone) : '0550•• ••••')
    : '';
  const selectedSubParts = selectedClientObj
    ? [
        selectedClientObj.company ? esc(selectedClientObj.company) : '',
        selectedClientObj.wilaya ? esc(selectedClientObj.wilaya) : '',
        selectedPhone ? `<bdi class="num" dir="ltr">${selectedPhone}</bdi>` : ''
      ].filter(Boolean).join(' · ')
    : '';

  const dropdownOpenByDefault = !selectedClientObj;
  const editStatus = target?.status || 'غير مدفوع';
  const serviceOptions = CREDIT_SERVICE_TYPES.includes(selectedServiceType)
    ? CREDIT_SERVICE_TYPES
    : [selectedServiceType, ...CREDIT_SERVICE_TYPES];

  return `
    <div class="mhdr">
      <div class="mtitle" style="display:flex;align-items:center;gap:8px">
        ${cIc('wallet', 18)}
        <span>${isEdit ? t('تعديل سجل الكريدي') : t('تسجيل كريدي جديد لزبون')}</span>
      </div>
      <button class="mclose" onclick="closeModal()">×</button>
    </div>

    <div class="fgroup">
      <label class="flbl">${t('الزبون المعني')} *</label>
      <input type="hidden" id="crd_clientId" value="${esc(selectedClientId)}">
      <div class="credit-client-picker">
        <div
          id="crd_selectedClientBox"
          class="credit-cp-selected ${selectedClientObj ? 'has-value' : ''}"
          role="button"
          tabindex="0"
          aria-expanded="${dropdownOpenByDefault ? 'true' : 'false'}"
          onclick="toggleCreditClientDropdown()"
        >
          ${selectedClientObj ? `
            <div class="credit-cp-selected-info">
              <strong class="credit-cp-selected-name">${esc(selectedClientObj.fullName || 'زبون')}</strong>
              ${selectedSubParts ? `<span class="credit-cp-selected-sub">${selectedSubParts}</span>` : ''}
            </div>
            <div class="credit-cp-selected-acts">
              <button type="button" class="credit-cp-action-btn" onclick="event.stopPropagation(); toggleCreditClientDropdown(true)">${t('تغيير')}</button>
              <button type="button" class="credit-cp-clear-btn" onclick="event.stopPropagation(); clearCreditModalClient()" title="${t('إلغاء الاختيار')}">×</button>
            </div>
          ` : `
            <div class="credit-cp-selected-info">
              <span class="credit-cp-placeholder">${t('— ابحث واختر الزبون بالاسم أو الولاية —')}</span>
            </div>
            <div class="credit-cp-selected-acts">
              <span class="credit-cp-caret">▾</span>
            </div>
          `}
        </div>

        <div id="crd_clientDropdown" class="credit-cp-dropdown ${dropdownOpenByDefault ? 'is-open' : ''}">
          <div class="credit-cp-controls">
            <div class="credit-cp-search-wrap">
              ${cIc('search', 14)}
              <input
                type="text"
                id="crd_clientSearch"
                class="fctl credit-cp-search-input"
                value="${esc(searchQuery)}"
                placeholder="${t('ابحث باسم الزبون، الشركة، الولاية، أو الهاتف...')}"
                oninput="filterCreditModalClients()"
              >
            </div>
            <select id="crd_clientWilaya" class="fctl credit-cp-wilaya-select" onchange="filterCreditModalClients()">
              <option value="all">${t('كل الولايات')}</option>
              ${clientWilayas.map(w => `
                <option value="${esc(w)}" ${searchWilaya === w ? 'selected' : ''}>${esc(w)}</option>
              `).join('')}
            </select>
            <span id="crd_clientCount" class="credit-cp-count num">${filteredModalClients.length} / ${sortedClients.length}</span>
          </div>
          <div id="crd_clientList" class="credit-cp-list">
            ${renderCreditClientPickerOptionsHtml(filteredModalClients, selectedClientId)}
          </div>
        </div>
      </div>
    </div>

    <div class="frow">
      <div class="fgroup">
        <label class="flbl">${t('نوع الخدمة المقدمة')} *</label>
        <select class="fctl" id="crd_serviceType">
          ${serviceOptions.map(s => `
            <option value="${esc(s)}" ${selectedServiceType === s ? 'selected' : ''}>${esc(t(s))}</option>
          `).join('')}
        </select>
      </div>

      <div class="fgroup">
        <label class="flbl">${t('تاريخ تقديم الخدمة')} *</label>
        <input type="date" class="fctl" id="crd_serviceDate" value="${esc(isEdit ? (target.serviceDate || td()) : td())}">
      </div>
    </div>

    <div class="frow">
      <div class="fgroup">
        <label class="flbl">${t('تاريخ الوعد بالسداد أو الاستحقاق (اختياري)')}</label>
        <input type="date" class="fctl" id="crd_dueDate" value="${esc(isEdit ? (target.dueDate || '') : '')}">
      </div>

      <div class="fgroup">
        <label class="flbl">${t('طريقة الدفع المتفق عليها')} *</label>
        <select class="fctl" id="crd_method">
          ${CREDIT_METHODS.map(m => `
            <option value="${esc(m)}" ${selectedMethod === m ? 'selected' : ''}>${esc(t(m))}</option>
          `).join('')}
        </select>
      </div>
    </div>

    <div class="fgroup">
      <label class="flbl">${t('تفاصيل الخدمة، البرنامج، أو العمل المنجز (اختياري)')}</label>
      <textarea class="fctl" id="crd_serviceDesc" rows="2" placeholder="${t('اختياري — مثال: تجديد رخصة برنامج التجارة V25 أو تدخل عن بعد')}">${esc(isEdit ? (target.serviceDescription || '') : '')}</textarea>
    </div>

    <div class="frow">
      <div class="fgroup">
        <label class="flbl">${t('المبلغ الإجمالي للخدمة (دج)')} *</label>
        <input type="number" step="0.01" min="0" class="fctl num" id="crd_totalAmount" value="${isEdit ? roundMoney(target.totalAmount) : ''}" placeholder="15000">
      </div>

      ${isEdit ? `
        <div class="fgroup">
          <label class="flbl">${t('حالة السجل')}</label>
          <select class="fctl" id="crd_status">
            <option value="auto" ${editStatus !== 'ملغى' ? 'selected' : ''}>${t('تلقائية حسب الدفعات المحصلة')} (${esc(t(editStatus))})</option>
            <option value="ملغى" ${editStatus === 'ملغى' ? 'selected' : ''}>${t('ملغى (إلغاء المستحق)')}</option>
          </select>
        </div>
      ` : `
        <div class="fgroup">
          <label class="flbl">${t('دفعة أولى فورية (دج) — اختياري')}</label>
          <input type="number" step="0.01" min="0" class="fctl num" id="crd_initialPaid" value="0" placeholder="0">
        </div>
      `}
    </div>

    <div class="fgroup">
      <label class="flbl">${t('رقم الريب CCP / الحساب البنكي / المرجع المُرسل للزبون (اختياري)')}</label>
      <input type="text" class="fctl num" dir="ltr" id="crd_accountRef" value="${esc(isEdit ? (target.paymentAccountRef || '') : '')}" placeholder="${t('اختياري — CCP 00799999... / RIB / Espèces')}">
    </div>

    <div class="fgroup">
      <label class="flbl">${t('ملاحظات إضافية أو شروط السداد (اختياري)')}</label>
      <textarea class="fctl" id="crd_notes" rows="2" placeholder="${t('اختياري — مثال: وعد الزبون بالتحويل لاحقاً أو تفاصيل اتفاق السداد')}">${esc(isEdit ? (target.notes || '') : '')}</textarea>
    </div>

    ${isEdit ? `
      <div class="credit-form-note">
        ${t('تم تحصيل')} <strong class="num">${formatDzd(target.paidAmount)}</strong> ${t('حتى الآن، والمتبقي الحالي')} <strong class="num">${formatDzd(computeCreditRemaining(target.totalAmount, target.paidAmount))}</strong>. ${t('لتسجيل دفعة جديدة استخدم زر "تحصيل".')}
      </div>
    ` : ''}

    <div class="mactions">
      <button type="button" class="btn btn-outline btn-sm" onclick="closeModal()">${t('إلغاء')}</button>
      <button type="button" class="btn btn-primary btn-sm" onclick="saveCredit(${isEdit ? `'${esc(target.id)}'` : 'null'})">
        ${cIc('check', 15)} <span>${isEdit ? t('حفظ التعديلات') : t('تأكيد وتسجيل الكريدي')}</span>
      </button>
    </div>
  `;
}

export function renderRecordCreditPaymentModal() {
  const target = (S.credits || []).find(c => c && String(c.id) === String(S.form?.creditId));
  if (!target) {
    return `
      <div class="mhdr">
        <div class="mtitle">${t('تسجيل دفعة تحصيل')}</div>
        <button class="mclose" onclick="closeModal()">×</button>
      </div>
      <div class="empty"><div class="empty-t">${t('سجل الكريدي غير موجود')}</div></div>
    `;
  }

  const remaining = computeCreditRemaining(target.totalAmount, target.paidAmount);
  const defaultMethod = target.paymentMethod || CREDIT_METHODS[0];

  return `
    <div class="mhdr">
      <div class="mtitle" style="display:flex;align-items:center;gap:8px">
        ${cIc('banknote', 18)}
        <span>${t('تحصيل وتسجيل دفعة جديدة')}</span>
      </div>
      <button class="mclose" onclick="closeModal()">×</button>
    </div>

    <div class="credit-pay-summary">
      <div class="credit-pay-summary-head">
        <div>
          <strong>${esc(target.clientName)}</strong>
          <div class="credit-sub-meta">${esc(t(target.serviceType))} · ${esc(fmtD(target.serviceDate))}</div>
        </div>
        ${paymentMethodBadge(target.paymentMethod)}
      </div>
      <div class="credit-pay-summary-nums">
        <div><span>${t('الإجمالي:')}</span> <strong class="num">${formatDzd(target.totalAmount)}</strong></div>
        <div><span>${t('المدفوع سابقاً:')}</span> <strong class="num">${formatDzd(target.paidAmount)}</strong></div>
        <div class="is-rem"><span>${t('المتبقي حالياً:')}</span> <strong class="num">${formatDzd(remaining)}</strong></div>
      </div>
    </div>

    <div class="frow">
      <div class="fgroup">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px">
          <label class="flbl" style="margin:0">${t('مبلغ الدفعة المستلم (دج)')} *</label>
          <button type="button" class="credit-inline-link" onclick="fillFullCreditPaymentAmount(${remaining})">
            ${t('تسديد كامل المتبقي')} (<span class="num">${formatDzd(remaining)}</span>)
          </button>
        </div>
        <input type="number" step="0.01" min="0.01" max="${remaining}" class="fctl num" id="pay_amount" value="${remaining}" placeholder="0">
      </div>

      <div class="fgroup">
        <label class="flbl">${t('تاريخ استلام الدفعة')} *</label>
        <input type="date" class="fctl" id="pay_date" value="${esc(td())}">
      </div>
    </div>

    <div class="frow">
      <div class="fgroup">
        <label class="flbl">${t('قناة الدفع المستلمة')} *</label>
        <select class="fctl" id="pay_method">
          ${CREDIT_METHODS.map(m => `
            <option value="${esc(m)}" ${defaultMethod === m ? 'selected' : ''}>${esc(t(m))}</option>
          `).join('')}
        </select>
      </div>

      <div class="fgroup">
        <label class="flbl">${t('رقم الوصل / مرجع التحويل (CCP / RIB)')}</label>
        <input type="text" class="fctl num" dir="ltr" id="pay_ref" value="" placeholder="REF / Reçu N°...">
      </div>
    </div>

    <div class="fgroup">
      <label class="flbl">${t('ملاحظة حول الدفعة')}</label>
      <input type="text" class="fctl" id="pay_note" placeholder="${t('مثال: دفعة جزئية عبر بريدي موب، الباقي الشهر القادم')}">
    </div>

    <div class="mactions">
      <button type="button" class="btn btn-outline btn-sm" onclick="closeModal()">${t('إلغاء')}</button>
      <button type="button" class="btn btn-primary btn-sm" onclick="submitCreditPayment('${esc(target.id)}')">
        ${cIc('check', 15)} <span>${t('تأكيد وتحديث الرصيد')}</span>
      </button>
    </div>
  `;
}

export function renderCreditDetailModal() {
  const target = (S.credits || []).find(c => c && String(c.id) === String(S.form?.creditId));
  if (!target) {
    return `
      <div class="mhdr">
        <div class="mtitle">${t('تفاصيل سجل الكريدي')}</div>
        <button class="mclose" onclick="closeModal()">×</button>
      </div>
      <div class="empty"><div class="empty-t">${t('سجل الكريدي غير موجود')}</div></div>
    `;
  }

  const todayYmd = getTodayYmd();
  const total = roundMoney(target.totalAmount);
  const paid = roundMoney(target.paidAmount);
  const rem = computeCreditRemaining(total, paid);
  const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  const open = isCreditOpen(target);
  const payments = Array.isArray(target.payments) ? [...target.payments].reverse() : [];
  const canCollect = hasPermission('credits.collect');
  const canEdit = hasPermission('credits.edit');
  const canCreateTask = hasPermission('tasks.create');
  const canDelete = hasPermission('credits.delete');
  const canViewPhone = hasPermission('clients.view_sensitive');

  return `
    <div class="mhdr">
      <div class="mtitle" style="display:flex;align-items:center;gap:8px">
        ${cIc('wallet', 18)}
        <span>${t('ملف الكريدي وسجل الدفعات')} — ${esc(target.clientName)}</span>
      </div>
      <button class="mclose" onclick="closeModal()">×</button>
    </div>

    <div class="credit-detail-hero">
      <div class="credit-detail-hero-main">
        <div class="credit-item-badges">
          ${creditStatusPill(target, todayYmd)}
          ${paymentMethodBadge(target.paymentMethod)}
        </div>
        <h3 style="margin:6px 0 4px;font-size:16px;color:var(--t1)">${esc(t(target.serviceType))}</h3>
        ${target.serviceDescription ? `<p style="margin:0;font-size:13px;color:var(--t2);line-height:1.55">${esc(target.serviceDescription)}</p>` : ''}
      </div>

      <div class="credit-detail-hero-nums">
        <div class="credit-detail-num-box">
          <span>${t('إجمالي الخدمة')}</span>
          <strong class="num">${formatDzd(total)}</strong>
        </div>
        <div class="credit-detail-num-box is-success">
          <span>${t('المحصّل')}</span>
          <strong class="num">${formatDzd(paid)}</strong>
        </div>
        <div class="credit-detail-num-box ${rem > 0 ? 'is-danger' : 'is-success'}">
          <span>${t('المتبقي')}</span>
          <strong class="num">${formatDzd(rem)}</strong>
        </div>
      </div>
    </div>

    <div class="credit-prog-track" style="height:8px;margin-bottom:14px">
      <div class="credit-prog-fill" style="width:${pct}%"></div>
    </div>

    <div class="credit-detail-meta">
      <div><strong>${t('الزبون:')}</strong> ${esc(target.clientName)}${target.clientCompany ? ` (${esc(target.clientCompany)})` : ''}</div>
      <div><strong>${t('الهاتف:')}</strong> <bdi class="num" dir="ltr">${target.clientPhone ? (canViewPhone ? esc(target.clientPhone) : '0550•• ••••') : '—'}</bdi></div>
      <div><strong>${t('تاريخ الخدمة:')}</strong> <bdi class="num">${esc(fmtD(target.serviceDate))}</bdi></div>
      <div><strong>${t('الوعد بالسداد:')}</strong> <bdi class="num">${target.dueDate ? esc(fmtD(target.dueDate)) : t('غير محدد')}</bdi></div>
      <div><strong>${t('الحساب المُرسل:')}</strong> <bdi class="num" dir="ltr">${target.paymentAccountRef ? esc(target.paymentAccountRef) : '—'}</bdi></div>
      <div><strong>${t('المسؤول المسجل:')}</strong> ${esc(target.createdBy || '—')}</div>
    </div>

    ${target.notes ? `<div class="credit-item-notes" style="margin-bottom:14px">${esc(target.notes)}</div>` : ''}

    <div class="credit-ledger-section">
      <div class="credit-ledger-hdr">
        <h4 style="margin:0;font-size:14px;color:var(--t1)">${t('سجل الدفعات والتحصيلات')} (<span class="num">${payments.length}</span>)</h4>
        ${canCollect && open ? `
          <button type="button" class="btn btn-xs btn-primary" onclick="openRecordPaymentModal('${esc(target.id)}')">
            ${cIc('banknote', 13)} <span>${t('تسجيل دفعة جديدة')}</span>
          </button>
        ` : ''}
      </div>

      ${payments.length === 0 ? `
        <div class="credit-ledger-empty">${t('لم يتم استلام أي دفعة بعد لهذا المستحق.')}</div>
      ` : `
        <div class="credit-ledger-list">
          ${payments.map((p, idx) => `
            <div class="credit-ledger-row">
              <div class="credit-ledger-idx num">#${payments.length - idx}</div>
              <div class="credit-ledger-info">
                <div class="credit-ledger-top">
                  <strong class="num credit-paid-amt">+${formatDzd(p.amount)}</strong>
                  ${paymentMethodBadge(p.method)}
                  <span class="credit-sub-meta num">${esc(fmtD(p.date))}</span>
                </div>
                <div class="credit-ledger-sub">
                  ${p.reference ? `<span>${t('المرجع:')} <bdi class="num" dir="ltr">${esc(p.reference)}</bdi></span>` : ''}
                  ${p.note ? `<span>${esc(p.note)}</span>` : ''}
                  ${p.recordedBy ? `<span>${t('سُجلت بواسطة:')} ${esc(p.recordedBy)}</span>` : ''}
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>

    <div class="mactions" style="justify-content:space-between;flex-wrap:wrap">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${canEdit ? `<button type="button" class="btn btn-outline btn-sm" onclick="editCredit('${esc(target.id)}')">${cIc('edit', 14)} <span>${t('تعديل')}</span></button>` : ''}
        ${canCreateTask && open ? `<button type="button" class="btn btn-blue-soft btn-sm" onclick="createCreditFollowUpTask('${esc(target.id)}')">${cIc('bell', 14)} <span>${t('مهمة متابعة')}</span></button>` : ''}
        ${canDelete ? `<button type="button" class="btn btn-danger-soft btn-sm" onclick="delCredit('${esc(target.id)}')">${cIc('trash', 14)} <span>${t('حذف')}</span></button>` : ''}
      </div>
      <div style="display:flex;gap:8px">
        ${canCollect && open ? `<button type="button" class="btn btn-primary btn-sm" onclick="openRecordPaymentModal('${esc(target.id)}')">${cIc('banknote', 14)} <span>${t('تحصيل دفعة')}</span></button>` : ''}
        <button type="button" class="btn btn-outline btn-sm" onclick="closeModal()">${t('إغلاق')}</button>
      </div>
    </div>
  `;
}
