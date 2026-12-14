import { currentStaffUser, getActiveTenantId } from '../../state/store.js';
import { R } from '../../presentation/render-core.js';
import {
  enablePushOnCurrentDevice,
  disablePushOnCurrentDevice,
  saveNotificationPreferencesForDevice,
  sendTestPushForCurrentDevice,
  promptInstallPwaApp,
  removeRegisteredDeviceForStaff,
  getCurrentDevicePrefs,
  refreshLocalPushSubscriptionState,
  fetchPushDevicesViaApi
} from '../notificationService.js';
import { openModal } from './uiActions.js';

export function openNotificationCenter() {
  openNotificationSettings();
}

export function openNotificationSettings() {
  refreshLocalPushSubscriptionState().catch(() => {});
  const tenantId = getActiveTenantId();
  if (tenantId && tenantId !== 'offline-tenant') {
    fetchPushDevicesViaApi().then(() => R()).catch(() => {});
  }
  openModal('notificationSettings');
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
