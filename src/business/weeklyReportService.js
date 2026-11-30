/**
 * Pure domain service for generating a Weekly Client Activity Summary Report
 * from Firestore-backed clients, subcollections (programs, issues, requirements,
 * contacts), tenant activity timeline logs, and tasks.
 */

import { isConfirmedClientStatus, normalizeClientStatus } from './clientStatus.js';

const DAY_MS = 86400000;
const DAY_NAMES_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTH_NAMES_AR = ['جانفي', 'فيفري', 'مارس', 'أفريل', 'ماي', 'جوان', 'جويلية', 'أوت', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const IGNORED_ACTIVITY_PREFIXES = ['BACKUP_', 'DATA_', 'STAFF_'];

export function toLocalYmd(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return '';
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
}

export function parseDateMs(val, fallbackId = null) {
  if (val) {
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [y, m, d] = s.split('-').map(Number);
      const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
      if (!Number.isNaN(dt.getTime())) return dt.getTime();
    }
    const parsed = new Date(s).getTime();
    if (!Number.isNaN(parsed)) return parsed;
  }
  const numId = Number(fallbackId);
  if (Number.isFinite(numId) && numId >= 1577836800000 && numId <= 4102444800000) {
    return numId;
  }
  return null;
}

function stableAsciiSlug(str = '') {
  const s = String(str || '').trim();
  if (!s || s === 'all') return 'all';
  if (/^[a-zA-Z0-9_-]+$/.test(s)) return s.slice(0, 40);
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `w_${(hash >>> 0).toString(16)}`;
}

export function buildWeeklyReportId(periodStartYmd, wilayaScope = 'all', periodType = 'weekly') {
  const safePeriod = String(periodStartYmd || toLocalYmd(new Date())).replace(/[^0-9-]/g, '');
  const scopeSlug = stableAsciiSlug(wilayaScope);
  const prefix = periodType === 'monthly' ? 'month' : (periodType === 'yearly' ? 'year' : 'week');
  return `${prefix}_${safePeriod}_${scopeSlug}`.slice(0, 128);
}

/**
 * Computes Sunday 00:00:00 -> Saturday 23:59:59.999 local bounds for weekOffset
 * (0 = current week, -1 = last week, -2 = 2 weeks ago, etc.)
 */
export function getWeekBounds(weekOffset = 0, referenceDate = new Date()) {
  const ref = referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
    ? referenceDate
    : new Date();
  const safeOffset = Number.isFinite(Number(weekOffset)) ? Math.trunc(Number(weekOffset)) : 0;
  const sundayCurrent = new Date(
    ref.getFullYear(),
    ref.getMonth(),
    ref.getDate() - ref.getDay() + safeOffset * 7,
    0, 0, 0, 0
  );
  const saturdayEnd = new Date(
    sundayCurrent.getFullYear(),
    sundayCurrent.getMonth(),
    sundayCurrent.getDate() + 6,
    23, 59, 59, 999
  );
  const weekEndExclusive = new Date(
    sundayCurrent.getFullYear(),
    sundayCurrent.getMonth(),
    sundayCurrent.getDate() + 7,
    0, 0, 0, 0
  );
  const prevWeekStart = new Date(
    sundayCurrent.getFullYear(),
    sundayCurrent.getMonth(),
    sundayCurrent.getDate() - 7,
    0, 0, 0, 0
  );
  const prevWeekEnd = new Date(sundayCurrent.getTime() - 1);

  return {
    periodType: 'weekly',
    offset: safeOffset,
    periodStart: sundayCurrent,
    periodEnd: saturdayEnd,
    periodEndExclusive: weekEndExclusive,
    periodStartYmd: toLocalYmd(sundayCurrent),
    periodEndYmd: toLocalYmd(saturdayEnd),
    prevPeriodStart: prevWeekStart,
    prevPeriodEnd: prevWeekEnd,
    prevPeriodEndExclusive: sundayCurrent,
    prevPeriodStartYmd: toLocalYmd(prevWeekStart),
    prevPeriodEndYmd: toLocalYmd(prevWeekEnd),
    // Aliases for backwards compatibility with tests expecting week* properties
    weekOffset: safeOffset,
    weekStart: sundayCurrent,
    weekEnd: saturdayEnd,
    weekEndExclusive,
    weekStartYmd: toLocalYmd(sundayCurrent),
    weekEndYmd: toLocalYmd(saturdayEnd),
    prevWeekStart,
    prevWeekEnd,
    prevWeekEndExclusive: sundayCurrent,
    prevWeekStartYmd: toLocalYmd(prevWeekStart),
    prevWeekEndYmd: toLocalYmd(prevWeekEnd)
  };
}

/**
 * Computes 1st of month 00:00:00 -> last day 23:59:59.999 local bounds for monthOffset
 * (0 = current month, -1 = last month, -2 = 2 months ago, etc.)
 */
