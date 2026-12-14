import { S, currentStaffUser } from '../state/store.js';
import { esc } from '../utils/index.js';
import { t } from '../utils/i18n.js';
import {
  getAllowedNotificationCategoriesForStaff
} from '../business/notificationPolicy.js';
import {
  detectDeviceInfo,
  getCurrentDevicePrefs,
  getOrCreatePushDeviceId,
  isEmbeddedInIframe,
  isPushApiSupported
} from '../business/notificationService.js';

function formatNotifTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    const diffMs = Date.now() - d.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return t('الآن');
    if (diffMin < 60) return t(`منذ ${diffMin} د`);
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return t(`منذ ${diffH} س`);
    const locale = S.lang === 'fr' ? 'fr-FR' : S.lang === 'en' ? 'en-US' : 'ar-DZ';
    return d.toLocaleDateString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return String(iso);
  }
}

function renderPushOnboardingBanner() {
  const deviceInfo = detectDeviceInfo();
  const perm = S.pushPermissionState || 'default';
  const subscribed = Boolean(S.pushSubscribedOnDevice);
  const cloudOk = S.pushCloudRegistered !== false;

  if (subscribed && perm === 'granted' && cloudOk) {
    return `
      <div class="ntf-status-banner ntf-status-ok">
        <div class="ntf-status-main">
          <span class="ntf-status-dot ok"></span>
          <div>
            <div class="ntf-status-title">${t('الإشعارات الفورية مفعلة على هذا الجهاز')} (<span dir="ltr">${esc(deviceInfo.deviceLabel)}</span>)</div>
            <div class="ntf-status-sub">${t('تصلك تنبيهات نظام التشغيل فوراً حتى عند إغلاق المنصة، ومقيدة تلقائياً بصلاحياتك الحالية.')}</div>
          </div>
        </div>
        <div class="ntf-status-actions">
          <button type="button" class="btn btn-outline btn-xs" onclick="triggerTestPushNotification()">${t('إرسال إشعار تجريبي')}</button>
        </div>
      </div>
    `;
  }

  if (perm === 'granted' && (!subscribed || !cloudOk)) {
    const syncReason = S.pushSyncError
      ? esc(t(S.pushSyncError))
      : esc(t('الإذن ممنوح في المتصفح لكن الجهاز غير مزامن مع قاعدة بيانات الإشعارات الفورية.'));
    return `
      <div class="ntf-status-banner ntf-status-warn">
        <div class="ntf-status-main">
          <span class="ntf-status-dot warn"></span>
          <div>
            <div class="ntf-status-title">${t('الجهاز بحاجة لمزامنة الإشعارات الفورية')} (<span dir="ltr">${esc(deviceInfo.deviceLabel)}</span>)</div>
            <div class="ntf-status-sub">${syncReason}</div>
          </div>
        </div>
        <div class="ntf-status-actions">
          <button type="button" class="btn btn-primary btn-xs" ${S.pushSyncBusy ? 'disabled' : ''} onclick="enablePushNotificationsHere()">
            ${S.pushSyncBusy ? t('جاري المزامنة...') : t('🔄 مزامنة وتفعيل الجهاز الآن')}
          </button>
        </div>
      </div>
    `;
  }

  if (deviceInfo.isIos && !deviceInfo.isStandalone) {
    return `
      <div class="ntf-status-banner ntf-status-warn">
        <div class="ntf-status-main">
          <span class="ntf-status-dot warn"></span>
          <div>
            <div class="ntf-status-title">${t('تفعيل إشعارات iPhone / iPad (iOS Safari)')}</div>
            <div class="ntf-status-sub">${t('يتطلب نظام Apple iOS تثبيت المنصة أولاً: اضغط زر المشاركة (Share) ثم اختر "إضافة إلى الشاشة الرئيسية" وافتح التطبيق من الأيقونة.')}</div>
          </div>
        </div>
      </div>
    `;
  }

  if (isEmbeddedInIframe() && perm !== 'granted') {
    const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';
    return `
      <div class="ntf-status-banner ntf-status-warn">
        <div class="ntf-status-main">
          <span class="ntf-status-dot warn"></span>
          <div>
            <div class="ntf-status-title">${t('تعمل المنصة الآن داخل نافذة المعاينة المضمنة (iframe)')}</div>
            <div class="ntf-status-sub">${t('المتصفحات (Chrome / Android / Safari) تمنع تفعيل إذن الإشعارات داخل الإطارات المضمنة حتى لو كانت مفعّلة في إعدادات المتصفح. افتح المنصة في تبويب مستقل لتفعيل الإشعارات الفورية.')}</div>
          </div>
        </div>
        <div class="ntf-status-actions">
          <a href="${esc(standaloneUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">${t('🚀 فتح المنصة في تبويب مستقل')}</a>
        </div>
      </div>
    `;
  }

  if (perm === 'denied') {
    return `
      <div class="ntf-status-banner ntf-status-err">
        <div class="ntf-status-main">
          <span class="ntf-status-dot err"></span>
          <div>
            <div class="ntf-status-title">${t('إذن الإشعارات محظور في متصفح هذا الجهاز')}</div>
            <div class="ntf-status-sub">${t('يرجى السماح بالإشعارات من أيقونة الإعدادات بجانب رابط الموقع في المتصفح ثم إعادة المحاولة.')}</div>
          </div>
        </div>
      </div>
    `;
  }

  if (!isPushApiSupported()) {
    return `
      <div class="ntf-status-banner ntf-status-warn">
        <div class="ntf-status-main">
          <span class="ntf-status-dot warn"></span>
          <div>
            <div class="ntf-status-title">${t('المتصفح الحالي لا يدعم إشعارات الدفع الخارجية')}</div>
            <div class="ntf-status-sub">${t('المتصفح الحالي لا يدعم إشعارات الخلفية (Web Push API). استخدم Chrome أو Edge أو Safari PWA للاستقبال خارج المتصفح.')}</div>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="ntf-status-banner ntf-status-cta">
      <div class="ntf-status-main">
        <span class="ntf-status-dot cta"></span>
        <div>
          <div class="ntf-status-title">${t('استقبل الإشعارات الفورية على جهازك حتى عند إغلاق المنصة')}</div>
          <div class="ntf-status-sub">${t('ستظهر لك فقط إشعارات الأقسام المصرح لك بها في CRM')} (<span dir="ltr">${esc(deviceInfo.platform)}</span>).</div>
        </div>
      </div>
      <div class="ntf-status-actions">
        <button type="button" class="btn btn-primary btn-xs" ${S.pushSyncBusy ? 'disabled' : ''} onclick="enablePushNotificationsHere()">
          ${S.pushSyncBusy ? t('جاري التفعيل...') : t('🔔 تفعيل إشعارات الجهاز')}
        </button>
        ${S.pwaInstallReady ? `<button type="button" class="btn btn-outline btn-xs" onclick="triggerPwaInstallPrompt()">${t('تثبيت كتطبيق PWA')}</button>` : ''}
      </div>
    </div>
  `;
}

export function renderNotificationCenterModal() {
  return renderNotificationSettingsModal();
}

export function renderNotificationSettingsModal() {
  const activeStaff = currentStaffUser;
  if (!activeStaff) {
    return `
      <div class="mhd">
        <div class="mt">${t('⚙️ إعدادات الإشعارات')}</div>
        <button class="mcl" onclick="closeModal()">✕</button>
      </div>
      <div style="padding:24px;text-align:center;color:var(--t2)">${t('يرجى تسجيل الدخول كموظف أولاً.')}</div>
    `;
  }

  const deviceInfo = detectDeviceInfo();
  const currentDeviceId = getOrCreatePushDeviceId();
  const prefs = getCurrentDevicePrefs();
  const allowedCategories = getAllowedNotificationCategoriesForStaff(activeStaff);
  const staffDevices = (S.pushDevices || []).filter(
    (d) => d && d.removed !== true && String(d.staffId || '') === String(activeStaff.id || '')
  );

  const inIframe = isEmbeddedInIframe();
  const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';
  const permLabel = inIframe && S.pushPermissionState !== 'granted'
    ? t('مقيّد داخل إطار المعاينة (افتح المنصة في تبويب مستقل)')
    : S.pushPermissionState === 'granted'
      ? t('مسموح (Granted)')
      : S.pushPermissionState === 'denied'
        ? t('محظور من المتصفح (Denied)')
        : S.pushPermissionState === 'unsupported'
          ? t('غير مدعوم في هذا المتصفح')
          : t('بانتظار التفعيل (Default)');

  return `
    <div class="mhd">
      <div class="ntf-modal-title-wrap">
        <div class="mt">${t('⚙️ إعدادات الإشعارات الفورية والأجهزة')}</div>
      </div>
      <button class="mcl" onclick="closeModal()">✕</button>
    </div>

    ${renderPushOnboardingBanner()}

    <div class="ntf-settings-grid">
      <div class="ntf-card">
        <div class="ntf-card-hd">
          <div>
            <div class="ntf-card-title">${t('📲 حالة هذا الجهاز')} (<span dir="ltr">${esc(deviceInfo.deviceLabel)}</span>)</div>
            <div class="ntf-card-sub">${t('حالة الإذن:')} <strong>${esc(permLabel)}</strong> · ${t('المستخدم النشط:')} <strong class="staff-name">${esc(activeStaff.fullName || activeStaff.name)}</strong></div>
            ${(S.pushCloudRegistered === false && S.pushSyncError) ? `<div class="ntf-sync-warn">${esc(t(S.pushSyncError))}</div>` : ''}
          </div>
          <div class="ntf-status-actions">
            ${(S.pushSubscribedOnDevice && S.pushCloudRegistered !== false) ? `
              <button type="button" class="btn btn-outline btn-xs" onclick="triggerTestPushNotification()">${t('إرسال إشعار تجريبي')}</button>
              <button type="button" class="btn btn-danger-soft btn-xs" ${S.pushSyncBusy ? 'disabled' : ''} onclick="disablePushNotificationsHere()">${t('إيقاف الإشعارات على هذا الجهاز')}</button>
            ` : `
              <button type="button" class="btn btn-primary btn-xs" ${S.pushSyncBusy ? 'disabled' : ''} onclick="enablePushNotificationsHere()">
                ${S.pushSyncBusy ? t('جاري التفعيل...') : (S.pushPermissionState === 'granted' ? t('🔄 مزامنة وتفعيل الجهاز الآن') : t('🔔 تفعيل إشعارات الدفع الآن'))}
              </button>
            `}
            ${(S.pwaInstallReady || (deviceInfo.isIos && !deviceInfo.isStandalone)) ? `
              <button type="button" class="btn btn-blue-soft btn-xs" onclick="triggerPwaInstallPrompt()">${t('تثبيت تطبيق PROGILIC PWA')}</button>
            ` : ''}
          </div>
        </div>
        <div class="ntf-os-notes">
          <span>📱 <strong>Android &amp; Windows &amp; macOS:</strong> ${t('تصلك الإشعارات على نظام التشغيل تلقائياً بعد التفعيل حتى مع إغلاق التبويب.')}</span>
          <span>🍏 <strong>iPhone / iPad (iOS 16.4+):</strong> ${t('استخدم Safari ← مشاركة ← "إضافة إلى الشاشة الرئيسية" لتفعيل استقبال إشعارات النظام.')}</span>
        </div>
      </div>

      <div class="ntf-card">
        <div class="ntf-card-title">${t('🔐 فئات الإشعارات المتاحة حسب صلاحياتك في CRM')}</div>
        <div class="ntf-card-sub">${t('تتزامن هذه القائمة تلقائياً مع صلاحيات حسابك: أي صلاحية يتم سحبها من الإدارة تتوقف إشعاراتها فوراً دون إمكانية تفعيلها.')}</div>
        <div class="ntf-pref-list">
          ${allowedCategories.length === 0 ? `
            <div class="ntf-empty-sub" style="padding:12px 0;">${t('لا توجد أقسام إشعارات مسموحة لصلاحيات هذا الحساب حالياً.')}</div>
          ` : allowedCategories.map((cat) => {
            const enabled = prefs[cat.id] !== false;
            return `
              <div class="ntf-pref-row">
                <div class="ntf-pref-info">
                  <div class="ntf-pref-title">${cat.icon} ${esc(t(cat.label))} <span class="ntf-perm-tag">${t('مصرح بها')}</span></div>
                  <div class="ntf-pref-desc">${esc(t(cat.desc))}</div>
                </div>
                <button type="button" class="ntf-switch ${enabled ? 'on' : ''}" role="switch" aria-checked="${enabled}" onclick="toggleNotifCategoryPref('${cat.id}')">
                  <span class="ntf-switch-knob"></span>
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="ntf-card">
        <div class="ntf-card-title">${t('🛡️ الخصوصية على شاشة القفل')}</div>
        <div class="ntf-pref-list">
          <div class="ntf-pref-row">
            <div class="ntf-pref-info">
              <div class="ntf-pref-title">${t('إخفاء الهواتف والأرقام المالية على شاشة قفل النظام')}</div>
              <div class="ntf-pref-desc">${t('يعرض إشعاراً مختصراً وآمناً على شاشة الهاتف أو الحاسوب دون كشف أرقام الهواتف أو مبالغ الكريدي للمارة.')}</div>
            </div>
            <button type="button" class="ntf-switch ${prefs.muteSensitiveOnLockScreen !== false ? 'on' : ''}" role="switch" aria-checked="${prefs.muteSensitiveOnLockScreen !== false}" onclick="toggleNotifPrefFlag('muteSensitiveOnLockScreen')">
              <span class="ntf-switch-knob"></span>
            </button>
          </div>
          <div class="ntf-pref-row">
            <div class="ntf-pref-info">
              <div class="ntf-pref-title">${t('تنبيه صوتي مع إشعارات النظام')}</div>
              <div class="ntf-pref-desc">${t('تشغيل صوت الإشعار الافتراضي عند وصول تنبيه جديد (حسب إعدادات عدم الإزعاج في جهازك).')}</div>
            </div>
            <button type="button" class="ntf-switch ${prefs.soundEnabled !== false ? 'on' : ''}" role="switch" aria-checked="${prefs.soundEnabled !== false}" onclick="toggleNotifPrefFlag('soundEnabled')">
              <span class="ntf-switch-knob"></span>
            </button>
          </div>
        </div>
      </div>

      <div class="ntf-card">
        <div class="ntf-card-title">${t(`💻 الأجهزة المرتبطة بحسابك (${staffDevices.length})`)}</div>
        <div class="ntf-card-sub">${t('عند تبديل الموظف على جهاز مشترك، ينفصل الاشتراك تلقائياً عن الموظف السابق لمنع تسرب أي تنبيهات.')}</div>
        <div class="ntf-device-list">
          ${staffDevices.length === 0 ? `
            <div class="ntf-empty-sub">${t('لا توجد أجهزة مسجلة لهذا الموظف بعد.')}</div>
          ` : staffDevices.map((d) => {
            const isThisDevice = d.id === currentDeviceId;
            const isHealthy = d.registrationHealthy !== false;
            const stateClass = d.active ? (isHealthy ? 'on' : 'warn') : 'off';
            const stateLabel = d.active ? (isHealthy ? t('نشط') : t('يحتاج إعادة ربط')) : t('موقوف');
            return `
              <div class="ntf-device-row">
                <div>
                  <div class="ntf-pref-title">
                    <span data-user-content="true">${esc(d.deviceLabel || d.platform || t('جهاز ويب'))}</span>
                    ${isThisDevice ? `<span class="ntf-perm-tag">${t('هذا الجهاز')}</span>` : ''}
                    <span class="ntf-device-state ${stateClass}">${stateLabel}</span>
                  </div>
                  <div class="ntf-pref-desc num">${t('آخر تحديث:')} ${esc(formatNotifTime(d.updatedAt))}</div>
                </div>
                <button type="button" class="btn btn-danger-soft btn-xs" onclick="removeRegisteredPushDevice('${esc(d.id)}')">${t('إزالة الجهاز')}</button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

