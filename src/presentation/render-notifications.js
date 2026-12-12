import { S, currentStaffUser, hasPermission } from '../state/store.js';
import { esc } from '../utils/index.js';
import {
  NOTIFICATION_CATEGORIES,
  getAllowedNotificationCategoriesForStaff,
  filterNotificationsForStaff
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
    if (diffMin < 1) return 'الآن';
    if (diffMin < 60) return `منذ ${diffMin} د`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `منذ ${diffH} س`;
    return d.toLocaleDateString('ar-DZ', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return String(iso);
  }
}

function getCategoryMeta(catId) {
  return NOTIFICATION_CATEGORIES.find((c) => c.id === catId) || {
    id: catId || 'system',
    label: 'النظام',
    icon: '🔔'
  };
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
            <div class="ntf-status-title">الإشعارات الفورية مفعلة على هذا الجهاز (<span dir="ltr">${esc(deviceInfo.deviceLabel)}</span>)</div>
            <div class="ntf-status-sub">تصلك تنبيهات نظام التشغيل فوراً حتى عند إغلاق المنصة، ومقيدة تلقائياً بصلاحياتك الحالية.</div>
          </div>
        </div>
        <div class="ntf-status-actions">
          <button type="button" class="btn btn-outline btn-xs" onclick="triggerTestPushNotification()">إرسال إشعار تجريبي</button>
          <button type="button" class="btn btn-ghost btn-xs" onclick="openNotificationSettings()">إدارة الأجهزة والتفضيلات</button>
        </div>
      </div>
    `;
  }

  if (perm === 'granted' && (!subscribed || !cloudOk)) {
    const syncReason = S.pushSyncError
      ? esc(S.pushSyncError)
      : 'الإذن ممنوح في المتصفح لكن الجهاز غير مزامن مع قاعدة بيانات الإشعارات الفورية.';
    return `
      <div class="ntf-status-banner ntf-status-warn">
        <div class="ntf-status-main">
          <span class="ntf-status-dot warn"></span>
          <div>
            <div class="ntf-status-title">الجهاز بحاجة لمزامنة الإشعارات الفورية (<span dir="ltr">${esc(deviceInfo.deviceLabel)}</span>)</div>
            <div class="ntf-status-sub">${syncReason}</div>
          </div>
        </div>
        <div class="ntf-status-actions">
          <button type="button" class="btn btn-primary btn-xs" ${S.pushSyncBusy ? 'disabled' : ''} onclick="enablePushNotificationsHere()">
            ${S.pushSyncBusy ? 'جاري المزامنة...' : '🔄 مزامنة وتفعيل الجهاز الآن'}
          </button>
          <button type="button" class="btn btn-outline btn-xs" onclick="openNotificationSettings()">إعدادات الإشعارات</button>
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
            <div class="ntf-status-title">تفعيل إشعارات iPhone / iPad (iOS Safari)</div>
            <div class="ntf-status-sub">يتطلب نظام Apple iOS تثبيت المنصة أولاً: اضغط زر المشاركة (Share) ثم اختر "إضافة إلى الشاشة الرئيسية" وافتح التطبيق من الأيقونة.</div>
          </div>
        </div>
        <div class="ntf-status-actions">
          <button type="button" class="btn btn-outline btn-xs" onclick="openNotificationSettings()">التفاصيل والإعدادات</button>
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
            <div class="ntf-status-title">تعمل المنصة الآن داخل نافذة المعاينة المضمنة (iframe)</div>
            <div class="ntf-status-sub">المتصفحات (Chrome / Android / Safari) تمنع تفعيل إذن الإشعارات داخل الإطارات المضمنة حتى لو كانت مفعّلة في إعدادات المتصفح. افتح المنصة في تبويب مستقل لتفعيل الإشعارات الفورية.</div>
          </div>
        </div>
        <div class="ntf-status-actions">
          <a href="${esc(standaloneUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">🚀 فتح المنصة في تبويب مستقل</a>
          <button type="button" class="btn btn-outline btn-xs" onclick="openNotificationSettings()">إعدادات الإشعارات</button>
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
            <div class="ntf-status-title">إذن الإشعارات محظور في متصفح هذا الجهاز</div>
            <div class="ntf-status-sub">يرجى السماح بالإشعارات من أيقونة الإعدادات بجانب رابط الموقع في المتصفح ثم إعادة المحاولة.</div>
          </div>
        </div>
        <div class="ntf-status-actions">
          <button type="button" class="btn btn-outline btn-xs" onclick="openNotificationSettings()">إعدادات الإشعارات</button>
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
            <div class="ntf-status-title">تعمل الإشعارات داخل مركز الإشعارات بالمنصة فقط</div>
            <div class="ntf-status-sub">المتصفح الحالي لا يدعم إشعارات الخلفية (Web Push API). استخدم Chrome أو Edge أو Safari PWA للاستقبال خارج المتصفح.</div>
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
          <div class="ntf-status-title">استقبل الإشعارات الفورية على جهازك حتى عند إغلاق المنصة</div>
          <div class="ntf-status-sub">ستظهر لك فقط إشعارات الأقسام المصرح لك بها في CRM (<span dir="ltr">${esc(deviceInfo.platform)}</span>).</div>
        </div>
      </div>
      <div class="ntf-status-actions">
        <button type="button" class="btn btn-primary btn-xs" ${S.pushSyncBusy ? 'disabled' : ''} onclick="enablePushNotificationsHere()">
          ${S.pushSyncBusy ? 'جاري التفعيل...' : '🔔 تفعيل إشعارات الجهاز'}
        </button>
        ${S.pwaInstallReady ? `<button type="button" class="btn btn-outline btn-xs" onclick="triggerPwaInstallPrompt()">تثبيت كتطبيق PWA</button>` : ''}
      </div>
    </div>
  `;
}

export function renderNotificationCenterModal() {
  const activeStaff = currentStaffUser;
  if (!activeStaff) {
    return `
      <div class="mhd">
        <div class="mt">🔔 مركز الإشعارات</div>
        <button class="mcl" onclick="closeModal()">✕</button>
      </div>
      <div style="padding:24px;text-align:center;color:var(--t2)">يرجى اختيار حساب الموظف أولاً لعرض الإشعارات المطابقة لصلاحياته.</div>
    `;
  }

  const allowedCategories = getAllowedNotificationCategoriesForStaff(activeStaff);
  const allVisible = filterNotificationsForStaff(S.notifications || [], activeStaff);
  const unreadCount = allVisible.filter((n) => !n.isRead).length;

  const filterMode = S.notifFilter || 'all';
  const catFilter = S.notifCategoryFilter || 'all';
  const activeCatValid = catFilter === 'all' || allowedCategories.some((c) => c.id === catFilter);
  const effectiveCat = activeCatValid ? catFilter : 'all';

  const items = allVisible.filter((n) => {
    if (filterMode === 'unread' && n.isRead) return false;
    if (effectiveCat !== 'all' && n.category !== effectiveCat) return false;
    return true;
  });

  const staffDisplay = esc(activeStaff.fullName || activeStaff.name || 'الموظف');

  return `
    <div class="mhd">
      <div class="ntf-modal-title-wrap">
        <div class="mt">🔔 مركز الإشعارات الفوري</div>
        <span class="ntf-rbac-pill">مربوط بصلاحيات: ${staffDisplay} · ${unreadCount} غير مقروء</span>
      </div>
      <div class="ntf-header-actions">
        ${hasPermission('analytics.view') ? `
          <button type="button" class="btn btn-outline btn-xs" onclick="closeModal(); S.gi=true; R();">تنبيهات العملاء الذكية</button>
        ` : ''}
        <button type="button" class="btn btn-outline btn-xs" onclick="openNotificationSettings()">⚙️ إعدادات الدفع والأجهزة</button>
        <button class="mcl" onclick="closeModal()">✕</button>
      </div>
    </div>

    ${renderPushOnboardingBanner()}

    <div class="ntf-toolbar">
      <div class="ntf-filter-pills">
        <button type="button" class="ntf-chip ${filterMode === 'all' ? 'on' : ''}" onclick="setNotifFilter('notifFilter','all')">
          الكل (${allVisible.length})
        </button>
        <button type="button" class="ntf-chip ${filterMode === 'unread' ? 'on' : ''}" onclick="setNotifFilter('notifFilter','unread')">
          غير مقروء (${unreadCount})
        </button>
        ${allowedCategories.map((cat) => `
          <button type="button" class="ntf-chip ${effectiveCat === cat.id ? 'on' : ''}" onclick="setNotifFilter('notifCategoryFilter','${cat.id}')">
            <span>${cat.icon}</span>
            <span>${esc(cat.label)}</span>
          </button>
        `).join('')}
        ${effectiveCat !== 'all' ? `
          <button type="button" class="ntf-chip" onclick="setNotifFilter('notifCategoryFilter','all')">عرض كل الأقسام ✕</button>
        ` : ''}
      </div>

      ${unreadCount > 0 ? `
        <button type="button" class="btn btn-ghost btn-xs" onclick="markAllNotificationsRead()">✓ تحديد الكل كمقروء</button>
      ` : ''}
    </div>

    <div class="ntf-list">
      ${items.length === 0 ? `
        <div class="ntf-empty">
          <div class="ntf-empty-ico">🔕</div>
          <div class="ntf-empty-title">لا توجد إشعارات مطابقة حالياً</div>
          <div class="ntf-empty-sub">
            ${allowedCategories.length === 0
              ? 'حسابك لا يمتلك حالياً صلاحيات عرض للأقسام المرتبطة بالإشعارات. ستظهر الإشعارات تلقائياً فور منح الصلاحيات من الإدارة.'
              : 'أي نشاط جديد في الأقسام المصرح لك بها داخل PROGILIC CRM سيظهر هنا ويُرسل إلى أجهزتك المفعلة.'}
          </div>
        </div>
      ` : items.map((n) => {
        const meta = getCategoryMeta(n.category);
        const prioBadge = n.priority === 'urgent'
          ? '<span class="ntf-prio urgent">عاجل</span>'
          : (n.priority === 'high' ? '<span class="ntf-prio high">مهم</span>' : '');
        return `
          <div class="ntf-item ${n.isRead ? 'read' : 'unread'}" onclick="openNotificationTarget('${esc(n.id)}')">
            <div class="ntf-item-ico">${meta.icon}</div>
            <div class="ntf-item-body">
              <div class="ntf-item-head">
                <span class="ntf-item-title">${esc(n.displayTitle || n.title)}</span>
                ${prioBadge}
                ${!n.isRead ? '<span class="ntf-unread-dot" title="غير مقروء"></span>' : ''}
              </div>
              <div class="ntf-item-desc">${esc(n.displayBody || n.safeBody || n.body)}</div>
              <div class="ntf-item-meta">
                <span>${esc(meta.label)}</span>
                <span>•</span>
                <span>${esc(n.actorName || 'النظام')}</span>
                <span>•</span>
                <span class="num">${esc(formatNotifTime(n.createdAt))}</span>
              </div>
            </div>
            <div class="ntf-item-acts" onclick="event.stopPropagation()">
              ${!n.isRead ? `
                <button type="button" class="btn btn-ghost btn-xs" title="تحديد كمقروء" onclick="markNotificationRead('${esc(n.id)}')">✓</button>
              ` : ''}
              <button type="button" class="btn btn-ghost btn-xs" title="إخفاء الإشعار" onclick="dismissNotification('${esc(n.id)}')">✕</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderNotificationSettingsModal() {
  const activeStaff = currentStaffUser;
  if (!activeStaff) {
    return `
      <div class="mhd">
        <div class="mt">⚙️ إعدادات الإشعارات</div>
        <button class="mcl" onclick="closeModal()">✕</button>
      </div>
      <div style="padding:24px;text-align:center;color:var(--t2)">يرجى تسجيل الدخول كموظف أولاً.</div>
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
    ? 'مقيّد داخل إطار المعاينة (افتح المنصة في تبويب مستقل)'
    : S.pushPermissionState === 'granted'
      ? 'مسموح (Granted)'
      : S.pushPermissionState === 'denied'
        ? 'محظور من المتصفح (Denied)'
        : S.pushPermissionState === 'unsupported'
          ? 'غير مدعوم في هذا المتصفح'
          : 'بانتظار التفعيل (Default)';

  return `
    <div class="mhd">
      <div class="ntf-modal-title-wrap">
        <button type="button" class="btn btn-ghost btn-xs" onclick="openNotificationCenter()">← مركز الإشعارات</button>
        <div class="mt">⚙️ إعدادات الإشعارات الفورية والأجهزة</div>
      </div>
      <button class="mcl" onclick="closeModal()">✕</button>
    </div>

    <div class="ntf-settings-grid">
      ${inIframe && S.pushPermissionState !== 'granted' ? `
        <div class="ntf-status-banner ntf-status-warn" style="margin-bottom:0">
          <div class="ntf-status-main">
            <span class="ntf-status-dot warn"></span>
            <div>
              <div class="ntf-status-title">ملاحظة مهمة: التطبيق مفتوح داخل إطار معاينة مضمن (iframe)</div>
              <div class="ntf-status-sub">حتى مع السماح بالإشعارات في Chrome، يفرض المتصفح حظراً على طلب إذن الإشعارات داخل الإطارات المضمنة. اضغط على الزر لفتح المنصة في تبويب مستقل على رابطها المباشر، ثم فعّل الإشعارات هناك.</div>
            </div>
          </div>
          <div class="ntf-status-actions">
            <a href="${esc(standaloneUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">🚀 فتح في تبويب مستقل</a>
          </div>
        </div>
      ` : ''}
      <div class="ntf-card">
        <div class="ntf-card-hd">
          <div>
            <div class="ntf-card-title">📲 حالة هذا الجهاز (<span dir="ltr">${esc(deviceInfo.deviceLabel)}</span>)</div>
            <div class="ntf-card-sub">حالة الإذن: <strong>${esc(permLabel)}</strong> · المستخدم النشط: <strong>${esc(activeStaff.fullName || activeStaff.name)}</strong></div>
            ${(S.pushCloudRegistered === false && S.pushSyncError) ? `<div class="ntf-sync-warn">${esc(S.pushSyncError)}</div>` : ''}
          </div>
          <div class="ntf-status-actions">
            ${(S.pushSubscribedOnDevice && S.pushCloudRegistered !== false) ? `
              <button type="button" class="btn btn-outline btn-xs" onclick="triggerTestPushNotification()">إرسال إشعار تجريبي</button>
              <button type="button" class="btn btn-danger-soft btn-xs" ${S.pushSyncBusy ? 'disabled' : ''} onclick="disablePushNotificationsHere()">إيقاف الإشعارات على هذا الجهاز</button>
            ` : `
              <button type="button" class="btn btn-primary btn-xs" ${S.pushSyncBusy ? 'disabled' : ''} onclick="enablePushNotificationsHere()">
                ${S.pushSyncBusy ? 'جاري التفعيل...' : (S.pushPermissionState === 'granted' ? '🔄 مزامنة وتفعيل الجهاز الآن' : '🔔 تفعيل إشعارات الدفع الآن')}
              </button>
            `}
            ${(S.pwaInstallReady || (deviceInfo.isIos && !deviceInfo.isStandalone)) ? `
              <button type="button" class="btn btn-blue-soft btn-xs" onclick="triggerPwaInstallPrompt()">تثبيت تطبيق PROGILIC PWA</button>
            ` : ''}
          </div>
        </div>
        <div class="ntf-os-notes">
          <span>📱 <strong>Android & Windows & macOS:</strong> تصلك الإشعارات على نظام التشغيل تلقائياً بعد التفعيل حتى مع إغلاق التبويب.</span>
          <span>🍏 <strong>iPhone / iPad (iOS 16.4+):</strong> استخدم Safari ← مشاركة ← "إضافة إلى الشاشة الرئيسية" لتفعيل استقبال إشعارات النظام.</span>
        </div>
      </div>

      <div class="ntf-card">
        <div class="ntf-card-title">🔐 فئات الإشعارات المتاحة حسب صلاحياتك في CRM</div>
        <div class="ntf-card-sub">تتزامن هذه القائمة تلقائياً مع صلاحيات حسابك: أي صلاحية يتم سحبها من الإدارة تتوقف إشعاراتها فوراً دون إمكانية تفعيلها.</div>
        <div class="ntf-pref-list">
          ${allowedCategories.length === 0 ? `
            <div class="ntf-empty-sub" style="padding:12px 0;">لا توجد أقسام إشعارات مسموحة لصلاحيات هذا الحساب حالياً.</div>
          ` : allowedCategories.map((cat) => {
            const enabled = prefs[cat.id] !== false;
            return `
              <div class="ntf-pref-row">
                <div class="ntf-pref-info">
                  <div class="ntf-pref-title">${cat.icon} ${esc(cat.label)} <span class="ntf-perm-tag">مصرح بها</span></div>
                  <div class="ntf-pref-desc">${esc(cat.desc)}</div>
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
        <div class="ntf-card-title">🛡️ الخصوصية على شاشة القفل</div>
        <div class="ntf-pref-list">
          <div class="ntf-pref-row">
            <div class="ntf-pref-info">
              <div class="ntf-pref-title">إخفاء الهواتف والأرقام المالية على شاشة قفل النظام</div>
              <div class="ntf-pref-desc">يعرض إشعاراً مختصراً وآمناً على شاشة الهاتف أو الحاسوب دون كشف أرقام الهواتف أو مبالغ الكريدي للمارة.</div>
            </div>
            <button type="button" class="ntf-switch ${prefs.muteSensitiveOnLockScreen !== false ? 'on' : ''}" role="switch" aria-checked="${prefs.muteSensitiveOnLockScreen !== false}" onclick="toggleNotifPrefFlag('muteSensitiveOnLockScreen')">
              <span class="ntf-switch-knob"></span>
            </button>
          </div>
          <div class="ntf-pref-row">
            <div class="ntf-pref-info">
              <div class="ntf-pref-title">تنبيه صوتي مع إشعارات النظام</div>
              <div class="ntf-pref-desc">تشغيل صوت الإشعار الافتراضي عند وصول تنبيه جديد (حسب إعدادات عدم الإزعاج في جهازك).</div>
            </div>
            <button type="button" class="ntf-switch ${prefs.soundEnabled !== false ? 'on' : ''}" role="switch" aria-checked="${prefs.soundEnabled !== false}" onclick="toggleNotifPrefFlag('soundEnabled')">
              <span class="ntf-switch-knob"></span>
            </button>
          </div>
        </div>
      </div>

      <div class="ntf-card">
        <div class="ntf-card-title">💻 الأجهزة المرتبطة بحسابك (${staffDevices.length})</div>
        <div class="ntf-card-sub">عند تبديل الموظف على جهاز مشترك، ينفصل الاشتراك تلقائياً عن الموظف السابق لمنع تسرب أي تنبيهات.</div>
        <div class="ntf-device-list">
          ${staffDevices.length === 0 ? `
            <div class="ntf-empty-sub">لا توجد أجهزة مسجلة لهذا الموظف بعد.</div>
          ` : staffDevices.map((d) => {
            const isThisDevice = d.id === currentDeviceId;
            const isHealthy = d.registrationHealthy !== false;
            const stateClass = d.active ? (isHealthy ? 'on' : 'warn') : 'off';
            const stateLabel = d.active ? (isHealthy ? 'نشط' : 'يحتاج إعادة ربط') : 'موقوف';
            return `
              <div class="ntf-device-row">
                <div>
                  <div class="ntf-pref-title">
                    ${esc(d.deviceLabel || d.platform || 'جهاز ويب')}
                    ${isThisDevice ? '<span class="ntf-perm-tag">هذا الجهاز</span>' : ''}
                    <span class="ntf-device-state ${stateClass}">${stateLabel}</span>
                  </div>
                  <div class="ntf-pref-desc num">آخر تحديث: ${esc(formatNotifTime(d.updatedAt))}</div>
                </div>
                <button type="button" class="btn btn-danger-soft btn-xs" onclick="removeRegisteredPushDevice('${esc(d.id)}')">إزالة الجهاز</button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}
