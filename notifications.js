
function openNotificationsModal() {
    syncNotificationSettingsUI();
    const modal = document.getElementById('notificationsModal');
    if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }
}

function closeNotificationsModal() {
    const modal = document.getElementById('notificationsModal');
    if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
    }
}

/* =========================================================================
   نظام الإشعارات في شريط الإشعارات والتذكيرات الروحانية اليومية (وصالك)
   - إشعار وقت كل صلاة ("حان الآن موعد أذان ...") مع تشغيل الأذان بصوت الشيخ المختار
   - إشعار أذكار الصباح
   - إشعار منتصف اليوم (ورد القرآن الكريم وذكر الله)
   - إشعار أذكار المساء
   ========================================================================= */

const WESALUK_NOTIF_SETTINGS_KEY = 'wesaluk_notifications_settings_v1';
const WESALUK_SENT_REMINDERS_KEY = 'wesaluk_sent_reminders_v1';

let wesalukNotifSettings = {
    enabled: true,
    adhanEnabled: true,
    morningAzkarEnabled: true,
    morningAzkarTime: '06:30',
    middayQuranEnabled: true,
    middayQuranTime: '14:00',
    eveningAzkarEnabled: true,
    eveningAzkarTime: '17:00'
};

function loadWesalukNotifSettings() {
    try {
        const raw = localStorage.getItem(WESALUK_NOTIF_SETTINGS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                wesalukNotifSettings = { ...wesalukNotifSettings, ...parsed };
            }
        }
    } catch (e) {}
}

function saveWesalukNotifSettings() {
    try {
        localStorage.setItem(WESALUK_NOTIF_SETTINGS_KEY, JSON.stringify(wesalukNotifSettings));
    } catch (e) {}
}

function getSentRemindersTodayMap() {
    const todayKey = getTodayDateKey();
    try {
        const raw = localStorage.getItem(WESALUK_SENT_REMINDERS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.date === todayKey && parsed.sent) {
                return parsed;
            }
        }
    } catch (e) {}
    return { date: todayKey, sent: {} };
}

function markReminderSentToday(reminderKey) {
    const record = getSentRemindersTodayMap();
    record.sent[reminderKey] = true;
    try {
        localStorage.setItem(WESALUK_SENT_REMINDERS_KEY, JSON.stringify(record));
    } catch (e) {}
}

function hasReminderBeenSentToday(reminderKey) {
    const record = getSentRemindersTodayMap();
    return Boolean(record.sent && record.sent[reminderKey]);
}

async function requestWesalukNotificationPermission() {
    if (!('Notification' in window)) {
        showToast('متصفحك لا يدعم إشعارات النظام');
        syncNotificationSettingsUI();
        return false;
    }

    if (Notification.permission === 'granted') {
        wesalukNotifSettings.enabled = true;
        saveWesalukNotifSettings();
        syncNotificationSettingsUI();
        showToast('إشعارات شريط الإشعارات مفعّلة بالفعل');
        return true;
    }

    if (Notification.permission === 'denied') {
        showToast('الإشعارات محظورة من إعدادات المتصفح — اسمح بالإشعارات من أيقونة القفل بجانب الرابط');
        syncNotificationSettingsUI();
        return false;
    }

    try {
        const result = await Notification.requestPermission();
        if (result === 'granted') {
            wesalukNotifSettings.enabled = true;
            saveWesalukNotifSettings();
            syncNotificationSettingsUI();
            await dispatchWesalukBarNotification('تم تفعيل إشعارات وصالك', {
                body: 'سيصلك تنبيه وقت كل صلاة وتذكيرات الأذكار وقراءة القرآن في شريط الإشعارات.',
                tag: 'wesaluk-welcome-notif',
                data: { tab: 'prayers' }
            });
            showToast('تم تفعيل إشعارات شريط الإشعارات بنجاح!');
            return true;
        } else {
            syncNotificationSettingsUI();
            showToast('لم يتم منح إذن الإشعارات');
            return false;
        }
    } catch (e) {
        return false;
    }
}

async function dispatchWesalukBarNotification(title, options = {}) {
    if (!wesalukNotifSettings.enabled) return false;
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;

    const notifOptions = {
        icon: './icon-192.png',
        badge: './icon-192.png',
        dir: 'rtl',
        lang: 'ar',
        vibrate: [200, 100, 200],
        silent: false,
        ...options
    };

    try {
        const reg = wesalukSwRegistration || (await navigator.serviceWorker?.getRegistration?.());
        if (reg && typeof reg.showNotification === 'function') {
            await reg.showNotification(title, notifOptions);
            return true;
        }
    } catch (e) {}

    try {
        const notif = new Notification(title, notifOptions);
        notif.onclick = () => {
            window.focus();
            if (notifOptions.data) {
                handleWesalukNotificationAction(notifOptions.data);
            }
            notif.close();
        };
        return true;
    } catch (e) {
        return false;
    }
}