export function getMonthBounds(monthOffset = 0, referenceDate = new Date()) {
  const ref = referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
    ? referenceDate
    : new Date();
  const safeOffset = Number.isFinite(Number(monthOffset)) ? Math.trunc(Number(monthOffset)) : 0;
  const monthStart = new Date(ref.getFullYear(), ref.getMonth() + safeOffset, 1, 0, 0, 0, 0);
  const monthEndExclusive = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1, 0, 0, 0, 0);
  const monthEnd = new Date(monthEndExclusive.getTime() - 1);
  const prevMonthStart = new Date(monthStart.getFullYear(), monthStart.getMonth() - 1, 1, 0, 0, 0, 0);
  const prevMonthEnd = new Date(monthStart.getTime() - 1);

  return {
    periodType: 'monthly',
    offset: safeOffset,
    periodStart: monthStart,
    periodEnd: monthEnd,
    periodEndExclusive: monthEndExclusive,
    periodStartYmd: toLocalYmd(monthStart),
    periodEndYmd: toLocalYmd(monthEnd),
    prevPeriodStart: prevMonthStart,
    prevPeriodEnd: prevMonthEnd,
    prevPeriodEndExclusive: monthStart,
    prevPeriodStartYmd: toLocalYmd(prevMonthStart),
    prevPeriodEndYmd: toLocalYmd(prevMonthEnd),
    weekOffset: safeOffset,
    weekStart: monthStart,
    weekEnd: monthEnd,
    weekEndExclusive: monthEndExclusive,
    weekStartYmd: toLocalYmd(monthStart),
    weekEndYmd: toLocalYmd(monthEnd),
    prevWeekStart: prevMonthStart,
    prevWeekEnd: prevMonthEnd,
    prevWeekEndExclusive: monthStart,
    prevWeekStartYmd: toLocalYmd(prevMonthStart),
    prevWeekEndYmd: toLocalYmd(prevMonthEnd)
  };
}

/**
 * Computes Jan 1 00:00:00 -> Dec 31 23:59:59.999 local bounds for yearOffset
 * (0 = current year, -1 = last year, -2 = 2 years ago, etc.)
 */
export function getYearBounds(yearOffset = 0, referenceDate = new Date()) {
  const ref = referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
    ? referenceDate
    : new Date();
  const safeOffset = Number.isFinite(Number(yearOffset)) ? Math.trunc(Number(yearOffset)) : 0;
  const targetYear = ref.getFullYear() + safeOffset;
  const yearStart = new Date(targetYear, 0, 1, 0, 0, 0, 0);
  const yearEndExclusive = new Date(targetYear + 1, 0, 1, 0, 0, 0, 0);
  const yearEnd = new Date(yearEndExclusive.getTime() - 1);
  const prevYearStart = new Date(targetYear - 1, 0, 1, 0, 0, 0, 0);
  const prevYearEnd = new Date(yearStart.getTime() - 1);

  return {
    periodType: 'yearly',
    offset: safeOffset,
    periodStart: yearStart,
    periodEnd: yearEnd,
    periodEndExclusive: yearEndExclusive,
    periodStartYmd: toLocalYmd(yearStart),
    periodEndYmd: toLocalYmd(yearEnd),
    prevPeriodStart: prevYearStart,
    prevPeriodEnd: prevYearEnd,
    prevPeriodEndExclusive: yearStart,
    prevPeriodStartYmd: toLocalYmd(prevYearStart),
    prevPeriodEndYmd: toLocalYmd(prevYearEnd),
    weekOffset: safeOffset,
    weekStart: yearStart,
    weekEnd: yearEnd,
    weekEndExclusive: yearEndExclusive,
    weekStartYmd: toLocalYmd(yearStart),
    weekEndYmd: toLocalYmd(yearEnd),
    prevWeekStart: prevYearStart,
    prevWeekEnd: prevYearEnd,
    prevWeekEndExclusive: yearStart,
    prevWeekStartYmd: toLocalYmd(prevYearStart),
    prevWeekEndYmd: toLocalYmd(prevYearEnd)
  };
}

/**
 * Unified Period Bounds getter for weekly, monthly, and yearly
 */
export function getPeriodBounds(periodType = 'weekly', offset = 0, referenceDate = new Date()) {
  if (periodType === 'monthly') return getMonthBounds(offset, referenceDate);
  if (periodType === 'yearly') return getYearBounds(offset, referenceDate);
  return getWeekBounds(offset, referenceDate);
}

function isIgnoredActivity(type = '') {
  const tp = String(type || '');
  if (!tp) return true;
  if (IGNORED_ACTIVITY_PREFIXES.some(p => tp.startsWith(p))) return true;
  if (tp === 'SYSTEM_PURGE' || tp.endsWith('_DELETED')) return true;
  return false;
}

