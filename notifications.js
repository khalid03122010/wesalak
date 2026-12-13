/* =========================================================================
   محرك الإشعارات اليومية والأذان بصوت الشيخ المختار (شريط الإشعارات + الصوت)
   ========================================================================= */

const WESALUK_NOTIF_SETTINGS_KEY = 'wesaluk_notification_settings_v1';
const WESALUK_SENT_REMINDERS_KEY = 'wesaluk_sent_reminders_v1';

let notificationSettings = {
    adhanEnabled: true,
    morningAzkarEnabled: true,
    morningAzkarTime: '06:30',
    middayQuranEnabled: true,
    middayQuranTime: '13:30',
    eveningAzkarEnabled: true,
    eveningAzkarTime: '17:30'
};

function loadNotificationSettings() {
    try {
        const saved = JSON.parse(localStorage.getItem(WESALUK_NOTIF_SETTINGS_KEY) || 'null');
        if (saved && typeof saved === 'object') {
            notificationSettings = { ...notificationSettings, ...saved };
        }
    } catch (e) {}
    syncNotificationSettingsUI();
}

function saveNotificationSettings() {
    try {
        localStorage.setItem(WESALUK_NOTIF_SETTINGS_KEY, JSON.stringify(notificationSettings));
    } catch (e) {}
}

function syncNotificationSettingsUI() {
    const mapChecks = [
        ['notifAdhanToggle', 'adhanEnabled'],
        ['notifMorningToggle', 'morningAzkarEnabled'],
        ['notifMiddayToggle', 'middayQuranEnabled'],
        ['notifEveningToggle', 'eveningAzkarEnabled']
    ];
    mapChecks.forEach(([elId, key]) => {
        const el = document.getElementById(elId);
        if (el) el.checked = Boolean(notificationSettings[key]);
    });

    const mapTimes = [
        ['notifMorningTime', 'morningAzkarTime'],
        ['notifMiddayTime', 'middayQuranTime'],
        ['notifEveningTime', 'eveningAzkarTime']
    ];
    mapTimes.forEach(([elId, key]) => {
        const el = document.getElementById(elId);
        if (el && notificationSettings[key]) el.value = notificationSettings[key];
    });

    updateNotificationPermissionBadge();
}

function updateNotificationPermissionBadge() {
    const badge = document.getElementById('notifPermissionStatusBadge');
    const btn = document.getElementById('enableNotificationsBtn');
    if (!badge) return;

    if (!('Notification' in window)) {
        badge.textContent = 'غير مدعوم في هذا المتصفح';
        badge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-600';
        if (btn) btn.classList.add('hidden');
        return;
    }

    const perm = Notification.permission;
    if (perm === 'granted') {
        badge.textContent = 'مفعلة في شريط الإشعارات';
        badge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700';
        if (btn) {
            btn.innerHTML = '<i class="fa-solid fa-bell-concierge"></i><span>الإشعارات مفعلة</span>';
            btn.className = 'w-full px-3.5 py-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800 text-xs font-bold flex items-center justify-center gap-1.5 transition';
        }
    } else if (perm === 'denied') {
        badge.textContent = 'مرفوضة من إعدادات المتصفح';
        badge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800';
        if (btn) btn.classList.remove('hidden');
    } else {
        badge.textContent = 'بانتظار التفعيل';
        badge.className = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800';
        if (btn) {
            btn.classList.remove('hidden');
            btn.innerHTML = '<i class="fa-solid fa-bell"></i><span>تفعيل إشعارات شريط التنبيهات</span>';
            btn.className = 'w-full px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition';
        }
    }
}

async function requestNotificationPermission() {
    if (!('Notification' in window)) {
        showToast('متصفحك لا يدعم إشعارات شريط التنبيهات');
        return false;
    }
    try {
        const perm = await Notification.requestPermission();
        updateNotificationPermissionBadge();
        if (perm === 'granted') {
            showToast('تم تفعيل إشعارات شريط التنبيهات بنجاح');
            await showSystemNotification('وصالك — تم تفعيل الإشعارات بنجاح', {
                body: 'ستصلك تنبيهات مواقيت الصلاة والأذان، وأذكار الصباح والمساء، وورد القرآن الكريم.',
                tag: 'wesaluk-welcome-notif',
                data: { tab: 'prayers' }
            });
            return true;
        } else if (perm === 'denied') {
            showToast('يرجى السماح بالإشعارات من إعدادات المتصفح لتظهر في شريط التنبيهات');
        }
    } catch (e) {}
    return false;
}

