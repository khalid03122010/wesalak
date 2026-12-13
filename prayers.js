/* محرك مواقيت الصلاة، الحساب الفلكي أوفلاين، العد التنازلي، والأذان */

function changePrayerRegion(regionKey) {
    if (!prayerRegions[regionKey]) return;
    currentPrayerRegionKey = regionKey;
    document.getElementById('prayerLocationBadge').innerHTML = `<i class="fa-solid fa-location-dot ml-1"></i> ${prayerRegions[regionKey].label}`;
    loadPrayerTimesForCurrentDay();
    saveAppState();
    showToast(`تم تحديث المنطقة إلى ${prayerRegions[regionKey].label}`);
}
function changeMuezzin(muezzinKey) {
    if (!muezzinSounds[muezzinKey]) return;
    currentMuezzinKey = muezzinKey;
    if (muezzinKey !== 'silent' && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
    }
    saveAppState();
    if (muezzinKey === 'silent') {
        stopMuezzinPreview();
        showToast('تم تفعيل وضع الصامت للأذان');
    } else {
        previewSelectedMuezzin(muezzinKey);
    }
}
function changePrayerDay(delta) {
    prayerDayOffset += delta;
    loadPrayerTimesForCurrentDay();
    saveAppState();
}
function format12HourArabic(timeStr) {
    const parts = (timeStr || '00:00').split(':');
    let h = parseInt(parts[0], 10) || 0;
    const m = (parts[1] || '00').padStart(2, '0');
    const period = h >= 12 ? 'م' : 'ص';
    h = h % 12;
    if (h === 0) h = 12;
    return `${period} ${h.toString().padStart(2, '0')}:${m}`;
}
/* =========================================================================
   3. محرك الحساب الفلكي لمواقيت الصلاة والتاريخ الهجري بدون إنترنت
   ========================================================================= */