function classifyActivityType(act) {
  const tp = String(act?.type || '');
  const cidStr = act?.clientId ? String(act.clientId) : '';
  const actIdStr = String(act?.id || '');

  if (tp === 'CLIENT_CREATED') {
    return {
      bucket: 'newClients',
      key: cidStr ? `client:${cidStr}` : `act:${actIdStr}`
    };
  }
  if (tp === 'CLIENT_EDITED' || tp === 'GPS_CAPTURED' || tp === 'CLIENTS_STATUS_CLASSIFIED') {
    return {
      bucket: 'clientUpdates',
      key: `act:${actIdStr}`
    };
  }
  if (tp === 'CONTACT_ADDED') {
    const chId = act?.meta?.contactId
      ? String(act.meta.contactId)
      : (actIdStr.startsWith(`act_contact_${cidStr}_`) ? actIdStr.slice(`act_contact_${cidStr}_`.length) : '');
    return {
      bucket: 'contacts',
      key: cidStr && chId ? `contact:${cidStr}:${chId}` : `act:${actIdStr}`
    };
  }
  if (tp === 'PROGRAM_ADDED') {
    let progId = act?.meta?.programId ? String(act.meta.programId) : '';
    if (!progId && actIdStr.startsWith(`act_prog_${cidStr}_`)) {
      progId = actIdStr.slice(`act_prog_${cidStr}_`.length);
    }
    return {
      bucket: 'programs',
      key: cidStr && progId ? `prog:${cidStr}:${progId}` : `act:${actIdStr}`,
      devicesDelta: Math.max(1, Number(act?.meta?.installationsCount) || 1)
    };
  }
  if (tp === 'PROGRAM_EDITED') {
    return {
      bucket: 'programUpdates',
      key: `act:${actIdStr}`
    };
  }
  if (tp === 'PROGRAM_VERSION_UPDATED') {
    return {
      bucket: 'versionUpdates',
      key: `act:${actIdStr}`
    };
  }
  if (tp === 'ISSUE_ADDED') {
    const issId = act?.meta?.issueId
      ? String(act.meta.issueId)
      : (actIdStr.startsWith(`act_issue_${cidStr}_`) ? actIdStr.slice(`act_issue_${cidStr}_`.length) : '');
    return {
      bucket: 'issuesOpened',
      key: cidStr && issId ? `issue:${cidStr}:${issId}` : `act:${actIdStr}`
    };
  }
  if (tp === 'ISSUE_RESOLVED') {
    const issId = act?.meta?.issueId
      ? String(act.meta.issueId)
      : (actIdStr.startsWith(`act_issue_resolved_${cidStr}_`) ? actIdStr.slice(`act_issue_resolved_${cidStr}_`.length) : '');
    return {
      bucket: 'issuesResolved',
      key: cidStr && issId ? `issue_resolved:${cidStr}:${issId}` : `act:${actIdStr}`
    };
  }
  if (tp === 'ISSUE_EDITED') {
    return {
      bucket: 'issueUpdates',
      key: `act:${actIdStr}`
    };
  }
  if (tp === 'REQUIREMENT_ADDED') {
    const reqId = act?.meta?.reqId
      ? String(act.meta.reqId)
      : (actIdStr.startsWith(`act_req_${cidStr}_`) ? actIdStr.slice(`act_req_${cidStr}_`.length) : '');
    return {
      bucket: 'requirements',
      key: cidStr && reqId ? `req:${cidStr}:${reqId}` : `act:${actIdStr}`
    };
  }
  if (tp === 'REQUIREMENT_EDITED') {
    return {
      bucket: 'reqUpdates',
      key: `act:${actIdStr}`
    };
  }
  if (tp === 'TASK_COMPLETED' || tp === 'TASK_ADDED' || tp === 'TASK_UPDATED') {
    const taskId = act?.meta?.taskId ? String(act.meta.taskId) : '';
    return {
      bucket: tp === 'TASK_COMPLETED' ? 'contacts' : 'clientUpdates',
      key: taskId ? `task:${taskId}` : `act:${actIdStr}`
    };
  }
  return {
    bucket: 'other',
    key: `act:${actIdStr}`
  };
}