function updateNotificationSettingField(field, value) {
    notificationSettings[field] = value;
    saveNotificationSettings();
    if (value === true && 'Notification' in window && Notification.permission === 'default') {
        requestNotificationPermission();
    } else {
        showToast('تم حفظ إعدادات التذكير');
    }
}

async function showSystemNotification(title, options = {}) {
    if (!('Notification' in window) || Notification.permission !== 'granted') {
        return false;
    }

    const notifOptions = {
        body: options.body || '',
        icon: './icon-192.png',
        badge: './icon-192.png',
        dir: 'rtl',
        lang: 'ar',
        tag: options.tag || 'wesaluk-notification',
        renotify: true,
        requireInteraction: Boolean(options.requireInteraction),
        vibrate: [200, 100, 200],
        data: options.data || { tab: 'prayers' }
    };

    try {
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg && typeof reg.showNotification === 'function') {
                await reg.showNotification(title, notifOptions);
                return true;
            }
        }
    } catch (e) {}

    try {
        const n = new Notification(title, notifOptions);
        n.onclick = () => {
            window.focus();
            handleNotificationClickAction(notifOptions.data);
            n.close();
        };
        return true;
    } catch (e) {
        return false;
    }
}

function showAdhanLiveBanner(prayerLabel, muezzinName) {
    const existing = document.getElementById('adhanLiveBanner');
    if (existing) existing.remove();

    const banner = document.createElement('div');
    banner.id = 'adhanLiveBanner';
    banner.className = 'adhan-live-banner fixed bottom-24 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md bg-gradient-to-l from-emerald-800 to-teal-900 text-white rounded-2xl p-4 shadow-2xl border border-amber-400/50 flex items-center justify-between gap-3';
    banner.innerHTML = `
        <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
                <i class="fa-solid fa-mosque text-lg"></i>
            </div>
            <div class="min-w-0">
                <div class="text-sm font-extrabold truncate">حان الآن موعد أذان ${prayerLabel}</div>
                <div class="text-xs text-emerald-100 truncate">بصوت ${muezzinName}</div>
            </div>
        </div>
        <button type="button" onclick="stopAdhanLivePlayback()" class="px-3 py-2 rounded-xl bg-white/15 hover:bg-red-500/80 text-white text-xs font-bold shrink-0 transition">
            إيقاف
        </button>
    `;
    document.body.appendChild(banner);
}

function stopAdhanLivePlayback() {
    const adhanAudio = document.getElementById('adhanAudioPlayer');
    if (adhanAudio) {
        adhanAudio.pause();
        adhanAudio.currentTime = 0;
    }
    const banner = document.getElementById('adhanLiveBanner');
    if (banner) banner.remove();
    if (typeof stopMuezzinPreview === 'function') {
        stopMuezzinPreview();
    }
}

function triggerAdhanAlert(prayerKey, isManualTest = false) {
    const prayerNamesMap = {
        Fajr: 'الفجر',
        Dhuhr: 'الظهر',
        Asr: 'العصر',
        Maghrib: 'المغرب',
        Isha: 'العشاء'
    };
    const prayerName = prayerNamesMap[prayerKey] || 'الصلاة';
    const m = muezzinSounds[currentMuezzinKey] || muezzinSounds.mishary;

    if (currentMuezzinKey === 'silent') {
        showToast(`حان الآن موعد أذان ${prayerName} (وضع صامت)`);
        if (notificationSettings.adhanEnabled) {
            showSystemNotification(`وصالك — حان الآن موعد أذان ${prayerName}`, {
                body: 'حيَّ على الصلاة • تم ضبط المؤذن على الوضع الصامت.',
                tag: `wesaluk-adhan-${prayerKey}`,
                data: { tab: 'prayers' }
            });
        }
        return;
    }

    showToast(`حان الآن موعد أذان ${prayerName} — بصوت ${m.name}`);

    if (notificationSettings.adhanEnabled) {
        showSystemNotification(`وصالك — حان الآن موعد أذان ${prayerName}`, {
            body: `حيَّ على الصلاة • يُرفع الآن الأذان بصوت ${m.name}`,
            tag: `wesaluk-adhan-${prayerKey}`,
            requireInteraction: true,
            data: { tab: 'prayers', prayerKey }
        });
    }

    const adhanAudio = document.getElementById('adhanAudioPlayer');
    if (adhanAudio && Array.isArray(m.urls) && m.urls.length > 0) {
        showAdhanLiveBanner(prayerName, m.name);
        const playAdhanWithFallback = (idx) => {
            if (idx >= m.urls.length) return;
            adhanAudio.src = m.urls[idx];
            adhanAudio.currentTime = 0;
            adhanAudio.play().catch(() => {
                if (idx + 1 < m.urls.length) {
                    playAdhanWithFallback(idx + 1);
                } else if (!isManualTest) {
                    const unlockOnce = () => {
                        adhanAudio.play().catch(() => {});
                        document.removeEventListener('pointerdown', unlockOnce);
                    };
                    document.addEventListener('pointerdown', unlockOnce, { once: true });
                }
            });
        };
        adhanAudio.onended = () => {
            const banner = document.getElementById('adhanLiveBanner');
            if (banner) banner.remove();
        };
        playAdhanWithFallback(0);
    }
}