function formatPrayerTimeShortAr(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return '';
    const [hStr, mStr] = hhmm.split(':');
    let h = parseInt(hStr, 10) || 0;
    const m = (mStr || '00').padStart(2, '0');
    const period = h >= 12 ? 'م' : 'ص';
    h = h % 12;
    if (h === 0) h = 12;
    return `${h}:${m} ${period}`;
}

function sendAdhanBarNotification(prayerKey, muezzinObj) {
    if (!wesalukNotifSettings.enabled || !wesalukNotifSettings.adhanEnabled) return;
    const prayerNamesMap = {
        Fajr: 'الفجر',
        Dhuhr: 'الظهر',
        Asr: 'العصر',
        Maghrib: 'المغرب',
        Isha: 'العشاء'
    };
    const pName = prayerNamesMap[prayerKey] || 'الصلاة';
    const rawTime = (typeof currentPrayerTimings !== 'undefined' && currentPrayerTimings[prayerKey]) ? currentPrayerTimings[prayerKey] : '';
    const timeFormatted = formatPrayerTimeShortAr(rawTime);
    const titleText = timeFormatted ? `أذان ${pName} ${timeFormatted}` : `أذان ${pName}`;

    dispatchWesalukBarNotification(titleText, {
        body: `🕐 حان الآن موعد أذان ${pName}`,
        tag: `wesaluk-adhan-${prayerKey}`,
        requireInteraction: true,
        data: {
            tab: 'prayers',
            action: 'adhan',
            prayer: prayerKey
        }
    });
}

function triggerDailySpiritualReminder(type) {
    if (type === 'morning_azkar') {
        showToast('حان الآن وقت أذكار الصباح ☀️');
        dispatchWesalukBarNotification('أذكار الصباح ☀️', {
            body: 'حان الآن موعد أذكار الصباح',
            tag: 'wesaluk-morning-azkar',
            data: { tab: 'azkar', azkar: 'morning' }
        });
    } else if (type === 'midday_quran') {
        showToast('تذكير: ورد القرآن وذكر الله 📖');
        dispatchWesalukBarNotification('ورد القرآن وذكر الله 📖', {
            body: 'تذكير بقراءة وردك اليومي من القرآن الكريم وذكر الله',
            tag: 'wesaluk-midday-quran',
            data: { tab: 'mushaf' }
        });
    } else if (type === 'evening_azkar') {
        showToast('حان الآن وقت أذكار المساء 🌙');
        dispatchWesalukBarNotification('أذكار المساء 🌙', {
            body: 'حان الآن موعد أذكار المساء',
            tag: 'wesaluk-evening-azkar',
            data: { tab: 'azkar', azkar: 'evening' }
        });
    }
}

function checkDailySpiritualReminders() {
    if (!wesalukNotifSettings.enabled) return;
    const now = new Date();
    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    if (
        wesalukNotifSettings.morningAzkarEnabled &&
        currentHHMM === wesalukNotifSettings.morningAzkarTime &&
        !hasReminderBeenSentToday('morning_azkar')
    ) {
        markReminderSentToday('morning_azkar');
        triggerDailySpiritualReminder('morning_azkar');
    }

    if (
        wesalukNotifSettings.middayQuranEnabled &&
        currentHHMM === wesalukNotifSettings.middayQuranTime &&
        !hasReminderBeenSentToday('midday_quran')
    ) {
        markReminderSentToday('midday_quran');
        triggerDailySpiritualReminder('midday_quran');
    }

    if (
        wesalukNotifSettings.eveningAzkarEnabled &&
        currentHHMM === wesalukNotifSettings.eveningAzkarTime &&
        !hasReminderBeenSentToday('evening_azkar')
    ) {
        markReminderSentToday('evening_azkar');
        triggerDailySpiritualReminder('evening_azkar');
    }
}

function handleWesalukNotificationAction(data) {
    if (!data || typeof data !== 'object') return;
    if (data.tab === 'azkar') {
        switchTab('azkar');
        if (data.azkar === 'morning' || data.azkar === 'evening') {
            filterAzkar(data.azkar);
        }
    } else if (data.tab === 'mushaf') {
        switchTab('mushaf');
    } else if (data.tab === 'prayers') {
        switchTab('prayers');
        if (data.action === 'adhan' && data.prayer) {
            const adhanAudio = document.getElementById('adhanAudioPlayer');
            if (adhanAudio && adhanAudio.paused) {
                previewSelectedMuezzin(currentMuezzinKey);
            }
        }
    }
}

function handleNotificationLaunchParams() {
    try {
        const params = new URLSearchParams(window.location.search);
        const tab = params.get('tab');
        if (!tab) return;
        handleWesalukNotificationAction({
            tab,
            action: params.get('action') || '',
            azkar: params.get('azkar') || '',
            prayer: params.get('prayer') || ''
        });
        window.history.replaceState({}, document.title, window.location.pathname);
    } catch (e) {}
}

