
function syncHeaderSpacer() {
    const header = document.getElementById('mainAppHeader');
    const mainEl = document.getElementById('mainContentContainer');
    if (!mainEl) return;
    if (currentTabName === 'mushaf' && isMushafFullscreen) {
        mainEl.style.paddingTop = '0px';
        return;
    }
    if (header && !header.classList.contains('hidden')) {
        const h = header.offsetHeight || 140;
        mainEl.style.paddingTop = `${h + 12}px`;
    }
}

/* التهيئة العامة لتطبيق وصالك وإدارة الحالة والتنقل */

const TOTAL_MUSHAF_PAGES = 604;
const mushafPageCache = new Map();
let fullQuranAyahsCache = null;
let currentTabName = 'prayers';
let currentReciter = 'yasser';
let currentSurahIndex = 0;
let isPlaying = false;
let autoNextEnabled = true;
let currentAzkarCategory = 'morning';
let azkarCounters = {};
let tasbihCounter = 0;
let currentPrayerRegionKey = 'jabriya';
let currentMuezzinKey = 'mishary';
let prayerDayOffset = 0;
let currentPrayerTimings = {
    Fajr: '05:00',
    Sunrise: '06:22',
    Dhuhr: '11:42',
    Asr: '14:40',
    Maghrib: '17:01',
    Isha: '18:22'
};
let lastTriggeredAdhanKey = '';
let currentMushafPage = 1;
let highlightedVerseKey = null;
let isVerseHighlightFading = false;
let highlightVerseTimer = null;
let isMushafFullscreen = false;
let mushafControlsVisible = true;
let savedMushafBookmarks = [];
let searchVerseAudioEnabled = true;
/* متغيرات الضغط المطول على الآية والتفسير */
let selectedContextVerse = null;
let suppressNextMushafTap = false;
/* متغيرات المحفّظ الذكي للتسميع */
let hifzWords = [];
let hifzCurrentWordIdx = 0;
let isHifzListening = false;
let isHifzMasked = true;
let speechRecognition = null;
let processedTokensCount = 0;
let hifzRecapMatchIdx = -1;
function getTodayDateKey() {
    const now = new Date();
    return `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}-${now.getDate().toString().padStart(2, '0')}`;
}
function enforceNoZoomGuards() {
    document.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length > 1) {
            e.preventDefault();
        }
    }, { passive: false });
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((evtName) => {
        document.addEventListener(evtName, (e) => {
            e.preventDefault();
        }, { passive: false });
    });
    let lastTouchEnd = 0;
    document.addEventListener('touchend', (e) => {
        const now = Date.now();
        if (now - lastTouchEnd <= 280) {
            e.preventDefault();
        }
        lastTouchEnd = now;
    }, { passive: false });
}
function showToast(msg) {
    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toastMsg');
    toastMsg.textContent = msg;
    toast.classList.remove('opacity-0', 'pointer-events-none');
    toast.classList.add('opacity-100');
    setTimeout(() => {
        toast.classList.remove('opacity-100');
        toast.classList.add('opacity-0', 'pointer-events-none');
    }, 2500);
}
function saveAppState() {
    try {
        const state = {
            darkMode: document.documentElement.classList.contains('dark'),
            activeTab: currentTabName,
            currentReciter,
            currentSurahIndex,
            autoNextEnabled,
            currentAzkarCategory,
            azkarDateKey: getTodayDateKey(),
            azkarCounters,
            tasbihCounter,
            tasbihPhrase: document.getElementById('tasbihPhrase')?.value || 'سبحان الله',
            currentPrayerRegionKey,
            currentMuezzinKey,
            currentMushafPage,
            searchVerseAudioEnabled,
            hifzSurahNum: parseInt(document.getElementById('hifzSurahSelect')?.value, 10) || 1,
            isHifzMasked
        };
        localStorage.setItem('wesaluk_full_state_v1', JSON.stringify(state));
        localStorage.setItem('wesaluk_bookmarks', JSON.stringify(savedMushafBookmarks));
    } catch (e) {}
}
function applySavedAppState() {
    try {
        const savedBookmarks = JSON.parse(localStorage.getItem('wesaluk_bookmarks') || '[]');
        if (Array.isArray(savedBookmarks)) savedMushafBookmarks = savedBookmarks;
    } catch (e) {}
    let state = null;
    try {
        state = JSON.parse(localStorage.getItem('wesaluk_full_state_v1') || 'null');
    } catch (e) {}
    if (!state) return;
    if (typeof state.darkMode === 'boolean') {
        const html = document.documentElement;
        const icon = document.querySelector('#themeBtn i');
        html.classList.toggle('dark', state.darkMode);
        if (icon) {
            icon.classList.toggle('fa-sun', state.darkMode);
            icon.classList.toggle('fa-moon', !state.darkMode);
        }
    }
    if (state.currentReciter && recitersData[state.currentReciter]) {
        currentReciter = state.currentReciter;
        const reciter = recitersData[currentReciter];
        const lbl = document.getElementById('selectedReciterLabel');
        const hdg = document.getElementById('audioSectionHeading');
        const sub = document.getElementById('audioSectionSubheading');
        const curRec = document.getElementById('currentReciterTitle');
        if (lbl) lbl.textContent = reciter.name;
        if (hdg) hdg.textContent = `المصحف المرتل بصوت ${reciter.name}`;
        if (sub) sub.textContent = reciter.sub;
        if (curRec) curRec.textContent = reciter.name;
    }
    if (typeof state.currentSurahIndex === 'number' && state.currentSurahIndex >= 0 && state.currentSurahIndex < surahsList.length) {
        currentSurahIndex = state.currentSurahIndex;
    }
    if (typeof state.autoNextEnabled === 'boolean') {
        autoNextEnabled = state.autoNextEnabled;
    }
    updateAutoNextButtonUI();
    if (typeof state.searchVerseAudioEnabled === 'boolean') {
        searchVerseAudioEnabled = state.searchVerseAudioEnabled;
    }
    updateSearchVerseAudioButtonUI();
    if (state.currentAzkarCategory === 'morning' || state.currentAzkarCategory === 'evening') {
        currentAzkarCategory = state.currentAzkarCategory;
    }
    const todayKey = getTodayDateKey();
    if (state.azkarDateKey === todayKey && state.azkarCounters && typeof state.azkarCounters === 'object') {
        azkarCounters = state.azkarCounters;
    } else {
        azkarCounters = {};
    }
    if (typeof state.tasbihCounter === 'number') {
        tasbihCounter = Math.max(0, state.tasbihCounter);
        const tCountEl = document.getElementById('tasbihCount');
        if (tCountEl) tCountEl.textContent = tasbihCounter;
    }
    if (state.tasbihPhrase) {
        const tPhraseEl = document.getElementById('tasbihPhrase');
        if (tPhraseEl) tPhraseEl.value = state.tasbihPhrase;
    }
    if (state.currentPrayerRegionKey && prayerRegions[state.currentPrayerRegionKey]) {
        currentPrayerRegionKey = state.currentPrayerRegionKey;
        const regSelect = document.getElementById('prayerRegionSelect');
        const regBadge = document.getElementById('prayerLocationBadge');
        if (regSelect) regSelect.value = currentPrayerRegionKey;
        if (regBadge) regBadge.innerHTML = `<i class="fa-solid fa-location-dot ml-1"></i> ${prayerRegions[currentPrayerRegionKey].label}`;
    }
    if (state.currentMuezzinKey && muezzinSounds[state.currentMuezzinKey]) {
        currentMuezzinKey = state.currentMuezzinKey;
        const mSelect = document.getElementById('muezzinSelect');
        if (mSelect) mSelect.value = currentMuezzinKey;
    }
    prayerDayOffset = 0;
    if (typeof state.currentMushafPage === 'number' && state.currentMushafPage >= 1 && state.currentMushafPage <= TOTAL_MUSHAF_PAGES) {
        currentMushafPage = state.currentMushafPage;
    }
    if (typeof state.hifzSurahNum === 'number' && state.hifzSurahNum >= 1 && state.hifzSurahNum <= 114) {
        const hSelect = document.getElementById('hifzSurahSelect');
        if (hSelect) hSelect.value = String(state.hifzSurahNum);
    }
    if (typeof state.isHifzMasked === 'boolean') {
        isHifzMasked = state.isHifzMasked;
        const maskBtn = document.getElementById('toggleHifzMaskBtn');
        if (maskBtn) {
            maskBtn.innerHTML = isHifzMasked
                ? `<i class="fa-solid fa-eye"></i><span>إظهار الكلمات للمساعدة</span>`
                : `<i class="fa-solid fa-eye-slash"></i><span>إخفاء الكلمات القادمة</span>`;
        }
    }
    currentTabName = 'prayers';
}
function copyText(text) {
    const temp = document.createElement('textarea');
    temp.value = text;
    document.body.appendChild(temp);
    temp.select();
    try {
        document.execCommand('copy');
        showToast('تم النسخ إلى الحافظة');
    } catch (e) {
        showToast('تعذر النسخ');
    }
    document.body.removeChild(temp);
}
function toggleDarkMode() {
    const html = document.documentElement;
    const icon = document.querySelector('#themeBtn i');
    html.classList.toggle('dark');
    if (html.classList.contains('dark')) {
        icon.classList.remove('fa-moon');
        icon.classList.add('fa-sun');
    } else {
        icon.classList.remove('fa-sun');
        icon.classList.add('fa-moon');
    }
    saveAppState();
}
function syncStickyBannersVisibility() {
    const audioBar = document.getElementById('audioPlayerBar');
    const hifzBar = document.getElementById('hifzStickyBanner');
    if (audioBar) audioBar.classList.toggle('hidden', currentTabName !== 'quran-audio');
    if (hifzBar) hifzBar.classList.toggle('hidden', currentTabName !== 'hifz');
}
function syncPrayersFixedLayout(isPrayersTab) {
    const bodyEl = document.body;
    const mainEl = document.getElementById('mainContentContainer');
    const prayersSec = document.getElementById('section-prayers');
    if (isPrayersTab) {
        if (bodyEl) {
            bodyEl.classList.add('h-[100dvh]', 'overflow-hidden');
            bodyEl.classList.remove('pb-32', 'pb-12');
        }
        if (mainEl) {
            mainEl.classList.add('h-[100dvh]', 'overflow-hidden', 'pb-6');
            mainEl.classList.remove('pt-32', 'pt-36', 'pt-[132px]', 'pt-[118px]', 'pb-5', 'pt-3', 'pb-3', 'pb-2.5', 'pb-12');
        }
        if (prayersSec) {
            prayersSec.classList.add('flex-1', 'min-h-0', 'overflow-hidden');
        }
    } else {
        if (bodyEl) {
            bodyEl.classList.remove('h-[100dvh]', 'overflow-hidden');
        }
        if (mainEl) {
            mainEl.classList.remove('h-[100dvh]', 'overflow-hidden', 'pt-[132px]', 'pt-[118px]', 'pb-12', 'pb-2.5', 'pb-6');
        }
        if (prayersSec) {
            prayersSec.classList.remove('flex-1', 'min-h-0', 'overflow-hidden');
        }
    }
}
function switchTab(tabName) {
    const prevTab = currentTabName;
    const prevIdx = appTabsOrder.indexOf(prevTab);
    const nextIdx = appTabsOrder.indexOf(tabName);
    const slideDir = (prevIdx !== -1 && nextIdx !== -1 && nextIdx !== prevIdx)
        ? (nextIdx > prevIdx ? 1 : -1)
        : 0;
    if (prevTab === 'prayers' && tabName !== 'prayers' && prayerDayOffset !== 0) {
        prayerDayOffset = 0;
        loadPrayerTimesForCurrentDay();
    }
    currentTabName = tabName;
    if (tabName !== 'hifz' && isHifzListening) {
        stopHifzListening();
    }
    if (tabName !== 'mushaf' && isMushafFullscreen) {
        setMushafFullscreenState(false);
    }
    if (tabName === 'azkar') {
        refreshAzkarIfNewDay();
    }
    const bodyEl = document.body;
    const mainEl = document.getElementById('mainContentContainer');
    const isMushafTab = tabName === 'mushaf';
    const isPrayersTab = tabName === 'prayers';
    if (bodyEl) {
        bodyEl.classList.toggle('pb-32', !isMushafTab && !isPrayersTab);
        bodyEl.classList.toggle('pb-12', isMushafTab && !isPrayersTab);
        bodyEl.classList.remove('h-screen', 'overflow-hidden');
    }
    if (mainEl) {
        mainEl.classList.remove('overflow-hidden');
        mainEl.classList.toggle('pt-3', isMushafTab);
        mainEl.classList.toggle('pt-36', !isMushafTab && !isPrayersTab);
        mainEl.classList.toggle('pb-3', isMushafTab);
        mainEl.classList.toggle('pb-5', !isMushafTab && !isPrayersTab);
    }
    document.querySelectorAll('.tab-section').forEach((sec) => sec.classList.add('hidden'));
    const targetSec = document.getElementById(`section-${tabName}`);
    if (targetSec) {
        targetSec.classList.remove('hidden');
        targetSec.classList.toggle('flex-1', isMushafTab);
        targetSec.classList.toggle('flex', isMushafTab || isPrayersTab);
        targetSec.classList.toggle('flex-col', isMushafTab || isPrayersTab);
        if (!isMushafTab && !isPrayersTab && slideDir !== 0) {
            targetSec.style.transition = 'none';
            targetSec.style.transform = `translate3d(${slideDir * -18}px, 0, 0)`;
            targetSec.style.opacity = '0.65';
            void targetSec.offsetWidth;
            targetSec.style.transition = 'transform 190ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease';
            targetSec.style.transform = 'translate3d(0, 0, 0)';
            targetSec.style.opacity = '1';
        } else {
            targetSec.style.transition = '';
            targetSec.style.transform = '';
            targetSec.style.opacity = '';
        }
    }
    document.querySelectorAll('.nav-tab').forEach((btn) => {
        btn.className = 'nav-tab px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-slate-700';
    });
    const activeBtn = document.getElementById(`tab-${tabName}`);
    if (activeBtn) {
        activeBtn.className = 'nav-tab active px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition bg-emerald-600 text-white shadow-md shadow-emerald-600/20';
        const navScroller = activeBtn.closest('nav');
        if (navScroller) {
            const targetLeft = activeBtn.offsetLeft - (navScroller.clientWidth / 2) + (activeBtn.offsetWidth / 2);
            navScroller.scrollTo({ left: targetLeft, behavior: 'smooth' });
        }
    }
    syncPrayersFixedLayout(isPrayersTab);
    syncStickyBannersVisibility();
    requestAnimationFrame(() => syncHeaderSpacer());
    if (tabName === 'mushaf') {
        loadMushafPage(currentMushafPage || 1, 0);
        setMushafFullscreenState(true);
    } else if (tabName === 'prayers' && prayerDayOffset !== 0) {
        prayerDayOffset = 0;
        loadPrayerTimesForCurrentDay();
    }
    saveAppState();
}
const appTabsOrder = ['prayers', 'quran-audio', 'mushaf', 'hifz', 'azkar', 'duas', 'hadith'];
function setupGlobalTabsSwipe() {
    const mainEl = document.getElementById('mainContentContainer');
    if (!mainEl || mainEl.dataset.tabsSwipeBound === 'true') return;
    mainEl.dataset.tabsSwipeBound = 'true';
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let horizontalLock = false;
    const canSwipeBetweenTabsNow = () => {
        if (currentTabName === 'mushaf' && isMushafFullscreen) return false;
        return true;
    };
    const getActiveSectionEl = () => {
        if (!canSwipeBetweenTabsNow()) return null;
        return document.getElementById(`section-${currentTabName}`);
    };
    const resetSectionVisual = (animate = true) => {
        const sec = getActiveSectionEl();
        if (!sec) return;
        sec.style.transition = animate ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease' : 'none';
        sec.style.transform = 'translate3d(0, 0, 0)';
        sec.style.opacity = '1';
    };
    mainEl.addEventListener('touchstart', (e) => {
        if (!canSwipeBetweenTabsNow()) {
            tracking = false;
            return;
        }
        if (e.target.closest('input[type="range"], select, textarea')) {
            tracking = false;
            return;
        }
        if (!e.touches || e.touches.length === 0) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
        horizontalLock = false;
        const sec = getActiveSectionEl();
        if (sec) sec.style.transition = 'none';
    }, { passive: true });
    mainEl.addEventListener('touchmove', (e) => {
        if (!tracking || !canSwipeBetweenTabsNow() || !e.touches || e.touches.length === 0) return;
        const dx = e.touches[0].clientX - startX;
        const dy = e.touches[0].clientY - startY;
        if (!horizontalLock && Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.45) {
            horizontalLock = true;
        }
        if (horizontalLock) {
            const sec = getActiveSectionEl();
            if (sec) {
                const damped = Math.max(-75, Math.min(75, dx * 0.32));
                sec.style.transform = `translate3d(${damped}px, 0, 0)`;
                sec.style.opacity = String(Math.max(0.65, 1 - Math.abs(damped) / 240));
            }
        }
    }, { passive: true });
    mainEl.addEventListener('touchend', (e) => {
        if (!tracking) return;
        tracking = false;
        const endX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : startX;
        const endY = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : startY;
        const dx = endX - startX;
        const dy = endY - startY;
        if (!canSwipeBetweenTabsNow()) {
            resetSectionVisual(false);
            horizontalLock = false;
            return;
        }
        const currentIdx = appTabsOrder.indexOf(currentTabName);
        const triggeredHorizontal = horizontalLock || (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4);
        if (triggeredHorizontal && Math.abs(dx) > 55 && currentIdx !== -1) {
            const nextIdx = dx > 0 ? currentIdx + 1 : currentIdx - 1;
            const sec = getActiveSectionEl();
            if (nextIdx >= 0 && nextIdx < appTabsOrder.length) {
                const nextTab = appTabsOrder[nextIdx];
                if (sec) {
                    sec.style.transition = 'none';
                    sec.style.transform = 'translate3d(0, 0, 0)';
                    sec.style.opacity = '1';
                }
                switchTab(nextTab);
            } else {
                resetSectionVisual(true);
            }
        } else {
            resetSectionVisual(true);
        }
        horizontalLock = false;
    }, { passive: true });
}
function openSettingsModal() {
    renderSavedBookmarks();
    updateOfflineStatusUI();
    if (typeof syncNotificationSettingsUI === 'function') syncNotificationSettingsUI();
    if (typeof syncInstallButtonsVisibility === 'function') syncInstallButtonsVisibility();
    const modal = document.getElementById('settingsModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}
function closeSettingsModal() {
    stopMuezzinPreview();
    const modal = document.getElementById('settingsModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}
function stopMuezzinPreview() {
    const adhanAudio = document.getElementById('adhanAudioPlayer');
    if (adhanAudio) {
        adhanAudio.pause();
        adhanAudio.currentTime = 0;
    }
    const icon = document.getElementById('muezzinPreviewIcon');
    const label = document.getElementById('muezzinPreviewLabel');
    if (icon) {
        icon.classList.remove('fa-stop');
        icon.classList.add('fa-play');
    }
    if (label) label.textContent = 'استماع';
}
function previewSelectedMuezzin(explicitKey = null) {
    const key = explicitKey || document.getElementById('muezzinSelect')?.value || currentMuezzinKey;
    const m = muezzinSounds[key];
    if (!m || key === 'silent' || !Array.isArray(m.urls) || m.urls.length === 0) {
        stopMuezzinPreview();
        if (key === 'silent') showToast('تم اختيار وضع الصامت للأذان');
        return;
    }
    const adhanAudio = document.getElementById('adhanAudioPlayer');
    const icon = document.getElementById('muezzinPreviewIcon');
    const label = document.getElementById('muezzinPreviewLabel');
    if (!adhanAudio) return;
    if (!adhanAudio.paused && adhanAudio.dataset.activeKey === key) {
        stopMuezzinPreview();
        return;
    }
    const tryPlayFromIndex = (idx) => {
        if (idx >= m.urls.length) {
            stopMuezzinPreview();
            showToast('تعذر تشغيل صوت الأذان بدون إنترنت (شغّله مرة واحدة مع الشبكة لحفظه)');
            return;
        }
        adhanAudio.dataset.activeKey = key;
        adhanAudio.src = m.urls[idx];
        adhanAudio.currentTime = 0;
        adhanAudio.play().then(() => {
            if (icon) {
                icon.classList.remove('fa-play');
                icon.classList.add('fa-stop');
            }
            if (label) label.textContent = 'إيقاف';
            showToast(`تشغيل أذان ${m.name}`);
        }).catch(() => {
            tryPlayFromIndex(idx + 1);
        });
    };
    tryPlayFromIndex(0);
    adhanAudio.onended = () => {
        stopMuezzinPreview();
    };
}

function initApp() {
    openWesalukOfflineDB();
    registerWesalukServiceWorker();
    if (typeof syncInstallButtonsVisibility === 'function') syncInstallButtonsVisibility();
    enforceNoZoomGuards();
    const mushafSelect = document.getElementById('mushafSurahSelect');
    const hifzSelect = document.getElementById('hifzSurahSelect');
    surahsList.forEach((name, idx) => {
        const num = idx + 1;
        const opt1 = document.createElement('option');
        opt1.value = num;
        opt1.textContent = `${num}. سورة ${name}`;
        mushafSelect.appendChild(opt1);
        const opt2 = document.createElement('option');
        opt2.value = num;
        opt2.textContent = `${num}. سورة ${name}`;
        hifzSelect.appendChild(opt2);
    });
    applySavedAppState();
    updateHifzSheikhLabel();
    renderRecitersOptions();
    renderAudioSurahs();
    setSurahAudio(currentSurahIndex, false);
    filterAzkar(currentAzkarCategory);
    renderDuas();
    renderHadiths();
    setupMushafSwipe();
    setupGlobalTabsSwipe();
    window.addEventListener('resize', () => {
        syncHeaderSpacer();
        if (currentTabName === 'mushaf') fitMushafPageToViewport();
    });
    loadPrayerTimesForCurrentDay();
    setInterval(updatePrayerCountdownAndAdhan, 1000);
    loadHifzSurah(parseInt(hifzSelect.value, 10) || 1);
    switchTab(currentTabName);
    if (typeof initWesalukNotifications === 'function') initWesalukNotifications();
    if (typeof handleNotificationLaunchParams === 'function') handleNotificationLaunchParams();
}
if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
