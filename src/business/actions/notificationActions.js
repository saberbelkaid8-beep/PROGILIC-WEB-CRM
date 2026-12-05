import { S, currentStaffUser, updateState, getActiveTenantId } from '../../state/store.js';
import { R } from '../../presentation/render-core.js';
import {
  enablePushOnCurrentDevice,
  disablePushOnCurrentDevice,
  saveNotificationPreferencesForDevice,
  sendTestPushForCurrentDevice,
  promptInstallPwaApp,
  removeRegisteredDeviceForStaff,
  markNotificationAsReadInCloud,
  markAllVisibleNotificationsAsRead,
  dismissNotificationForCurrentStaff,
  handleNotificationDeepLink,
  getCurrentDevicePrefs,
  refreshLocalPushSubscriptionState
} from '../notificationService.js';
import { getPushDevicesForTenant, getNotificationsForTenant } from '../../firebase/service.js';
import { openModal } from './uiActions.js';
import { showToast } from '../../utils/toast.js';

export function openNotificationCenter() {
  refreshLocalPushSubscriptionState().catch(() => {});
  const tenantId = getActiveTenantId();
  if (tenantId && tenantId !== 'offline-tenant') {
    getNotificationsForTenant(tenantId, 60).then((notifs) => {
      if (Array.isArray(notifs)) {
        updateState({ notifications: notifs });
        R();
      }
    }).catch(() => {});
  }
  openModal('notificationCenter');
}

export function openNotificationSettings() {
  refreshLocalPushSubscriptionState().catch(() => {});
  const tenantId = getActiveTenantId();
  if (tenantId && tenantId !== 'offline-tenant') {
    getPushDevicesForTenant(tenantId).then((devices) => {
      if (Array.isArray(devices)) {
        updateState({ pushDevices: devices });
        R();
      }
    }).catch(() => {});
  }
  openModal('notificationSettings');
}

export function setNotifFilter(key, val) {
  if (!['notifFilter', 'notifCategoryFilter'].includes(key)) return;
  updateState({ [key]: val });
  R();
}

export async function markNotificationRead(notificationId) {
  await markNotificationAsReadInCloud(notificationId);
  R();
}

export async function markAllNotificationsRead() {
  const count = await markAllVisibleNotificationsAsRead();
  if (count > 0) {
    showToast(`تم تحديد ${count} إشعار كمقروء ✓`, 'success');
  }
  R();
}

export async function dismissNotification(notificationId) {
  await dismissNotificationForCurrentStaff(notificationId);
  R();
}

export async function openNotificationTarget(notificationId) {
  const item = (S.notifications || []).find((n) => n && n.id === notificationId);
  if (!item) return;
  await markNotificationAsReadInCloud(notificationId);
  await handleNotificationDeepLink({
    view: item.deepLinkView,
    clientId: item.clientId,
    tab: item.deepLinkTab,
    entityId: item.entityId,
    notifId: item.id
  });
}

export async function enablePushNotificationsHere() {
  await enablePushOnCurrentDevice({}, { silent: false });
  R();
}

export async function disablePushNotificationsHere() {
  await disablePushOnCurrentDevice({ unsubscribeBrowser: true, silent: false });
  R();
}

export async function toggleNotifCategoryPref(categoryId) {
  if (!currentStaffUser) return;
  const prefs = getCurrentDevicePrefs();
  const nextVal = prefs[categoryId] === false;
  await saveNotificationPreferencesForDevice({ [categoryId]: nextVal });
  R();
}

export async function toggleNotifPrefFlag(flagKey) {
  if (!['muteSensitiveOnLockScreen', 'soundEnabled'].includes(flagKey)) return;
  const prefs = getCurrentDevicePrefs();
  const nextVal = prefs[flagKey] === false;
  await saveNotificationPreferencesForDevice({ [flagKey]: nextVal });
  R();
}

export async function triggerTestPushNotification() {
  await sendTestPushForCurrentDevice();
  R();
}

export async function triggerPwaInstallPrompt() {
  await promptInstallPwaApp();
  R();
}

export async function removeRegisteredPushDevice(deviceId) {
  await removeRegisteredDeviceForStaff(deviceId);
  R();
}
