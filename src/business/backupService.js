/**
 * PROGILIC CRM v3 - Automated Local Backup System
 * Manages client snapshot history, automatic 24-hour schedules,
 * keeping the last 30 snapshots, restore safeguards, and JSON export.
 */

import { saveBackup, getBackups, deleteBackup } from './idbStorage.js';
import { S, clients, setClients, updateState } from '../state/store.js';
import {
  logActivity,
  ActivityType,
  enqueuePendingBackupMirror,
  removePendingBackupMirror,
  markBackupMirrorPermanentlyFailed
} from './timelineService.js';
import { saveTenantBackup } from '../firebase/service.js';
import { showToast } from '../utils/toast.js';

export function buildBackupMirrorPayload(backup) {
  const cleanId = String(backup?.id || '').trim();
  return {
    ...backup,
    id: cleanId,
    clientCount: Array.isArray(backup?.clients) ? backup.clients.length : Number(backup?.clientCount || 0) || 0,
    clients: Array.isArray(backup?.clients) && backup.clients.length <= 250 ? backup.clients : []
  };
}

export async function mirrorBackupOrQueue(uid, backup, saveTenantBackupFn = saveTenantBackup) {
  const cleanBackupId = String(backup?.id || '').trim();
  if (!uid || !cleanBackupId) {
    return { mirrored: false, queued: false, permanent: true, storageFailed: false, backupId: '' };
  }

  const mirrorPayload = buildBackupMirrorPayload(backup);
  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  const isQuotaBlocked = Boolean(S.quotaExceeded || globalThis?.__progilicFirestoreQuotaExceeded);

  if (isOnline && !isQuotaBlocked && typeof saveTenantBackupFn === 'function') {
    try {
      await saveTenantBackupFn(uid, mirrorPayload);
      await removePendingBackupMirror(uid, cleanBackupId);
      return { mirrored: true, queued: false, permanent: false, storageFailed: false, backupId: cleanBackupId };
    } catch (err) {
      const code = String(err?.code || err?.classification || '').toLowerCase();
      const status = Number(err?.status || err?.statusCode || 0);
      const isPermanent = code === 'permission-denied' || code === 'invalid-argument' || status === 400 || status === 403;
      if (isPermanent) {
        console.warn('[Backup] Permanent cloud backup mirror failure:', err);
        await removePendingBackupMirror(uid, cleanBackupId);
        await markBackupMirrorPermanentlyFailed(uid, cleanBackupId, err?.code || err?.message || 'PERMANENT_REJECTED');
        return { mirrored: false, queued: false, permanent: true, storageFailed: false, backupId: cleanBackupId, error: err };
      }
      console.warn('[Backup] Transient cloud backup mirror failure; queueing offline mirror:', err);
    }
  }

  const queueRes = await enqueuePendingBackupMirror(uid, mirrorPayload);
  return {
    mirrored: false,
    queued: Boolean(queueRes?.ok),
    permanent: false,
    storageFailed: !queueRes?.ok,
    backupId: cleanBackupId,
    error: queueRes?.error || ''
  };
}

/**
 * Creates a snapshot backup and handles rolling 30-backup cleanup.
 * 
 * @param {string} uid User UID
 * @param {string} reason Reason/Trigger description in Arabic
 * @param {Array} clientsList Current in-memory clients
 * @param {object} stats Current pre-aggregated statistics
 * @param {number} nid Current ID sequence number
 * @returns {Promise<object>} The created backup object
 */