function computeOfflinePrayerTimings(dateObj, region) {
    const deg2rad = (d) => (d * Math.PI) / 180;
    const rad2deg = (r) => (r * 180) / Math.PI;
    const fixAngle = (a) => a - 360 * Math.floor(a / 360);
    const fixHour = (a) => a - 24 * Math.floor(a / 24);
    const year = dateObj.getFullYear();
    const month = dateObj.getMonth() + 1;
    const day = dateObj.getDate();
    let y = year;
    let m = month;
    if (m <= 2) {
        y -= 1;
        m += 12;
    }
    const A = Math.floor(y / 100);
    const B = 2 - A + Math.floor(A / 4);
    const jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + B - 1524.5;
    const d = jd - 2451545.0;
    const g = fixAngle(357.529 + 0.98560028 * d);
    const q = fixAngle(280.459 + 0.98564736 * d);
    const L = fixAngle(q + 1.915 * Math.sin(deg2rad(g)) + 0.020 * Math.sin(deg2rad(2 * g)));
    const e = 23.439 - 0.00000036 * d;
    const RA = rad2deg(Math.atan2(Math.cos(deg2rad(e)) * Math.sin(deg2rad(L)), Math.cos(deg2rad(L)))) / 15;
    const decl = rad2deg(Math.asin(Math.sin(deg2rad(e)) * Math.sin(deg2rad(L))));
    const eqTime = q / 15 - fixHour(RA);
    const lat = region.lat;
    const lng = region.lng;
    const tz = region.tz;
    const sunAngleTime = (angle, isMorning) => {
        const num = -Math.sin(deg2rad(angle)) - Math.sin(deg2rad(lat)) * Math.sin(deg2rad(decl));
        const den = Math.cos(deg2rad(lat)) * Math.cos(deg2rad(decl));
        const cosH = Math.max(-1, Math.min(1, num / den));
        const H = rad2deg(Math.acos(cosH)) / 15;
        const noon = 12 + tz - lng / 15 - eqTime;
        return isMorning ? noon - H : noon + H;
    };
    const dhuhrH = 12 + tz - lng / 15 - eqTime + (2 / 60);
    const sunriseH = sunAngleTime(0.833, true);
    const sunsetH = sunAngleTime(0.833, false);
    const fajrH = sunAngleTime(region.fajrAngle || 18, true);
    const asrShadowAngle = -rad2deg(Math.atan(1 / (1 + Math.tan(deg2rad(Math.abs(lat - decl))))));
    const asrH = sunAngleTime(asrShadowAngle, false);
    const maghribH = sunsetH + (2 / 60);
    const ishaH = region.ishaMinutes
        ? maghribH + region.ishaMinutes / 60
        : sunAngleTime(region.ishaAngle || 17.5, false);
    const toHHMM = (hoursVal) => {
        const hNorm = fixHour(hoursVal + 0.5 / 60);
        const hh = Math.floor(hNorm);
        const mm = Math.floor((hNorm - hh) * 60);
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    };
    return {
        Fajr: toHHMM(fajrH),
        Sunrise: toHHMM(sunriseH),
        Dhuhr: toHHMM(dhuhrH),
        Asr: toHHMM(asrH),
        Maghrib: toHHMM(maghribH),
        Isha: toHHMM(ishaH)
    };
}
function formatOfflineHijriDate(dateObj) {
    try {
        const hijriFmt = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        });
        return hijriFmt.format(dateObj);
    } catch (e) {
        return 'التقويم الهجري';
    }
}
async function loadPrayerTimesForCurrentDay() {
    const region = prayerRegions[currentPrayerRegionKey] || prayerRegions.jabriya;
    const targetDate = new Date();
    targetDate.setDate(targetDate.getDate() + prayerDayOffset);
    const gregFormatter = new Intl.DateTimeFormat('ar-EG-u-ca-gregory', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });
    document.getElementById('gregorianDateText').textContent = gregFormatter.format(targetDate);
    const dd = targetDate.getDate().toString().padStart(2, '0');
    const mm = (targetDate.getMonth() + 1).toString().padStart(2, '0');
    const yyyy = targetDate.getFullYear();
    const cacheKey = `prayer_${currentPrayerRegionKey}_${yyyy}-${mm}-${dd}`;
    const cachedRec = await offlineDBGet('kv', cacheKey);
    if (cachedRec && cachedRec.timings) {
        currentPrayerTimings = cachedRec.timings;
        document.getElementById('hijriDateText').textContent = cachedRec.hijriText || formatOfflineHijriDate(targetDate);
    } else {
        currentPrayerTimings = computeOfflinePrayerTimings(targetDate, region);
        document.getElementById('hijriDateText').textContent = formatOfflineHijriDate(targetDate);
    }
    renderPrayerTimesRows();
    updatePrayerCountdownAndAdhan();
    if (navigator.onLine) {
        try {
            const res = await fetch(`https://api.aladhan.com/v1/timingsByCity/${dd}-${mm}-${yyyy}?city=${encodeURIComponent(region.city)}&country=${encodeURIComponent(region.country)}&method=${region.method}`);
            const data = await res.json();
            if (data.code === 200 && data.data) {
                const t = data.data.timings;
                currentPrayerTimings = {
                    Fajr: (t.Fajr || '05:00').slice(0, 5),
                    Sunrise: (t.Sunrise || '06:22').slice(0, 5),
                    Dhuhr: (t.Dhuhr || '11:42').slice(0, 5),
                    Asr: (t.Asr || '14:40').slice(0, 5),
                    Maghrib: (t.Maghrib || '17:01').slice(0, 5),
                    Isha: (t.Isha || '18:22').slice(0, 5)
                };
                const hijri = data.data.date?.hijri;
                const hijriStr = hijri
                    ? `${hijri.day} ${hijri.month?.ar || ''} ${hijri.year} هـ`
                    : formatOfflineHijriDate(targetDate);
                document.getElementById('hijriDateText').textContent = hijriStr;
                await offlineDBPut('kv', {
                    key: cacheKey,
                    timings: currentPrayerTimings,
                    hijriText: hijriStr
                });
                renderPrayerTimesRows();
                updatePrayerCountdownAndAdhan();
            }
        } catch (e) {}
    }
}
function renderPrayerTimesRows() {
    const listEl = document.getElementById('prayerTimesList');
    const prayers = [
        { key: 'Fajr', name: 'الفجر', time: currentPrayerTimings.Fajr },
        { key: 'Sunrise', name: 'الشروق', time: currentPrayerTimings.Sunrise },
        { key: 'Dhuhr', name: 'الظهر', time: currentPrayerTimings.Dhuhr },
        { key: 'Asr', name: 'العصر', time: currentPrayerTimings.Asr },
        { key: 'Maghrib', name: 'المغرب', time: currentPrayerTimings.Maghrib },
        { key: 'Isha', name: 'العشاء', time: currentPrayerTimings.Isha }
    ];
    const nextKey = getNextPrayerKey();
    listEl.innerHTML = prayers.map((p) => {
        const isNext = p.key === nextKey;
        return `
            <div class="flex-1 min-h-0 px-5 sm:px-7 flex items-center justify-between transition-colors duration-200 ${isNext ? 'bg-emerald-50/90 dark:bg-emerald-950/40' : 'bg-[#fcfbf8] dark:bg-slate-900'}">
                <span dir="ltr" class="text-base sm:text-lg font-extrabold ${isNext ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-700 dark:text-slate-200'}">${format12HourArabic(p.time)}</span>
                <div class="flex items-center gap-3">
                    <span class="text-base sm:text-lg font-bold ${isNext ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-800 dark:text-slate-100'}">${p.name}</span>
                    <span class="w-3 h-3 rounded-full ${isNext ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'}"></span>
                </div>
            </div>
        `;
    }).join('');
}
function getNextPrayerKey() {
    const now = new Date();
    const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    const order = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
    for (const key of order) {
        const [h, m] = (currentPrayerTimings[key] || '00:00').split(':').map(Number);
        const sec = h * 3600 + m * 60;
        if (sec > nowSec) return key;
    }
    return 'Fajr';
}
function updatePrayerCountdownAndAdhan() {
    const now = new Date();
    const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    const namesAr = {
        Fajr: 'أذان الفجر',
        Sunrise: 'الشروق',
        Dhuhr: 'أذان الظهر',
        Asr: 'أذان العصر',
        Maghrib: 'أذان المغرب',
        Isha: 'أذان العشاء'
    };
    const order = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
    let targetKey = 'Fajr';
    let diffSec = 0;
    for (const key of order) {
        const [h, m] = (currentPrayerTimings[key] || '00:00').split(':').map(Number);
        const sec = h * 3600 + m * 60;
        if (sec > nowSec) {
            targetKey = key;
            diffSec = sec - nowSec;
            break;
        }
    }
    if (diffSec === 0) {
        const [fh, fm] = (currentPrayerTimings.Fajr || '05:00').split(':').map(Number);
        diffSec = (24 * 3600 - nowSec) + (fh * 3600 + fm * 60);
    }
    const hh = Math.floor(diffSec / 3600).toString().padStart(2, '0');
    const mm = Math.floor((diffSec % 3600) / 60).toString().padStart(2, '0');
    const ss = Math.floor(diffSec % 60).toString().padStart(2, '0');
    document.getElementById('nextPrayerSubtitle').textContent = `باقي على ${namesAr[targetKey]}`;
    document.getElementById('prayerCountdown').textContent = `${hh}:${mm}:${ss}`;
    const currentHHMM = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    const adhanPrayers = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
    for (const pKey of adhanPrayers) {
        if (currentPrayerTimings[pKey] === currentHHMM) {
            const triggerId = `${now.toDateString()}-${pKey}`;
            if (lastTriggeredAdhanKey !== triggerId) {
                lastTriggeredAdhanKey = triggerId;
                triggerAdhanAlert(pKey);
            }
        }
    }
}
function triggerAdhanAlert(prayerKey) {
    const prayerNamesMap = {
        Fajr: 'صلاة الفجر',
        Dhuhr: 'صلاة الظهر',
        Asr: 'صلاة العصر',
        Maghrib: 'صلاة المغرب',
        Isha: 'صلاة العشاء'
    };
    const prayerLabel = prayerNamesMap[prayerKey] || 'الصلاة';
    const m = muezzinSounds[currentMuezzinKey] || muezzinSounds.mishary;
    if (currentMuezzinKey === 'silent') {
        showToast(`حان الآن موعد ${prayerLabel} (وضع صامت)`);
        return;
    }
    showToast(`حان الآن موعد ${prayerLabel} — بصوت ${m.name}`);
    if (typeof sendAdhanBarNotification === 'function') {
        sendAdhanBarNotification(prayerKey, m);
    }
    const adhanAudio = document.getElementById('adhanAudioPlayer');
    if (adhanAudio && Array.isArray(m.urls) && m.urls.length > 0) {
        const playAdhanWithFallback = (idx) => {
            if (idx >= m.urls.length) return;
            adhanAudio.src = m.urls[idx];
            adhanAudio.currentTime = 0;
            adhanAudio.play().catch(() => {
                if (idx + 1 < m.urls.length) {
                    playAdhanWithFallback(idx + 1);
                } else {
                    const unlockOnce = () => {
                        adhanAudio.play().catch(() => {});
                        document.removeEventListener('pointerdown', unlockOnce);
                    };
                    document.addEventListener('pointerdown', unlockOnce, { once: true });
                }
            });
        };
        playAdhanWithFallback(0);
    }
}