function aggregateWindow({
  clients,
  clientMap,
  clientIdSet,
  wilayaScope,
  activities,
  tasks,
  startMs,
  endExclusiveMs,
  periodType = 'weekly'
}) {
  const seenKeys = new Set();
  const activeClientIds = new Set();
  const clientAgg = new Map();
  const staffAgg = new Map();
  const wilayaAgg = new Map();

  let days = [];
  if (periodType === 'monthly') {
    const sDate = new Date(startMs);
    const lastDayOfMonth = new Date(sDate.getFullYear(), sDate.getMonth() + 1, 0).getDate();
    const weekIntervals = [
      { startDay: 1, endDay: 7, label: 'الأسبوع 1', sublabel: '1 - 7' },
      { startDay: 8, endDay: 14, label: 'الأسبوع 2', sublabel: '8 - 14' },
      { startDay: 15, endDay: 21, label: 'الأسبوع 3', sublabel: '15 - 21' },
      { startDay: 22, endDay: 28, label: 'الأسبوع 4', sublabel: '22 - 28' }
    ];
    if (lastDayOfMonth > 28) {
      weekIntervals.push({ startDay: 29, endDay: lastDayOfMonth, label: 'الأسبوع 5', sublabel: `29 - ${lastDayOfMonth}` });
    }
    days = weekIntervals.map((intv, idx) => {
      const dt = new Date(sDate.getFullYear(), sDate.getMonth(), intv.startDay, 12, 0, 0);
      return {
        dayIndex: idx,
        dateYmd: toLocalYmd(dt),
        dayNameAr: intv.label,
        label: intv.label,
        sublabel: intv.sublabel,
        total: 0,
        contacts: 0,
        programs: 0,
        issuesOpened: 0,
        issuesResolved: 0,
        requirements: 0,
        clients: 0
      };
    });
  } else if (periodType === 'yearly') {
    const sDate = new Date(startMs);
    days = Array.from({ length: 12 }, (_, monthIndex) => {
      const dt = new Date(sDate.getFullYear(), monthIndex, 1, 12, 0, 0);
      const name = MONTH_NAMES_AR[monthIndex];
      return {
        dayIndex: monthIndex,
        dateYmd: toLocalYmd(dt),
        dayNameAr: name,
        label: name,
        sublabel: String(monthIndex + 1).padStart(2, '0'),
        total: 0,
        contacts: 0,
        programs: 0,
        issuesOpened: 0,
        issuesResolved: 0,
        requirements: 0,
        clients: 0
      };
    });
  } else {
    days = Array.from({ length: 7 }, (_, dayIndex) => {
      const dt = new Date(startMs + dayIndex * DAY_MS);
      return {
        dayIndex,
        dateYmd: toLocalYmd(dt),
        dayNameAr: DAY_NAMES_AR[dt.getDay()],
        label: DAY_NAMES_AR[dt.getDay()],
        sublabel: toLocalYmd(dt).slice(5),
        total: 0,
        contacts: 0,
        programs: 0,
        issuesOpened: 0,
        issuesResolved: 0,
        requirements: 0,
        clients: 0
      };
    });
  }

  const counters = {
    totalEvents: 0,
    newClientsCount: 0,
    contactsCount: 0,
    programsAddedCount: 0,
    devicesAddedCount: 0,
    versionUpdatesCount: 0,
    issuesOpenedCount: 0,
    issuesResolvedCount: 0,
    requirementsCount: 0
  };

  const ensureClientBucket = (cid, fallbackName = '') => {
    const numId = Number(cid);
    if (!Number.isFinite(numId) || numId <= 0) return null;
    if (!clientAgg.has(numId)) {
      const c = clientMap.get(numId);
      clientAgg.set(numId, {
        clientId: numId,
        fullName: c?.fullName || fallbackName || `عميل #${numId}`,
        company: c?.company || '',
        wilaya: c?.wilaya || '',
        status: normalizeClientStatus(c?.status || 'غير مؤكد'),
        totalEvents: 0,
        contacts: 0,
        programs: 0,
        devicesAdded: 0,
        issuesOpened: 0,
        issuesResolved: 0,
        requirements: 0,
        lastActivityMs: 0
      });
    }
    return clientAgg.get(numId);
  };

  const recordEvent = ({
    key,
    bucket,
    dtMs,
    clientId = null,
    clientName = '',
    devicesDelta = 0,
    actorName = '',
    actorRole = ''
  }) => {
    if (dtMs === null || dtMs < startMs || dtMs >= endExclusiveMs) return false;
    if (key && seenKeys.has(key)) return false;
    if (key) seenKeys.add(key);

    counters.totalEvents++;
    if (bucket === 'newClients') counters.newClientsCount++;
    else if (bucket === 'contacts') counters.contactsCount++;
    else if (bucket === 'programs') {
      counters.programsAddedCount++;
      counters.devicesAddedCount += Math.max(1, Number(devicesDelta) || 1);
    } else if (bucket === 'versionUpdates') counters.versionUpdatesCount++;
    else if (bucket === 'issuesOpened') counters.issuesOpenedCount++;
    else if (bucket === 'issuesResolved') counters.issuesResolvedCount++;
    else if (bucket === 'requirements') counters.requirementsCount++;

    let dayIdx = 0;
    if (periodType === 'monthly') {
      const dayNum = new Date(dtMs).getDate();
      const calcIdx = dayNum <= 7 ? 0 : dayNum <= 14 ? 1 : dayNum <= 21 ? 2 : dayNum <= 28 ? 3 : 4;
      dayIdx = Math.min(days.length - 1, Math.max(0, calcIdx));
    } else if (periodType === 'yearly') {
      dayIdx = Math.min(11, Math.max(0, new Date(dtMs).getMonth()));
    } else {
      dayIdx = Math.min(6, Math.max(0, Math.floor((dtMs - startMs) / DAY_MS)));
    }

    const dayEntry = days[dayIdx];
    if (dayEntry) {
      dayEntry.total++;
      if (bucket === 'contacts') dayEntry.contacts++;
      else if (bucket === 'programs' || bucket === 'versionUpdates') dayEntry.programs++;
      else if (bucket === 'issuesOpened') dayEntry.issuesOpened++;
      else if (bucket === 'issuesResolved') dayEntry.issuesResolved++;
      else if (bucket === 'requirements') dayEntry.requirements++;
      else if (bucket === 'newClients' || bucket === 'clientUpdates') dayEntry.clients++;
    }

    if (clientId) {
      const numCid = Number(clientId);
      activeClientIds.add(numCid);
      const cb = ensureClientBucket(numCid, clientName);
      if (cb) {
        cb.totalEvents++;
        if (bucket === 'contacts') cb.contacts++;
        else if (bucket === 'programs') {
          cb.programs++;
          cb.devicesAdded += Math.max(1, Number(devicesDelta) || 1);
        } else if (bucket === 'issuesOpened') cb.issuesOpened++;
        else if (bucket === 'issuesResolved') cb.issuesResolved++;
        else if (bucket === 'requirements') cb.requirements++;
        if (dtMs > cb.lastActivityMs) cb.lastActivityMs = dtMs;

        const w = (cb.wilaya || 'غير محدد').trim();
        wilayaAgg.set(w, (wilayaAgg.get(w) || 0) + 1);
      }
    }

    if (actorName && String(actorName).trim()) {
      const cleanActor = String(actorName).trim();
      if (!staffAgg.has(cleanActor)) {
        staffAgg.set(cleanActor, {
          actorName: cleanActor,
          role: String(actorRole || '').trim(),
          count: 0
        });
      }
      staffAgg.get(cleanActor).count++;
    }

    return true;
  };

  const recordedLiveActivities = [];

  // 1. Timeline activities stored in Firestore (users/{uid}/activities)
  (Array.isArray(activities) ? activities : []).forEach(act => {
    if (!act || !act.timestamp) return;
    if (isIgnoredActivity(act.type)) return;
    const cid = act.clientId ? Number(act.clientId) : null;
    if (wilayaScope !== 'all') {
      if (!cid || !clientIdSet.has(cid)) return;
    }
    const dtMs = parseDateMs(act.timestamp);
    if (dtMs === null || dtMs < startMs || dtMs >= endExclusiveMs) return;

    const info = classifyActivityType(act);
    const recorded = recordEvent({
      key: info.key,
      bucket: info.bucket,
      dtMs,
      clientId: cid,
      clientName: act.clientName || '',
      devicesDelta: info.devicesDelta || 0,
      actorName: act.userName || '',
      actorRole: act.userRole || ''
    });
    if (recorded && cid && info.key.startsWith('act:')) {
      recordedLiveActivities.push({
        cid,
        bucket: info.bucket,
        dateYmd: toLocalYmd(new Date(dtMs)),
        text: `${act.title || ''} ${act.description || ''}`
      });
    }
  });

  const hasMatchingLiveActivity = (cid, bucket, dateYmd, needle) => {
    if (!cid || recordedLiveActivities.length === 0) return false;
    const cleanNeedle = String(needle || '').trim();
    return recordedLiveActivities.some(entry =>
      entry.cid === cid &&
      entry.bucket === bucket &&
      (!dateYmd || entry.dateYmd === dateYmd) &&
      (!cleanNeedle || entry.text.includes(cleanNeedle))
    );
  };

  // 2. Client documents & subcollections stored in Firestore (programs, contacts, issues, requirements)
  clients.forEach(c => {
    if (!c || !c.id) return;
    const cid = Number(c.id);
    const createdMs = parseDateMs(c.startDate, c.id);
    if (createdMs !== null && createdMs >= startMs && createdMs < endExclusiveMs) {
      recordEvent({
        key: `client:${cid}`,
        bucket: 'newClients',
        dtMs: createdMs,
        clientId: cid,
        clientName: c.fullName
      });
    }

    (c.programs || []).forEach(p => {
      if (!p) return;
      const dtMs = parseDateMs(p.startDate || p.purchaseDate || p.createdAt || p.date, p.id);
      const ymd = dtMs !== null ? toLocalYmd(new Date(dtMs)) : '';
      const pName = p.programName || p.name || '';
      if (hasMatchingLiveActivity(cid, 'programs', ymd, pName)) return;
      recordEvent({
        key: `prog:${cid}:${p.id || pName}`,
        bucket: 'programs',
        dtMs,
        clientId: cid,
        clientName: c.fullName,
        devicesDelta: Math.max(1, Number(p.installationsCount) || 1)
      });
    });

    (c.contactHistory || c.contacts || []).forEach(h => {
      if (!h) return;
      const dtMs = parseDateMs(h.date || h.createdAt || h.timestamp, h.id);
      const ymd = dtMs !== null ? toLocalYmd(new Date(dtMs)) : '';
      if (hasMatchingLiveActivity(cid, 'contacts', ymd, h.note || h.type)) return;
      recordEvent({
        key: `contact:${cid}:${h.id || h.date || ymd}`,
        bucket: 'contacts',
        dtMs,
        clientId: cid,
        clientName: c.fullName
      });
    });

    (c.issues || []).forEach(iss => {
      if (!iss) return;
      const openMs = parseDateMs(iss.date || iss.createdAt, iss.id);
      const openYmd = openMs !== null ? toLocalYmd(new Date(openMs)) : '';
      if (!hasMatchingLiveActivity(cid, 'issuesOpened', openYmd, iss.title)) {
        recordEvent({
          key: `issue:${cid}:${iss.id || iss.title}`,
          bucket: 'issuesOpened',
          dtMs: openMs,
          clientId: cid,
          clientName: c.fullName
        });
      }
      const isResolved = iss.status === 'محلول' || iss.status === 'محلولة' || iss.status === 'مغلق' || iss.status === 'مغلقة' || iss.status === 'resolved' || iss.status === 'closed';
      if (isResolved) {
        const resMs = parseDateMs(iss.resolvedDate || iss.date || iss.createdAt, iss.id);
        const resYmd = resMs !== null ? toLocalYmd(new Date(resMs)) : '';
        if ((iss.resolvedDate || iss.date || iss.createdAt) && !hasMatchingLiveActivity(cid, 'issuesResolved', resYmd, iss.title)) {
          recordEvent({
            key: `issue_resolved:${cid}:${iss.id || iss.title}`,
            bucket: 'issuesResolved',
            dtMs: resMs,
            clientId: cid,
            clientName: c.fullName
          });
        }
      }
    });

    (c.requirements || []).forEach(req => {
      if (!req) return;
      const reqMs = parseDateMs(req.date, req.id);
      const reqYmd = reqMs !== null ? toLocalYmd(new Date(reqMs)) : '';
      if (hasMatchingLiveActivity(cid, 'requirements', reqYmd, req.title)) return;
      recordEvent({
        key: `req:${cid}:${req.id || req.title}`,
        bucket: 'requirements',
        dtMs: reqMs,
        clientId: cid,
        clientName: c.fullName
      });
    });
  });

  // 3. Completed or created client-linked tasks during the week
  (Array.isArray(tasks) ? tasks : []).forEach(task => {
    if (!task) return;
    const cid = task.clientId ? Number(task.clientId) : null;
    if (!cid) return;
    if (wilayaScope !== 'all' && !clientIdSet.has(cid)) return;
    const dtMs = parseDateMs(task.completedAt || task.updatedAt || task.createdAt);
    if (dtMs === null || dtMs < startMs || dtMs >= endExclusiveMs) return;
    recordEvent({
      key: `task:${task.id}`,
      bucket: task.status === 'مكتملة' || task.completedAt ? 'contacts' : 'clientUpdates',
      dtMs,
      clientId: cid,
      clientName: task.clientName || '',
      actorName: task.assignedStaffName || ''
    });
  });

  const confirmedClientsCount = [...activeClientIds].filter(cid => {
    const c = clientMap.get(cid);
    return c && isConfirmedClientStatus(c.status);
  }).length;

  const topClients = [...clientAgg.values()]
    .sort((a, b) =>
      b.totalEvents - a.totalEvents ||
      b.devicesAdded - a.devicesAdded ||
      b.contacts - a.contacts ||
      b.issuesResolved - a.issuesResolved
    )
    .slice(0, 12)
    .map(c => ({
      clientId: c.clientId,
      fullName: c.fullName,
      clientName: c.fullName,
      company: c.company,
      wilaya: c.wilaya,
      status: c.status,
      totalEvents: c.totalEvents,
      contacts: c.contacts,
      programs: c.programs,
      devicesAdded: c.devicesAdded,
      issuesOpened: c.issuesOpened,
      issuesResolved: c.issuesResolved,
      requirements: c.requirements,
      lastActivityAt: c.lastActivityMs ? new Date(c.lastActivityMs).toISOString() : ''
    }));

  const staffBreakdown = [...staffAgg.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const wilayaBreakdown = [...wilayaAgg.entries()]
    .map(([wilaya, count]) => ({ wilaya, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return {
    ...counters,
    activeClientsCount: activeClientIds.size,
    confirmedClientsCount,
    dailyBreakdown: days,
    topClients,
    staffBreakdown,
    wilayaBreakdown
  };
}

function buildWeeklyHighlights(curr, prev, bounds, periodType = 'weekly') {
  const highlights = [];
  const periodLabel = periodType === 'monthly' ? 'الشهر' : (periodType === 'yearly' ? 'السنة' : 'الأسبوع');
  const prevPeriodLabel = periodType === 'monthly' ? 'الشهر السابق' : (periodType === 'yearly' ? 'السنة السابقة' : 'الأسبوع السابق');

  if (curr.totalEvents === 0) {
    const rangeText = bounds.periodStartYmd ? `${bounds.periodStartYmd} إلى ${bounds.periodEndYmd}` : `${bounds.weekStartYmd} إلى ${bounds.weekEndYmd}`;
    highlights.push(`لا توجد أنشطة مسجلة للعملاء خلال ${periodLabel} (${rangeText}).`);
    return highlights;
  }

  const busiest = curr.dailyBreakdown.reduce((best, d) => (d.total > (best?.total || 0) ? d : best), null);
  if (busiest && busiest.total > 0) {
    if (periodType === 'monthly') {
      highlights.push(`ذروة النشاط الشهري كانت خلال ${busiest.label || busiest.dayNameAr} (${busiest.sublabel || busiest.dateYmd}) بإجمالي ${busiest.total} نشاطًا.`);
    } else if (periodType === 'yearly') {
      highlights.push(`أعلى شهور السنة نشاطاً كان شهر ${busiest.label || busiest.dayNameAr} بإجمالي ${busiest.total} نشاطًا.`);
    } else {
      highlights.push(`ذروة النشاط الأسبوعي كانت يوم ${busiest.label || busiest.dayNameAr} (${busiest.dateYmd}) بإجمالي ${busiest.total} نشاطًا.`);
    }
  }

  if (curr.topClients.length > 0) {
    const top = curr.topClients[0];
    highlights.push(`أكثر عميل تفاعلاً: ${top.fullName}${top.wilaya ? ` (${top.wilaya})` : ''} بـ ${top.totalEvents} أنشطة.`);
  }

  if (curr.programsAddedCount > 0 || curr.versionUpdatesCount > 0) {
    highlights.push(`النشاط التجاري: ${curr.programsAddedCount} برنامج جديد (${curr.devicesAddedCount} جهاز مرخص) و${curr.versionUpdatesCount} ترقية إصدار.`);
  }

  if (curr.issuesOpenedCount > 0 || curr.issuesResolvedCount > 0) {
    highlights.push(`الدعم الفني: ${curr.issuesOpenedCount} تذكرة مفتوحة خلال ${periodLabel} مقابل حل ${curr.issuesResolvedCount} تذكرة.`);
  }

  if (curr.contactsCount > 0) {
    highlights.push(`المتابعة والتواصل: ${curr.contactsCount} مكالمة وزيارة مسجلة مع ${curr.activeClientsCount} عميلًا نشطًا.`);
  }

  if (prev.totalEvents > 0) {
    const diff = curr.totalEvents - prev.totalEvents;
    const pct = Math.round((diff / prev.totalEvents) * 100);
    if (diff > 0) {
      highlights.push(`ارتفاع حجم النشاط بنسبة +${pct}% مقارنة بـ ${prevPeriodLabel} (${prev.totalEvents} نشاطًا).`);
    } else if (diff < 0) {
      highlights.push(`تراجع حجم النشاط بنسبة ${pct}% مقارنة بـ ${prevPeriodLabel} (${prev.totalEvents} نشاطًا).`);
    } else {
      highlights.push(`استقرار النشاط عند نفس مستوى ${prevPeriodLabel} (${prev.totalEvents} نشاطًا).`);
    }
  }

  return highlights.slice(0, 6);
}

/**
 * Main Client Activity Summary Report Builder (Weekly, Monthly, Yearly)
 */
export function buildWeeklyClientReport({
  clients = [],
  activities = [],
  tasks = [],
  periodType = 'weekly',
  weekOffset = 0,
  offset = null,
  referenceDate = new Date(),
  wilaya = 'all',
  source = 'firestore',
  generatedBy = ''
} = {}) {
  const safePeriodType = (periodType === 'monthly' || periodType === 'yearly') ? periodType : 'weekly';
  const effectiveOffset = offset !== null && offset !== undefined ? Number(offset) || 0 : (Number(weekOffset) || 0);
  const bounds = getPeriodBounds(safePeriodType, effectiveOffset, referenceDate);
  const wilayaScope = wilaya && wilaya !== 'all' ? String(wilaya).trim() : 'all';

  const safeClients = (Array.isArray(clients) ? clients : []).filter(Boolean);
  const filteredClients = wilayaScope === 'all'
    ? safeClients
    : safeClients.filter(c => String(c.wilaya || '').trim() === wilayaScope);

  const clientMap = new Map();
  filteredClients.forEach(c => {
    if (c && c.id !== undefined && c.id !== null) {
      clientMap.set(Number(c.id), c);
    }
  });
  const clientIdSet = new Set(clientMap.keys());

  const currentWindow = aggregateWindow({
    clients: filteredClients,
    clientMap,
    clientIdSet,
    wilayaScope,
    activities,
    tasks,
    startMs: bounds.periodStart.getTime(),
    endExclusiveMs: bounds.periodEndExclusive.getTime(),
    periodType: safePeriodType
  });

  const previousWindow = aggregateWindow({
    clients: filteredClients,
    clientMap,
    clientIdSet,
    wilayaScope,
    activities,
    tasks,
    startMs: bounds.prevPeriodStart.getTime(),
    endExclusiveMs: bounds.prevPeriodEndExclusive.getTime(),
    periodType: safePeriodType
  });

  const summary = {
    totalEvents: currentWindow.totalEvents,
    activeClientsCount: currentWindow.activeClientsCount,
    newClientsCount: currentWindow.newClientsCount,
    confirmedClientsCount: currentWindow.confirmedClientsCount,
    contactsCount: currentWindow.contactsCount,
    programsAddedCount: currentWindow.programsAddedCount,
    devicesAddedCount: currentWindow.devicesAddedCount,
    versionUpdatesCount: currentWindow.versionUpdatesCount,
    issuesOpenedCount: currentWindow.issuesOpenedCount,
    issuesResolvedCount: currentWindow.issuesResolvedCount,
    requirementsCount: currentWindow.requirementsCount,
    previousTotalEvents: previousWindow.totalEvents,
    previousActiveClientsCount: previousWindow.activeClientsCount,
    previousContactsCount: previousWindow.contactsCount,
    previousIssuesResolvedCount: previousWindow.issuesResolvedCount
  };

  return {
    id: buildWeeklyReportId(bounds.periodStartYmd, wilayaScope, safePeriodType),
    periodType: safePeriodType,
    weekOffset: bounds.offset,
    offset: bounds.offset,
    weekStart: bounds.periodStartYmd,
    weekEnd: bounds.periodEndYmd,
    periodStart: bounds.periodStartYmd,
    periodEnd: bounds.periodEndYmd,
    wilayaScope,
    source,
    generatedAt: new Date().toISOString(),
    generatedBy: String(generatedBy || '').trim(),
    summary,
    dailyBreakdown: currentWindow.dailyBreakdown,
    topClients: currentWindow.topClients,
    staffBreakdown: currentWindow.staffBreakdown,
    wilayaBreakdown: currentWindow.wilayaBreakdown,
    highlights: buildWeeklyHighlights(currentWindow, previousWindow, bounds, safePeriodType)
  };
}

export function getWeeklyReportFingerprint(report) {
  if (!report || typeof report !== 'object') return '';
  return JSON.stringify({
    id: report.id || '',
    periodType: report.periodType || 'weekly',
    weekStart: report.weekStart || '',
    weekEnd: report.weekEnd || '',
    wilayaScope: report.wilayaScope || 'all',
    summary: report.summary || {},
    dailyBreakdown: (report.dailyBreakdown || []).map(d => [d.dateYmd, d.total, d.contacts, d.programs, d.issuesOpened, d.issuesResolved, d.requirements, d.clients]),
    topClients: (report.topClients || []).map(c => [c.clientId, c.totalEvents, c.contacts, c.programs, c.devicesAdded, c.issuesOpened, c.issuesResolved, c.requirements]),
    staffBreakdown: (report.staffBreakdown || []).map(s => [s.actorName, s.count])
  });
}

export function formatWeeklyReportMarkdown(report, lang = 'ar') {
  if (!report) return '';
  const s = report.summary || {};
  const scopeLabel = report.wilayaScope === 'all'
    ? (lang === 'fr' ? 'Toutes les wilayas' : lang === 'en' ? 'All wilayas' : 'كل الولايات')
    : report.wilayaScope;
  const pType = report.periodType || 'weekly';

  if (lang === 'fr') {
    const reportTitleFr = pType === 'monthly'
      ? `Rapport mensuel d'activité clients — PROGILIC CRM`
      : (pType === 'yearly' ? `Rapport annuel d'activité clients — PROGILIC CRM` : `Rapport hebdomadaire d'activité clients — PROGILIC CRM`);
    const lines = [
      `# ${reportTitleFr}`,
      `- Période : ${report.weekStart} → ${report.weekEnd}`,
      `- Portée : ${scopeLabel}`,
      `- Source : Firestore (${report.generatedAt?.slice(0, 10) || ''})`,
      ``,
      `## Indicateurs clés`,
      `- Clients actifs : ${s.activeClientsCount ?? 0}`,
      `- Total d'activités : ${s.totalEvents ?? 0} (période préc. : ${s.previousTotalEvents ?? 0})`,
      `- Nouveaux clients : ${s.newClientsCount ?? 0}`,
      `- Appels et suivis : ${s.contactsCount ?? 0}`,
      `- Logiciels ajoutés : ${s.programsAddedCount ?? 0} (${s.devicesAddedCount ?? 0} appareils)`,
      `- Tickets ouverts / résolus : ${s.issuesOpenedCount ?? 0} / ${s.issuesResolvedCount ?? 0}`,
      `- Demandes de fonctionnalités : ${s.requirementsCount ?? 0}`,
      ``,
      `## Principaux clients actifs`
    ];
    if ((report.topClients || []).length === 0) {
      lines.push(`- Aucune activité client enregistrée sur cette période.`);
    } else {
      report.topClients.forEach((c, idx) => {
        lines.push(`${idx + 1}. ${c.fullName} (${c.wilaya || '—'}) — ${c.totalEvents} activité(s) · ${c.contacts} appel(s) · ${c.programs} logiciel(s) · ${c.issuesOpened}/${c.issuesResolved} tickets`);
      });
    }
    return lines.join('\n');
  }

  if (lang === 'en') {
    const reportTitleEn = pType === 'monthly'
      ? `Monthly Client Activity Summary Report — PROGILIC CRM`
      : (pType === 'yearly' ? `Yearly Client Activity Summary Report — PROGILIC CRM` : `Weekly Client Activity Summary Report — PROGILIC CRM`);
    const lines = [
      `# ${reportTitleEn}`,
      `- Period: ${report.weekStart} → ${report.weekEnd}`,
      `- Scope: ${scopeLabel}`,
      `- Source: Firestore (${report.generatedAt?.slice(0, 10) || ''})`,
      ``,
      `## Key Metrics`,
      `- Active Clients: ${s.activeClientsCount ?? 0}`,
      `- Total Activities: ${s.totalEvents ?? 0} (prev. period: ${s.previousTotalEvents ?? 0})`,
      `- New Clients: ${s.newClientsCount ?? 0}`,
      `- Calls & Follow-ups: ${s.contactsCount ?? 0}`,
      `- Licenses Added: ${s.programsAddedCount ?? 0} (${s.devicesAddedCount ?? 0} devices)`,
      `- Support Tickets Opened / Resolved: ${s.issuesOpenedCount ?? 0} / ${s.issuesResolvedCount ?? 0}`,
      `- Feature Requirements: ${s.requirementsCount ?? 0}`,
      ``,
      `## Most Active Clients`
    ];
    if ((report.topClients || []).length === 0) {
      lines.push(`- No client activity recorded for this period.`);
    } else {
      report.topClients.forEach((c, idx) => {
        lines.push(`${idx + 1}. ${c.fullName} (${c.wilaya || '—'}) — ${c.totalEvents} activity(ies) · ${c.contacts} call(s) · ${c.programs} program(s) · ${c.issuesOpened}/${c.issuesResolved} tickets`);
      });
    }
    return lines.join('\n');
  }

  const reportTitleAr = pType === 'monthly'
    ? `التقرير الشهري الملخص لنشاط العملاء — PROGILIC CRM`
    : (pType === 'yearly' ? `التقرير السنوي الملخص لنشاط العملاء — PROGILIC CRM` : `التقرير الأسبوعي الملخص لنشاط العملاء — PROGILIC CRM`);
  const lines = [
    `# ${reportTitleAr}`,
    `- الفترة: ${report.weekStart} → ${report.weekEnd}`,
    `- النطاق الجغرافي: ${scopeLabel}`,
    `- المصدر: قاعدة بيانات Firestore (${report.generatedAt?.slice(0, 10) || ''})`,
    ``,
    `## المؤشرات الرئيسية للفترة`,
    `- العملاء النشطون: ${s.activeClientsCount ?? 0}`,
    `- إجمالي الأنشطة المسجلة: ${s.totalEvents ?? 0} (الفترة السابقة: ${s.previousTotalEvents ?? 0})`,
    `- عملاء جدد: ${s.newClientsCount ?? 0}`,
    `- مكالمات ومتابعات: ${s.contactsCount ?? 0}`,
    `- برامج مضافة: ${s.programsAddedCount ?? 0} (${s.devicesAddedCount ?? 0} جهاز مرخص) · ترقيات إصدار: ${s.versionUpdatesCount ?? 0}`,
    `- تذاكر دعم مفتوحة / محلولة: ${s.issuesOpenedCount ?? 0} / ${s.issuesResolvedCount ?? 0}`,
    `- طلبات ميزات جديدة: ${s.requirementsCount ?? 0}`,
    ``
  ];

  if ((report.highlights || []).length > 0) {
    lines.push(`## أبرز الملاحظات`);
    report.highlights.forEach(h => lines.push(`- ${h}`));
    lines.push(``);
  }

  lines.push(`## أبرز العملاء تفاعلاً خلال الفترة`);
  if ((report.topClients || []).length === 0) {
    lines.push(`- لا توجد أنشطة عملاء مسجلة خلال هذه الفترة.`);
  } else {
    report.topClients.forEach((c, idx) => {
      lines.push(`${idx + 1}. ${c.fullName} (${c.wilaya || '—'}) — ${c.totalEvents} نشاط · تواصل: ${c.contacts} · برامج: ${c.programs} · تذاكر: ${c.issuesOpened} مفتوحة / ${c.issuesResolved} محلولة`);
    });
  }

  return lines.join('\n');
}

export function formatWeeklyReportCSV(report) {
  if (!report) return '';
  const s = report.summary || {};
  const pType = report.periodType || 'weekly';
  const reportTitleAr = pType === 'monthly'
    ? `التقرير الشهري لنشاط العملاء — PROGILIC CRM`
    : (pType === 'yearly' ? `التقرير السنوي لنشاط العملاء — PROGILIC CRM` : `التقرير الأسبوعي لنشاط العملاء — PROGILIC CRM`);

  let csv = '\uFEFF';
  csv += `${reportTitleAr}\n`;
  csv += `من,${report.weekStart},إلى,${report.weekEnd}\n`;
  csv += `النطاق,${report.wilayaScope === 'all' ? 'كل الولايات' : report.wilayaScope},المصدر,${report.source || 'firestore'}\n`;
  csv += `العملاء النشطون,${s.activeClientsCount ?? 0},إجمالي الأنشطة,${s.totalEvents ?? 0},المكالمات,${s.contactsCount ?? 0},البرامج المضافة,${s.programsAddedCount ?? 0},الأجهزة,${s.devicesAddedCount ?? 0},تذاكر مفتوحة,${s.issuesOpenedCount ?? 0},تذاكر محلولة,${s.issuesResolvedCount ?? 0}\n\n`;
  csv += `العميل,المؤسسة,الولاية,الحالة,إجمالي الأنشطة,المكالمات,البرامج,الأجهزة,تذاكر مفتوحة,تذاكر محلولة,المتطلبات,آخر نشاط\n`;

  (report.topClients || []).forEach(c => {
    const safeName = String(c.fullName || '').replace(/"/g, '""');
    const safeCompany = String(c.company || '').replace(/"/g, '""');
    const safeWilaya = String(c.wilaya || '').replace(/"/g, '""');
    csv += `"${safeName}","${safeCompany}","${safeWilaya}","${c.status || ''}",${c.totalEvents || 0},${c.contacts || 0},${c.programs || 0},${c.devicesAdded || 0},${c.issuesOpened || 0},${c.issuesResolved || 0},${c.requirements || 0},"${(c.lastActivityAt || '').slice(0, 10)}"\n`;
  });

  return csv;
}