function getSentRemindersRecord() {
    try {
        const raw = JSON.parse(localStorage.getItem(WESALUK_SENT_REMINDERS_KEY) || '{}');
        const today = getTodayDateKey();
        if (raw.date !== today) return { date: today, sent: {} };
        return raw;
    } catch (e) {
        return { date: getTodayDateKey(), sent: {} };
    }
}

function markReminderSentToday(id) {
    const rec = getSentRemindersRecord();
    rec.sent[id] = true;
    try {
        localStorage.setItem(WESALUK_SENT_REMINDERS_KEY, JSON.stringify(rec));
    } catch (e) {}
}

function parseHHMMToMinutes(hhmm) {
    const [h, m] = (hhmm || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
}

function checkAndTriggerDailyReminders() {
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const sentRecord = getSentRemindersRecord();

    const remindersToCheck = [
        {
            enabled: notificationSettings.morningAzkarEnabled,
            time: notificationSettings.morningAzkarTime || dailyRemindersConfig.morningAzkar.defaultTime,
            cfg: dailyRemindersConfig.morningAzkar
        },
        {
            enabled: notificationSettings.middayQuranEnabled,
            time: notificationSettings.middayQuranTime || dailyRemindersConfig.middayQuran.defaultTime,
            cfg: dailyRemindersConfig.middayQuran
        },
        {
            enabled: notificationSettings.eveningAzkarEnabled,
            time: notificationSettings.eveningAzkarTime || dailyRemindersConfig.eveningAzkar.defaultTime,
            cfg: dailyRemindersConfig.eveningAzkar
        }
    ];

    remindersToCheck.forEach((item) => {
        if (!item.enabled || sentRecord.sent[item.cfg.id]) return;
        const targetMin = parseHHMMToMinutes(item.time);
        if (nowMinutes >= targetMin && nowMinutes <= targetMin + 5) {
            markReminderSentToday(item.cfg.id);
            showToast(item.cfg.title);
            showSystemNotification(item.cfg.title, {
                body: item.cfg.body,
                tag: `wesaluk-reminder-${item.cfg.id}`,
                data: {
                    tab: item.cfg.tab,
                    azkarCategory: item.cfg.azkarCategory || null
                }
            });
        }
    });
}

async function testAdhanNotificationNow() {
    if ('Notification' in window && Notification.permission !== 'granted') {
        await requestNotificationPermission();
    }
    const nextKey = typeof getNextPrayerKey === 'function' ? getNextPrayerKey() : 'Maghrib';
    const adhanKey = nextKey === 'Sunrise' ? 'Dhuhr' : nextKey;
    triggerAdhanAlert(adhanKey, true);
}

async function testDailyReminderNow(typeKey) {
    if ('Notification' in window && Notification.permission !== 'granted') {
        await requestNotificationPermission();
    }
    const cfg = dailyRemindersConfig[typeKey];
    if (!cfg) return;
    showToast(cfg.title);
    await showSystemNotification(cfg.title, {
        body: cfg.body,
        tag: `wesaluk-test-${cfg.id}`,
        data: {
            tab: cfg.tab,
            azkarCategory: cfg.azkarCategory || null
        }
    });
}

function handleNotificationClickAction(data) {
    if (!data || typeof data !== 'object') return;
    if (data.tab && typeof switchTab === 'function') {
        switchTab(data.tab);
    }
    if (data.tab === 'azkar' && data.azkarCategory && typeof filterAzkar === 'function') {
        filterAzkar(data.azkarCategory);
    }
}

function initNotificationsSystem() {
    loadNotificationSettings();
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', (event) => {
            if (event.data && event.data.type === 'WESALUK_NOTIFICATION_CLICK') {
                handleNotificationClickAction(event.data.payload);
            }
        });
    }
    try {
        const params = new URLSearchParams(window.location.search);
        const tabParam = params.get('tab');
        const azkarParam = params.get('azkar');
        if (tabParam) {
            setTimeout(() => {
                handleNotificationClickAction({ tab: tabParam, azkarCategory: azkarParam });
            }, 120);
        }
    } catch (e) {}
}