export async function createSnapshotBackup(uid, reason, clientsList, stats, nid) {
  if (!uid) {
    console.error("[Backup] Cannot create backup without active user UID");
    return null;
  }

  // Deep clone to isolate snapshot data from future state mutations
  const clientsCopy = JSON.parse(JSON.stringify(clientsList || []));
  const statsCopy = JSON.parse(JSON.stringify(stats || {}));

  const backup = {
    id: `bak_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
    timestamp: new Date().toISOString(),
    reason,
    clients: clientsCopy,
    stats: statsCopy,
    nid: nid || 100,
    version: 3
  };

  try {
    await saveBackup(uid, backup);
    console.log(`[Backup] Created snapshot "${reason}" with ID: ${backup.id}`);
    
    // Prune backups beyond the rolling limit of 30
    await pruneOldBackups(uid);

    return backup;
  } catch (err) {
    console.error("[Backup] Failed to save snapshot to IndexedDB:", err);
    return null;
  }
}

/**
 * Checks and triggers periodic backup if 24 hours have elapsed since last backup.
 */
export async function checkAndTriggerPeriodicBackup(uid, clientsList, stats, nid) {
  if (!uid) return;
  try {
    const list = await getBackups(uid);
    let shouldBackup = false;
    let reason = "نسخ احتياطي دوري تلقائي";

    if (list.length === 0) {
      shouldBackup = true;
      reason = "نسخ احتياطي تلقائي أولى للبيانات";
    } else {
      const lastBackup = list[0]; // already sorted descending by timestamp
      const elapsedMs = Date.now() - new Date(lastBackup.timestamp).getTime();
      const hoursElapsed = elapsedMs / (1000 * 60 * 60);

      if (hoursElapsed >= 24) {
        shouldBackup = true;
        reason = `نسخ احتياطي دوري تلقائي (${Math.round(hoursElapsed)} ساعة)`;
      }
    }

    if (shouldBackup) {
      await createSnapshotBackup(uid, reason, clientsList, stats, nid);
    }
  } catch (err) {
    console.warn("[Backup] Failed checking periodic backup eligibility:", err);
  }
}

/**
 * Prunes rolling backups for a user, keeping only the 30 newest items.
 */
async function pruneOldBackups(uid) {
  try {
    const list = await getBackups(uid); // Sorted newest first
    if (list.length > 30) {
      const toDelete = list.slice(30);
      console.log(`[Backup Pruning] Deleting ${toDelete.length} old backups...`);
      for (const item of toDelete) {
        await deleteBackup(uid, item.id);
      }
    }
  } catch (err) {
    console.error("[Backup Pruning] Failed during cleanup of old items:", err);
  }
}

/**
 * Restores CRM state from a specific local backup snapshot,
 * with a pre-restore auto-snapshot safety safeguard.
 */
export async function restoreFromBackup(uid, backupId) {
  if (!uid) {
    showToast("لا يوجد مستخدم نشط للقيام بالاسترجاع.", "error");
    return false;
  }

  const cleanRequestedId = String(backupId || '').trim();
  if (!cleanRequestedId) {
    showToast("معرف النسخة الاحتياطية غير صالح.", "error");
    return false;
  }

  try {
    const list = await getBackups(uid);
    const targetBackup = list.find(b => b && String(b.id) === cleanRequestedId);
    const effectiveBackupId = String(targetBackup?.id || '').trim();
    if (!targetBackup || !effectiveBackupId) {
      showToast("لم يتم العثور على النسخة الاحتياطية المحددة.", "error");
      return false;
    }

    // Safeguard Snapshot: Back up the current active state first before overwriting!
    await createSnapshotBackup(
      uid, 
      `نسخ احتياطي تلقائي وقائي (قبل استرجاع نسخة ${targetBackup.reason})`, 
      clients, 
      S.stats, 
      S.nid
    );

    // Deep copy data from backup to state
    const restoredClients = JSON.parse(JSON.stringify(targetBackup.clients || []));
    const restoredStats = JSON.parse(JSON.stringify(targetBackup.stats || {}));
    const restoredNid = targetBackup.nid || 100;

    // Apply to UI state
    setClients(restoredClients);
    updateState({
      nid: restoredNid,
      stats: restoredStats
    });

    // Ensure backup doc exists in Firestore (or durable offline mirror queue) BEFORE logging/dispatching BACKUP_RESTORED
    const mirrorRes = await mirrorBackupOrQueue(uid, { ...targetBackup, id: effectiveBackupId }, saveTenantBackup);

    if (mirrorRes.storageFailed) {
      updateState({ timelineCloudStatus: 'storage-failed' });
      showToast("تم استرجاع البيانات محلياً، لكن تعذر حفظ مرآة النسخة أو تجهيزها للمزامنة في التخزين الدائم للمتصفح.", "error");
      return true;
    }

    if (mirrorRes.permanent) {
      await logActivity(
        null,
        ActivityType.BACKUP_RESTORED,
        "استرجاع نسخة احتياطية",
        `تم استرجاع النظام محلياً إلى النسخة المؤرشفة: ${targetBackup.reason} (لم تُرفع للسحابة).`,
        'local',
        { backupId: effectiveBackupId, backupTimestamp: targetBackup.timestamp, backupMirrorPermanentError: true }
      );
      showToast("تم استرجاع النسخة محلياً، لكن بقيت محلية فقط ولم تُرفع إلى السحابة؛ لن يتم إرسال إشعار.", "error");
      return true;
    }

    await logActivity(
      null,
      ActivityType.BACKUP_RESTORED,
      "استرجاع نسخة احتياطية",
      `تم استرجاع النظام بنجاح إلى النسخة المؤرشفة: ${targetBackup.reason}`,
      mirrorRes.mirrored ? 'restore' : 'local',
      { backupId: effectiveBackupId, backupTimestamp: targetBackup.timestamp }
    );

    if (S.timelineCloudStatus === 'storage-failed') {
      showToast("تم استرجاع البيانات محلياً، لكن تعذر حفظ سجل النشاط للمزامنة في التخزين الدائم.", "error");
    } else {
      showToast("تم استرجاع النسخة الاحتياطية والبيانات بنجاح! تم حفظ نسخة من حالتك السابقة تلقائياً.", "success");
    }
    return true;
  } catch (err) {
    console.error("[Backup Restore] Critical failure during restore:", err);
    showToast("فشل استرجاع النسخة الاحتياطية: " + err.message, "error");
    return false;
  }
}

/**
 * Exports a specific backup record as a JSON file download.
 */
export function downloadBackupJSON(backup, format = 'json') {
  try {
    const isDum = format === 'dum' || format === 'dump';
    const payload = JSON.stringify(backup, null, 2);
    const mime = isDum ? 'application/octet-stream' : 'application/json';
    const ext = isDum ? 'dum' : 'json';
    const blob = new Blob([payload], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    
    // Clean friendly filename
    const dateStr = new Date(backup.timestamp).toISOString().split('T')[0];
    a.href = url;
    a.download = `progilic-backup-${dateStr}-${backup.id}.${ext}`;
    
    document.body.appendChild(a);
    a.click();
    
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
    showToast("تم تصدير ملف النسخة الاحتياطية بنجاح.");
  } catch (err) {
    showToast("فشل تصدير النسخة الاحتياطية: " + err.message, "error");
  }
}