function syncNotificationSettingsUI() {
    const permBadge = document.getElementById('notifPermissionBadge');
    const enableBtn = document.getElementById('enableNotificationsBtn');
    const headerDot = document.getElementById('headerNotifDot');

    let isSupported = false;
    let perm = 'unsupported';
    try {
        isSupported = 'Notification' in window;
        if (isSupported) perm = Notification.permission;
    } catch (e) {
        isSupported = false;
        perm = 'unsupported';
    }

    if (permBadge) {
        if (perm === 'granted') {
            permBadge.textContent = 'مفعّلة';
            permBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300';
        } else if (perm === 'denied') {
            permBadge.textContent = 'محظورة من المتصفح';
            permBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300';
        } else if (perm === 'default') {
            permBadge.textContent = 'بانتظار التفعيل';
            permBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300';
        } else {
            permBadge.textContent = 'غير مدعومة';
            permBadge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-600';
        }
    }

    if (enableBtn) {
        enableBtn.classList.toggle('hidden', perm === 'granted');
    }

    if (headerDot) {
        headerDot.classList.toggle('hidden', perm === 'granted');
    }

    const adhanToggle = document.getElementById('notifAdhanToggle');
    const morningToggle = document.getElementById('notifMorningAzkarToggle');
    const morningTime = document.getElementById('notifMorningAzkarTime');
    const middayToggle = document.getElementById('notifMiddayQuranToggle');
    const middayTime = document.getElementById('notifMiddayQuranTime');
    const eveningToggle = document.getElementById('notifEveningAzkarToggle');
    const eveningTime = document.getElementById('notifEveningAzkarTime');

    if (adhanToggle) adhanToggle.checked = wesalukNotifSettings.adhanEnabled;
    if (morningToggle) morningToggle.checked = wesalukNotifSettings.morningAzkarEnabled;
    if (morningTime) morningTime.value = wesalukNotifSettings.morningAzkarTime;
    if (middayToggle) middayToggle.checked = wesalukNotifSettings.middayQuranEnabled;
    if (middayTime) middayTime.value = wesalukNotifSettings.middayQuranTime;
    if (eveningToggle) eveningToggle.checked = wesalukNotifSettings.eveningAzkarEnabled;
    if (eveningTime) eveningTime.value = wesalukNotifSettings.eveningAzkarTime;
}

function updateNotificationPreferenceFromUI() {
    const adhanToggle = document.getElementById('notifAdhanToggle');
    const morningToggle = document.getElementById('notifMorningAzkarToggle');
    const morningTime = document.getElementById('notifMorningAzkarTime');
    const middayToggle = document.getElementById('notifMiddayQuranToggle');
    const middayTime = document.getElementById('notifMiddayQuranTime');
    const eveningToggle = document.getElementById('notifEveningAzkarToggle');
    const eveningTime = document.getElementById('notifEveningAzkarTime');

    if (adhanToggle) wesalukNotifSettings.adhanEnabled = adhanToggle.checked;
    if (morningToggle) wesalukNotifSettings.morningAzkarEnabled = morningToggle.checked;
    if (morningTime && morningTime.value) wesalukNotifSettings.morningAzkarTime = morningTime.value;
    if (middayToggle) wesalukNotifSettings.middayQuranEnabled = middayToggle.checked;
    if (middayTime && middayTime.value) wesalukNotifSettings.middayQuranTime = middayTime.value;
    if (eveningToggle) wesalukNotifSettings.eveningAzkarEnabled = eveningToggle.checked;
    if (eveningTime && eveningTime.value) wesalukNotifSettings.eveningAzkarTime = eveningTime.value;

    saveWesalukNotifSettings();
    showToast('تم حفظ إعدادات الإشعارات والتذكيرات');
}

async function testWesalukNotification(kind) {
    if ('Notification' in window && Notification.permission !== 'granted') {
        const granted = await requestWesalukNotificationPermission();
        if (!granted) return;
    }

    if (kind === 'adhan') {
        const nextP = getNextPrayerKey();
        const adhanKey = nextP === 'Sunrise' ? 'Dhuhr' : nextP;
        triggerAdhanAlert(adhanKey);
    } else if (kind === 'morning') {
        triggerDailySpiritualReminder('morning_azkar');
    } else if (kind === 'midday') {
        triggerDailySpiritualReminder('midday_quran');
    } else if (kind === 'evening') {
        triggerDailySpiritualReminder('evening_azkar');
    }
}

function initWesalukNotifications() {
    loadWesalukNotifSettings();
    syncNotificationSettingsUI();

    try {
        if ('serviceWorker' in navigator && navigator.serviceWorker) {
            navigator.serviceWorker.addEventListener('message', (event) => {
                if (event.data && event.data.type === 'WESALUK_NOTIFICATION_ACTION') {
                    handleWesalukNotificationAction(event.data.payload);
                }
            });
        }
    } catch (e) {}

    setInterval(checkDailySpiritualReminders, 15000);
    checkDailySpiritualReminders();
}
