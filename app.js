
/* =========================================================================
   1. محرك العمل بدون إنترنت المتكامل (Service Worker + IndexedDB + Cache API)
   ========================================================================= */
const WESALUK_OFFLINE_DB_NAME = 'wesaluk_offline_vault_v1';
const WESALUK_CACHE_NAME = 'wesaluk-assets-v1';
const WESALUK_AUDIO_CACHE = 'wesaluk-audio-v1';
let wesalukOfflineDB = null;
let deferredInstallPrompt = null;
let isDownloadingFullQuran = false;
let isDownloadingAllRecitersAudio = false;

function openWesalukOfflineDB() {
    if (wesalukOfflineDB) return Promise.resolve(wesalukOfflineDB);
    return new Promise((resolve) => {
        try {
            if (!('indexedDB' in window)) {
                resolve(null);
                return;
            }
            const req = indexedDB.open(WESALUK_OFFLINE_DB_NAME, 1);
            req.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains('pages')) {
                    db.createObjectStore('pages', { keyPath: 'page' });
                }
                if (!db.objectStoreNames.contains('kv')) {
                    db.createObjectStore('kv', { keyPath: 'key' });
                }
            };
            req.onsuccess = (event) => {
                wesalukOfflineDB = event.target.result;
                resolve(wesalukOfflineDB);
            };
            req.onerror = () => resolve(null);
        } catch (e) {
            resolve(null);
        }
    });
}

async function offlineDBPut(storeName, value) {
    try {
        const db = await openWesalukOfflineDB();
        if (!db) return;
        return new Promise((resolve) => {
            const tx = db.transaction(storeName, 'readwrite');
            tx.objectStore(storeName).put(value);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        });
    } catch (e) {
        return false;
    }
}

async function countCachedRecitersSurahs() {
    try {
        if (!('caches' in window)) return 0;
        const cache = await caches.open(WESALUK_AUDIO_CACHE);
        const keys = await cache.keys();
        const allTargets = new Set();
        Object.values(recitersData).forEach((rec) => {
            for (let i = 1; i <= 114; i++) {
                allTargets.add(`${rec.baseUrl}${String(i).padStart(3, '0')}.mp3`);
            }
        });
        let matched = 0;
        keys.forEach((req) => {
            if (allTargets.has(req.url)) matched++;
        });
        return matched;
    } catch (e) {
        return 0;
    }
}

async function updateOfflineStatusUI() {
    const summaryBadge = document.getElementById('offlineCacheSummaryBadge');
    const audioSummaryBadge = document.getElementById('offlineAudioSummaryBadge');
    const pendingDot = document.getElementById('offlinePendingBadge');
    const mushafCard = document.getElementById('offlineMushafDownloadCard');
    const audioCard = document.getElementById('offlineAudioDownloadCard');
    const vaultSection = document.getElementById('offlineVaultSection');

    const cachedPagesCount = await offlineDBCountPages();
    const isFullMushafReady = cachedPagesCount >= TOTAL_MUSHAF_PAGES;

    const totalAudioTracks = Object.keys(recitersData).length * 114;
    const cachedAudioCount = await countCachedRecitersSurahs();
    const isFullAudioFlag = localStorage.getItem('wesaluk_all_reciters_offline_v1') === 'true';
    const isFullAudioReady = isFullAudioFlag || cachedAudioCount >= totalAudioTracks;

    if (summaryBadge) {
        summaryBadge.textContent = isFullMushafReady
            ? 'محفوظ 100% (604/604)'
            : `محفوظ ${cachedPagesCount} / ${TOTAL_MUSHAF_PAGES} صفحة`;
    }

    if (audioSummaryBadge) {
        audioSummaryBadge.textContent = isFullAudioReady
            ? `محفوظ 100% (${totalAudioTracks}/${totalAudioTracks})`
            : `${cachedAudioCount} / ${totalAudioTracks} سورة`;
    }

    if (mushafCard) {
        mushafCard.classList.toggle('hidden', isFullMushafReady);
    }

    if (audioCard) {
        audioCard.classList.toggle('hidden', isFullAudioReady);
    }

    if (vaultSection) {
        vaultSection.classList.toggle('hidden', isFullMushafReady && isFullAudioReady);
    }

    if (pendingDot) {
        pendingDot.classList.toggle('hidden', isFullMushafReady && isFullAudioReady);
    }
}

async function downloadAllRecitersAudioForOffline() {
    if (isDownloadingAllRecitersAudio) return;
    if (!navigator.onLine) {
        showToast('أنت غير متصل بالإنترنت حالياً؛ اتصل بالشبكة لإتمام تحميل التلاوات');
        return;
    }
    if (!('caches' in window)) {
        showToast('متصفحك لا يدعم التخزين الصوتي أوفلاين');
        return;
    }

    isDownloadingAllRecitersAudio = true;
    const btn = document.getElementById('downloadAllRecitersBtn');
    const progressWrap = document.getElementById('offlineAudioProgressWrap');
    const progressLabel = document.getElementById('offlineAudioProgressLabel');
    const progressPct = document.getElementById('offlineAudioProgressPct');
    const progressBar = document.getElementById('offlineAudioProgressBar');

    if (btn) btn.disabled = true;
    if (progressWrap) progressWrap.classList.remove('hidden');

    try {
        const cache = await caches.open(WESALUK_AUDIO_CACHE);
        const recitersEntries = Object.values(recitersData);
        const queue = [];

        recitersEntries.forEach((rec) => {
            for (let i = 1; i <= 114; i++) {
                queue.push({
                    reciterName: rec.shortName,
                    surahName: surahsList[i - 1],
                    url: `${rec.baseUrl}${String(i).padStart(3, '0')}.mp3`
                });
            }
        });

        const total = queue.length;
        let completed = 0;
        let pointer = 0;
        const CONCURRENCY = 4;

        const worker = async () => {
            while (pointer < total) {
                const idx = pointer++;
                const item = queue[idx];
                try {
                    const existing = await cache.match(item.url);
                    if (!existing) {
                        const res = await fetch(item.url);
                        if (res && (res.ok || res.type === 'opaque')) {
                            await cache.put(item.url, res);
                        }
                    }
                } catch (err) {}

                completed++;
                if (completed % 3 === 0 || completed === total) {
                    const pct = Math.min(100, Math.round((completed / total) * 100));
                    if (progressLabel) {
                        progressLabel.textContent = `${item.reciterName} — سورة ${item.surahName} (${completed}/${total})`;
                    }
                    if (progressPct) progressPct.textContent = `${pct}%`;
                    if (progressBar) progressBar.style.width = `${pct}%`;
                }
            }
        };

        await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
        localStorage.setItem('wesaluk_all_reciters_offline_v1', 'true');
        showToast('تم حفظ الترتيل بصوت جميع الشيوخ بالكامل! يعمل الآن بدون إنترنت');
    } catch (e) {
        showToast('تعذر إكمال تحميل بعض التلاوات، حاول مجدداً عند استقرار الإنترنت');
    } finally {
        isDownloadingAllRecitersAudio = false;
        if (btn) btn.disabled = false;
        await updateOfflineStatusUI();
    }
}

async function offlineDBGet(storeName, key) {
    try {
        const db = await openWesalukOfflineDB();
        if (!db) return null;
        return new Promise((resolve) => {
            const tx = db.transaction(storeName, 'readonly');
            const req = tx.objectStore(storeName).get(key);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        });
    } catch (e) {
        return null;
    }
}

async function offlineDBCountPages() {
    try {
        const db = await openWesalukOfflineDB();
        if (!db) return 0;
        return new Promise((resolve) => {
            const tx = db.transaction('pages', 'readonly');
            const req = tx.objectStore('pages').count();
            req.onsuccess = () => resolve(req.result || 0);
            req.onerror = () => resolve(0);
        });
    } catch (e) {
        return 0;
    }
}

async function registerWesalukServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
        await navigator.serviceWorker.register('./sw.js', { scope: './' });
    } catch (e) {}
}

async function downloadAllQuranForOffline() {
    if (isDownloadingFullQuran) return;
    if (!navigator.onLine) {
        showToast('أنت غير متصل بالإنترنت حالياً؛ اتصل مرة واحدة لإتمام التنزيل');
        return;
    }

    isDownloadingFullQuran = true;
    const btn = document.getElementById('downloadFullOfflineBtn');
    const progressWrap = document.getElementById('offlineDownloadProgressWrap');
    const progressLabel = document.getElementById('offlineDownloadProgressLabel');
    const progressPct = document.getElementById('offlineDownloadProgressPct');
    const progressBar = document.getElementById('offlineDownloadProgressBar');

    if (btn) btn.disabled = true;
    if (progressWrap) progressWrap.classList.remove('hidden');

    try {
        if ('caches' in window) {
            const cache = await caches.open(WESALUK_CACHE_NAME);
            const assets = [
                window.location.href,
                'https://cdn.tailwindcss.com',
                'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
                'https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400&family=Tajawal:wght@300;400;500;700;800&display=swap'
            ];
            await Promise.allSettled(
                assets.map((u) => fetch(u, { mode: 'no-cors' }).then((r) => cache.put(u, r)).catch(() => {}))
            );
        }

        if (progressLabel) progressLabel.textContent = 'جاري تنزيل المصحف الشريف كاملاً...';
        if (progressPct) progressPct.textContent = '15%';
        if (progressBar) progressBar.style.width = '15%';

        const [uthRes, simpRes] = await Promise.all([
            fetch('https://api.alquran.cloud/v1/quran/quran-uthmani'),
            fetch('https://api.alquran.cloud/v1/quran/quran-simple-clean')
        ]);
        const uthData = await uthRes.json();
        const simpData = await simpRes.json();

        const uthSurahs = uthData?.data?.surahs || [];
        const simpSurahs = simpData?.data?.surahs || [];

        if (uthSurahs.length === 114) {
            const flatSearchAyahs = [];
            const pagesMap = new Map();

            uthSurahs.forEach((s, sIdx) => {
                const simpAyahs = simpSurahs[sIdx]?.ayahs || [];
                const sNameClean = (s.name || '').replace(/^سُورَةُ\s*/i, '').trim() || surahsList[s.number - 1] || '';

                (s.ayahs || []).forEach((ayah, aIdx) => {
                    const simpText = simpAyahs[aIdx]?.text || ayah.text;
                    flatSearchAyahs.push({
                        page: ayah.page,
                        surahNumber: s.number,
                        surahName: sNameClean,
                        numberInSurah: ayah.numberInSurah,
                        text: ayah.text,
                        simpText: simpText,
                        normText: normalizeArabicForSearch(`${ayah.text} ${simpText}`)
                    });

                    const pg = ayah.page || 1;
                    if (!pagesMap.has(pg)) pagesMap.set(pg, []);
                    pagesMap.get(pg).push({
                        text: ayah.text,
                        numberInSurah: ayah.numberInSurah,
                        juz: ayah.juz,
                        surah: { number: s.number, name: s.name }
                    });
                });
            });

            fullQuranAyahsCache = flatSearchAyahs;
            await offlineDBPut('kv', { key: 'full_quran_search_v1', data: flatSearchAyahs });

            for (let p = 1; p <= TOTAL_MUSHAF_PAGES; p++) {
                const ayahsOnPage = pagesMap.get(p) || [];
                if (ayahsOnPage.length > 0) {
                    const builtPage = buildMushafPageFromAyahs(p, ayahsOnPage);
                    mushafPageCache.set(p, builtPage);
                    await offlineDBPut('pages', builtPage);
                }
                if (p % 30 === 0 || p === TOTAL_MUSHAF_PAGES) {
                    const pct = Math.min(100, Math.round(20 + (p / TOTAL_MUSHAF_PAGES) * 80));
                    if (progressLabel) progressLabel.textContent = `حفظ الصفحات (${p} / ${TOTAL_MUSHAF_PAGES})...`;
                    if (progressPct) progressPct.textContent = `${pct}%`;
                    if (progressBar) progressBar.style.width = `${pct}%`;
                }
            }

            showToast('تم حفظ المصحف الشريف كاملاً! يعمل الآن 100% بدون إنترنت');
        }
    } catch (e) {
        showToast('حدث خطأ أثناء التنزيل، تأكد من استقرار الشبكة وحاول مجدداً');
    } finally {
        isDownloadingFullQuran = false;
        if (btn) btn.disabled = false;
        updateOfflineStatusUI();
    }
}

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const installBtn = document.getElementById('installPwaAppBtn');
    if (installBtn) installBtn.classList.remove('hidden');
    const headerInstallBtn = document.getElementById('headerInstallAppBtn');
    if (headerInstallBtn) headerInstallBtn.classList.remove('hidden');
});

async function promptInstallPwaApp() {
    if (!deferredInstallPrompt) {
        showToast('يمكنك تثبيت التطبيق من قائمة المتصفح: «إضافة إلى الشاشة الرئيسية»');
        return;
    }
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    const installBtn = document.getElementById('installPwaAppBtn');
    if (installBtn) installBtn.classList.add('hidden');
    const headerInstallBtn = document.getElementById('headerInstallAppBtn');
    if (headerInstallBtn) headerInstallBtn.classList.add('hidden');
}

/* =========================================================================
   2. توليد أيقونات الشعار الحصري عالي الدقة
   ========================================================================= */
function initializeWesalukBrandIcons() {
    // الأيقونات وملف manifest.json مرتبطة مباشرة بملفات الهوية البصرية للمشروع
}


const hadithEditionCache = new Map();
let activeHadithBook = null;
let currentBookAllHadiths = [];
let currentFilteredHadiths = [];
let hadithDisplayLimit = 30;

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

const audioEl = document.getElementById('quranAudioElement');
const audioProgress = document.getElementById('audioProgress');
const currentTimeDisplay = document.getElementById('currentTimeDisplay');
const durationDisplay = document.getElementById('durationDisplay');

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
            mainEl.classList.add('h-[100dvh]', 'overflow-hidden', 'pt-[132px]', 'pb-12');
            mainEl.classList.remove('pt-32', 'pt-[118px]', 'pb-5', 'pt-3', 'pb-3', 'pb-2.5', 'pb-6');
        }
        if (prayersSec) {
            prayersSec.classList.add('flex-1', 'min-h-0', 'overflow-hidden');
        }
    } else {
        if (bodyEl) {
            bodyEl.classList.remove('h-[100dvh]', 'overflow-hidden');
        }
        if (mainEl) {
            mainEl.classList.remove('h-[100dvh]', 'overflow-hidden', 'pt-[118px]', 'pb-12', 'pb-2.5', 'pb-6');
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
        if (typeof initNotificationsSystem === 'function') initNotificationsSystem();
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
            const wModal = document.getElementById('prayerWidgetModal');
            if (wModal && !wModal.classList.contains('hidden')) {
                const wClk = document.getElementById('widgetCountdownClock');
                const wLbl = document.getElementById('widgetNextPrayerLabel');
                if (wClk) wClk.textContent = `${hh}:${mm}:${ss}`;
                if (wLbl) wLbl.textContent = `باقي على ${namesAr[targetKey]}`;
            }

    if (typeof checkAndTriggerDailyReminders === 'function') checkAndTriggerDailyReminders();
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


function toggleMushafControlsVisibility() {
    const sliderBar = document.getElementById('mushafBottomSliderBar');
    const topBar = document.getElementById('mushafTopBar');
    mushafControlsVisible = !mushafControlsVisible;
    if (sliderBar) {
        sliderBar.classList.toggle('hidden', !mushafControlsVisible);
    }
    if (topBar && isMushafFullscreen) {
        topBar.classList.toggle('hidden', !mushafControlsVisible);
    }
    requestAnimationFrame(() => fitMushafPageToViewport());
}

function setMushafFullscreenState(enable) {
    isMushafFullscreen = Boolean(enable);
    const header = document.getElementById('mainAppHeader');
    const mainEl = document.getElementById('mainContentContainer');
    const shell = document.getElementById('mushafPageShell');
    const mushafSec = document.getElementById('section-mushaf');
    const topBar = document.getElementById('mushafTopBar');
    const bodyEl = document.body;

    if (bodyEl) {
        bodyEl.classList.toggle('h-[100dvh]', isMushafFullscreen || currentTabName === 'prayers');
        bodyEl.classList.toggle('overflow-hidden', isMushafFullscreen || currentTabName === 'prayers');
        if (isMushafFullscreen) {
            bodyEl.classList.remove('pb-32', 'pb-12');
        }
    }
    if (header) header.classList.toggle('hidden', isMushafFullscreen);
    if (topBar && !isMushafFullscreen) topBar.classList.remove('hidden');
    if (mainEl) {
        mainEl.classList.toggle('max-w-6xl', !isMushafFullscreen);
        mainEl.classList.toggle('px-4', !isMushafFullscreen);
        mainEl.classList.toggle('pt-36', !isMushafFullscreen && currentTabName !== 'prayers');
        mainEl.classList.toggle('pb-5', !isMushafFullscreen && currentTabName !== 'prayers');
        mainEl.classList.toggle('max-w-none', isMushafFullscreen);
        mainEl.classList.toggle('px-0', isMushafFullscreen);
        mainEl.classList.toggle('pt-0', isMushafFullscreen);
        mainEl.classList.toggle('pb-0', isMushafFullscreen);
        mainEl.classList.toggle('h-[100dvh]', isMushafFullscreen || currentTabName === 'prayers');
        mainEl.classList.toggle('overflow-hidden', isMushafFullscreen || currentTabName === 'prayers');
    }
    if (shell) {
        shell.classList.toggle('rounded-3xl', !isMushafFullscreen);
        shell.classList.toggle('rounded-none', isMushafFullscreen);
        shell.classList.toggle('fixed', isMushafFullscreen);
        shell.classList.toggle('inset-0', isMushafFullscreen);
        shell.classList.toggle('z-30', isMushafFullscreen);
        shell.classList.toggle('h-[100dvh]', isMushafFullscreen);
        shell.classList.toggle('max-h-[100dvh]', isMushafFullscreen);
        shell.style.transition = 'border-radius 180ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 180ms ease';
    }
    if (mushafSec) {
        mushafSec.style.transition = 'none';
        mushafSec.style.transform = 'translateX(0px)';
        mushafSec.style.opacity = '1';
        mushafSec.classList.toggle('h-[100dvh]', isMushafFullscreen);
        mushafSec.classList.toggle('overflow-hidden', isMushafFullscreen);
    }
    if (fitMushafViewportTimer) clearTimeout(fitMushafViewportTimer);
    fitMushafViewportTimer = setTimeout(() => {
        requestAnimationFrame(() => fitMushafPageToViewport());
    }, 60);
}

let fitMushafViewportTimer = null;
let lastFittedHeight = 0;

function fitMushafPageToViewport() {
    const area = document.getElementById('mushafPageContentArea');
    if (!area) return;
    const inner = area.firstElementChild;
    if (!inner) return;

    const availableHeight = area.clientHeight - 10;
    if (availableHeight <= 80) return;

    if (Math.abs(availableHeight - lastFittedHeight) < 2 && area.dataset.fittedForPage === String(currentMushafPage)) {
        return;
    }
    lastFittedHeight = availableHeight;
    area.dataset.fittedForPage = String(currentMushafPage);

    let fontSize = window.innerWidth >= 640 ? 23 : 20;
    let lineHeight = 2.05;
    area.style.fontSize = `${fontSize}px`;
    area.style.lineHeight = String(lineHeight);

    let guard = 0;
    while (inner.scrollHeight > availableHeight && fontSize > 12.5 && guard < 40) {
        fontSize -= 0.5;
        lineHeight = Math.max(1.62, lineHeight - 0.035);
        area.style.fontSize = `${fontSize}px`;
        area.style.lineHeight = lineHeight.toFixed(3);
        guard++;
    }
}

function exitMushafFullscreen() {
    setMushafFullscreenState(false);
    showToast('تم الخروج من وضع ملء الشاشة — يمكنك السحب للتنقل بين الخانات');
}

function toggleMushafFullscreen() {
    setMushafFullscreenState(!isMushafFullscreen);
}

function updateSearchVerseAudioButtonUI() {
    const btn = document.getElementById('mushafSearchAudioBtn');
    const icon = document.getElementById('mushafSearchAudioIcon');
    if (!btn || !icon) return;
    if (searchVerseAudioEnabled) {
        btn.className = 'w-9 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center transition shrink-0';
        icon.className = 'fa-solid fa-volume-high';
        btn.title = 'صوت الآية عند البحث مفعل (اضغط للإيقاف)';
    } else {
        btn.className = 'w-9 h-9 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs font-bold flex items-center justify-center transition shrink-0';
        icon.className = 'fa-solid fa-volume-xmark';
        btn.title = 'صوت الآية عند البحث متوقف (اضغط للتشغيل)';
    }
}

function toggleSearchVerseAudioMode() {
    searchVerseAudioEnabled = !searchVerseAudioEnabled;
    updateSearchVerseAudioButtonUI();
    saveAppState();
    const vAudio = document.getElementById('mushafVerseAudioPlayer');
    if (!searchVerseAudioEnabled) {
        if (vAudio) {
            vAudio.pause();
            vAudio.currentTime = 0;
        }
        if (highlightedVerseKey) {
            scheduleVerseHighlightFade(2000);
        }
        showToast('تم إيقاف تشغيل صوت الآية عند البحث');
    } else {
        showToast(`تم تفعيل صوت الآية بصوت ${recitersData[currentReciter]?.shortName || 'الشيخ المختار'}`);
    }
}

function playSearchedVerseAudio(surahNum, ayahNum, onFinishedCallback = null, forcePlay = false) {
    const finishWithFallbackTimer = () => {
        if (typeof onFinishedCallback === 'function') {
            onFinishedCallback();
        } else {
            scheduleVerseHighlightFade(2000);
        }
    };

    if (!forcePlay && (!searchVerseAudioEnabled || audioEl.muted)) {
        scheduleVerseHighlightFade(2000);
        return;
    }

    const reciter = recitersData[currentReciter] || recitersData.yasser;
    const folder = reciter.ayahFolder || 'Yasser_Ad-Dussary_128kbps';
    const fallbackFolder = reciter.ayahFallbackFolder || 'Alafasy_128kbps';
    const sPad = String(surahNum).padStart(3, '0');
    const aPad = String(ayahNum).padStart(3, '0');
    const primaryUrl = `https://everyayah.com/data/${folder}/${sPad}${aPad}.mp3`;
    const fallbackUrl = `https://everyayah.com/data/${fallbackFolder}/${sPad}${aPad}.mp3`;
    const vAudio = document.getElementById('mushafVerseAudioPlayer');
    if (!vAudio) {
        finishWithFallbackTimer();
        return;
    }

    let settled = false;
    const handleEndedOrMuted = () => {
        if (settled) return;
        settled = true;
        vAudio.onended = null;
        vAudio.onerror = null;
        vAudio.onvolumechange = null;
        beginVerseHighlightFadeOut();
    };

    vAudio.onended = handleEndedOrMuted;
    vAudio.onvolumechange = () => {
        if (!forcePlay && (vAudio.muted || vAudio.volume === 0)) {
            handleEndedOrMuted();
        }
    };
    vAudio.onerror = () => {
        if (vAudio.src !== fallbackUrl) {
            vAudio.src = fallbackUrl;
            vAudio.play().catch(() => {
                if (!settled) {
                    settled = true;
                    finishWithFallbackTimer();
                }
            });
        } else if (!settled) {
            settled = true;
            finishWithFallbackTimer();
        }
    };

    vAudio.src = primaryUrl;
    vAudio.currentTime = 0;
    vAudio.play().catch(() => {
        if (vAudio.src !== fallbackUrl) {
            vAudio.src = fallbackUrl;
            vAudio.play().catch(() => {
                if (!settled) {
                    settled = true;
                    finishWithFallbackTimer();
                }
            });
        } else if (!settled) {
            settled = true;
            finishWithFallbackTimer();
        }
    });
}

/* =========================================================================
   4. نظام الضغط المطول على الآية في المصحف (الاستماع، التفسير الموثوق، التسميع)
   ========================================================================= */
function setupMushafVerseLongPress() {
    const area = document.getElementById('mushafPageContentArea');
    if (!area || area.dataset.longPressBound === 'true') return;
    area.dataset.longPressBound = 'true';

    let animTimer = null;
    let pressTimer = null;
    let startX = 0;
    let startY = 0;
    let activeVerseEl = null;

    const clearPress = () => {
        if (animTimer) {
            clearTimeout(animTimer);
            animTimer = null;
        }
        if (pressTimer) {
            clearTimeout(pressTimer);
            pressTimer = null;
        }
        if (activeVerseEl) {
            activeVerseEl.classList.remove('verse-holding-anim');
            activeVerseEl = null;
        }
    };

    const startPress = (target, x, y) => {
        clearPress();
        const verseEl = target.closest('[data-verse-key]');
        if (!verseEl) return;
        activeVerseEl = verseEl;
        startX = x;
        startY = y;

        // بدء أنيميشن التحديد المتوهج عند 2.25 ثانية لإعطاء تنبيه بصري قبل فتح النافذة عند 2.7 ثانية
        animTimer = setTimeout(() => {
            if (activeVerseEl) {
                activeVerseEl.classList.add('verse-holding-anim');
                if (navigator.vibrate) navigator.vibrate(15);
            }
        }, 2250);

        pressTimer = setTimeout(() => {
            if (!activeVerseEl) return;
            const vKey = activeVerseEl.getAttribute('data-verse-key') || '1:1';
            const [sStr, aStr] = vKey.split(':');
            const surahNum = parseInt(sStr, 10) || 1;
            const ayahNum = parseInt(aStr, 10) || 1;
            const ayahText = activeVerseEl.textContent.trim();

            suppressNextMushafTap = true;
            if (navigator.vibrate) navigator.vibrate(35);
            clearPress();
            openVerseContextModal(surahNum, ayahNum, ayahText);
        }, 2700);
    };

    area.addEventListener('touchstart', (e) => {
        if (!e.touches || e.touches.length !== 1) {
            clearPress();
            return;
        }
        startPress(e.target, e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });

    area.addEventListener('touchmove', (e) => {
        if (!pressTimer || !e.touches || e.touches.length !== 1) return;
        const dx = Math.abs(e.touches[0].clientX - startX);
        const dy = Math.abs(e.touches[0].clientY - startY);
        if (dx > 12 || dy > 12) {
            clearPress();
        }
    }, { passive: true });

    area.addEventListener('touchend', clearPress, { passive: true });
    area.addEventListener('touchcancel', clearPress, { passive: true });

    area.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        startPress(e.target, e.clientX, e.clientY);
    });
    area.addEventListener('mousemove', (e) => {
        if (!pressTimer) return;
        if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) {
            clearPress();
        }
    });
    area.addEventListener('mouseup', clearPress);
    area.addEventListener('mouseleave', clearPress);

    area.addEventListener('contextmenu', (e) => {
        const verseEl = e.target.closest('[data-verse-key]');
        if (verseEl) {
            e.preventDefault();
            clearPress();
            const vKey = verseEl.getAttribute('data-verse-key') || '1:1';
            const [sStr, aStr] = vKey.split(':');
            openVerseContextModal(parseInt(sStr, 10) || 1, parseInt(aStr, 10) || 1, verseEl.textContent.trim());
        }
    });
}

function openVerseContextModal(surahNum, ayahNum, ayahText) {
    const sName = surahsList[surahNum - 1] || `سورة ${surahNum}`;
    selectedContextVerse = {
        surahNum,
        ayahNum,
        surahName: sName,
        text: ayahText
    };

    const verseKey = `${surahNum}:${ayahNum}`;
    if (highlightVerseTimer) clearTimeout(highlightVerseTimer);
    isVerseHighlightFading = false;
    highlightedVerseKey = verseKey;
    applyVerseHighlightInDom(verseKey);

    const reciter = recitersData[currentReciter] || recitersData.yasser;
    document.getElementById('verseContextTitle').textContent = `سورة ${sName} — آية ${ayahNum}`;
    document.getElementById('verseContextTextPreview').textContent = ayahText;
    document.getElementById('verseContextReciterName').textContent = `بصوت ${reciter.name}`;

    const modal = document.getElementById('verseContextModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeVerseContextModal() {
    const modal = document.getElementById('verseContextModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

function handleVerseActionListen() {
    if (!selectedContextVerse) return;
    const { surahNum, ayahNum, surahName } = selectedContextVerse;
    const reciter = recitersData[currentReciter] || recitersData.yasser;
    closeVerseContextModal();

    const verseKey = `${surahNum}:${ayahNum}`;
    if (highlightVerseTimer) clearTimeout(highlightVerseTimer);
    isVerseHighlightFading = false;
    highlightedVerseKey = verseKey;
    applyVerseHighlightInDom(verseKey);

    showToast(`تشغيل الآية (${ayahNum}) من سورة ${surahName} بصوت ${reciter.shortName}`);
    playSearchedVerseAudio(surahNum, ayahNum, () => scheduleVerseHighlightFade(2000), true);
}

async function handleVerseActionTafsir() {
    if (!selectedContextVerse) return;
    closeVerseContextModal();
    openVerseTafsirModal(selectedContextVerse);
}

async function openVerseTafsirModal(verseObj) {
    const { surahNum, ayahNum, surahName, text } = verseObj;

    document.getElementById('tafsirModalHeader').textContent = `تفسير سورة ${surahName} — آية ${ayahNum}`;
    document.getElementById('tafsirAyahTextBox').textContent = text;
    document.getElementById('tafsirSourceSubtitle').textContent = 'المصدر: تيسير الكريم الرحمن في تفسير كلام المنان (الشيخ عبدالرحمن السعدي)';

    const bodyBox = document.getElementById('tafsirBodyBox');
    bodyBox.innerHTML = `
        <div class="flex items-center justify-center py-6 text-emerald-700 dark:text-emerald-300 gap-2 text-sm font-bold">
            <i class="fa-solid fa-spinner fa-spin"></i>
            <span>جاري جلب تفسير السعدي...</span>
        </div>
    `;

    const modal = document.getElementById('verseTafsirModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');

    const cacheKey = `tafsir_saadi_v2_${surahNum}:${ayahNum}`;
    try {
        const cached = await offlineDBGet('kv', cacheKey);
        if (cached && cached.tafsirText) {
            bodyBox.innerHTML = `<p class="leading-loose">${cached.tafsirText}</p>`;
            return;
        }

        let tafsirText = '';

        // 1. جلب تفسير السعدي الحقيقي من مصدر التفسير المعتمد
        try {
            const quranEncRes = await fetch(`https://quranenc.com/api/v1/translation/aya/arabic_saadi/${surahNum}/${ayahNum}`);
            const quranEncData = await quranEncRes.json();
            if (quranEncData?.result?.translation) {
                tafsirText = quranEncData.result.translation.trim();
            }
        } catch (e1) {}

        // 2. مصدر احتياطي لتفسير السعدي في حال تعذر المصدر الأول
        if (!tafsirText) {
            const cdnRes = await fetch(`https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/ar-tafseer-al-saddi/${surahNum}/${ayahNum}.json`);
            const cdnData = await cdnRes.json();
            if (cdnData?.text) {
                tafsirText = cdnData.text.trim();
            }
        }

        if (tafsirText) {
            await offlineDBPut('kv', { key: cacheKey, tafsirText });
            bodyBox.innerHTML = `<p class="leading-loose">${tafsirText}</p>`;
        } else {
            throw new Error('Saadi tafsir fetch failed');
        }
    } catch (e) {
        bodyBox.innerHTML = `
            <div class="text-center py-4 text-amber-700 dark:text-amber-300 text-xs font-bold">
                <i class="fa-solid fa-wifi text-lg mb-1.5 block"></i>
                تعذر تحميل تفسير السعدي حالياً. تأكد من اتصالك بالإنترنت وسيتم حفظ التفسير تلقائياً للقراءة لاحقاً بدون شبكة.
            </div>
        `;
    }
}

function closeVerseTafsirModal() {
    const modal = document.getElementById('verseTafsirModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    scheduleVerseHighlightFade(1500);
}

function copyCurrentTafsirText() {
    if (!selectedContextVerse) return;
    const tafsirBody = document.getElementById('tafsirBodyBox')?.textContent?.trim() || '';
    const fullCopy = `﴿${selectedContextVerse.text}﴾ [سورة ${selectedContextVerse.surahName}: ${selectedContextVerse.ayahNum}]\n\nتفسير السعدي:\n${tafsirBody}`;
    copyText(fullCopy);
}

async function handleVerseActionHifz() {
    if (!selectedContextVerse) return;
    const { surahNum, ayahNum, surahName } = selectedContextVerse;
    closeVerseContextModal();

    const hSelect = document.getElementById('hifzSurahSelect');
    if (hSelect) {
        hSelect.value = String(surahNum);
    }

    switchTab('hifz');
    await loadHifzSurah(surahNum);

    const targetIdx = hifzWords.findIndex((w) => w.ayahNum === ayahNum);
    if (targetIdx !== -1) {
        hifzCurrentWordIdx = targetIdx;
        processedTokensCount = 0;
        hifzRecapMatchIdx = -1;
        for (let i = 0; i < hifzWords.length; i++) {
            hifzWords[i].status = i < targetIdx ? 'correct' : 'pending';
        }
        renderHifzWords();
        setTimeout(() => {
            const activeEl = document.getElementById(`hifz-word-${targetIdx}`);
            if (activeEl) {
                activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 80);
    }

    updateHifzStatus('idle', `جاهز للتسميع من سورة ${surahName} — آية ${ayahNum}`);
    showToast(`بدء التسميع من سورة ${surahName} (آية ${ayahNum})`);
    setTimeout(() => startHifzListening(), 250);
}

function toggleMushafSearch() {
    const bar = document.getElementById('mushafSearchBar');
    if (!bar) return;
    const willOpen = bar.classList.contains('hidden');
    bar.classList.toggle('hidden', !willOpen);
    if (willOpen) {
        ensureFullQuranAyahsLoaded().catch(() => {});
        const input = document.getElementById('mushafVerseSearchInput');
        if (input) setTimeout(() => input.focus(), 50);
    }
}

function normalizeArabicForSearch(str) {
    return (str || '')
        .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/[^\u0621-\u064A\s0-9]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

async function ensureFullQuranAyahsLoaded() {
    if (Array.isArray(fullQuranAyahsCache) && fullQuranAyahsCache.length > 0) {
        return fullQuranAyahsCache;
    }
    const storedFull = await offlineDBGet('kv', 'full_quran_search_v1');
    if (storedFull && Array.isArray(storedFull.data) && storedFull.data.length > 0) {
        fullQuranAyahsCache = storedFull.data;
        return fullQuranAyahsCache;
    }
    const [uthRes, simpRes] = await Promise.all([
        fetch('https://api.alquran.cloud/v1/quran/quran-uthmani'),
        fetch('https://api.alquran.cloud/v1/quran/quran-simple-clean')
    ]);
    const uthData = await uthRes.json();
    const simpData = await simpRes.json();

    const uthSurahs = uthData?.data?.surahs || [];
    const simpSurahs = simpData?.data?.surahs || [];
    const flat = [];

    uthSurahs.forEach((s, sIdx) => {
        const simpAyahs = simpSurahs[sIdx]?.ayahs || [];
        const sName = (s.name || '').replace(/^سُورَةُ\s*/i, '').trim() || surahsList[s.number - 1] || '';
        (s.ayahs || []).forEach((ayah, aIdx) => {
            const simpText = simpAyahs[aIdx]?.text || ayah.text;
            flat.push({
                page: ayah.page,
                surahNumber: s.number,
                surahName: sName,
                numberInSurah: ayah.numberInSurah,
                text: ayah.text,
                simpText: simpText,
                normText: normalizeArabicForSearch(`${ayah.text} ${simpText}`)
            });
        });
    });

    fullQuranAyahsCache = flat;
    await offlineDBPut('kv', { key: 'full_quran_search_v1', data: flat });
    return flat;
}

function renderMushafSearchResults(matchesList, resultsEl) {
    if (!matchesList || matchesList.length === 0) {
        resultsEl.innerHTML = '<p class="text-slate-300 py-1">لم يتم العثور على آيات مطابقة.</p>';
        return;
    }
    resultsEl.innerHTML = matchesList.slice(0, 20).map((m) => {
        const pg = m.page || 1;
        const sNum = m.surahNumber || m.surah?.number || 1;
        const aNum = m.numberInSurah || 1;
        const sName = m.surahName || (m.surah?.name || '').replace(/^سُورَةُ\s*/i, '').trim() || surahsList[sNum - 1] || '';
        return `
            <button type="button" onclick="jumpToSearchedVerse(${pg}, ${sNum}, ${aNum})" class="w-full text-right p-2.5 rounded-xl bg-slate-900 hover:bg-emerald-900/90 border border-emerald-700/70 transition block">
                <div class="flex items-center justify-between font-bold text-emerald-300 text-xs">
                    <span>سورة ${sName} — آية ${aNum}</span>
                    <span class="px-2 py-0.5 rounded bg-emerald-800/70 text-amber-200 text-[11px]">صفحة ${pg}</span>
                </div>
                <div class="font-quran text-base text-slate-100 leading-relaxed mt-1">${m.text}</div>
            </button>
        `;
    }).join('');
}

let liveSearchTimer = null;
function liveSearchMushafVerse() {
    const input = document.getElementById('mushafVerseSearchInput');
    const resultsEl = document.getElementById('mushafSearchResults');
    if (!input || !resultsEl) return;
    const q = input.value.trim();
    if (!q) {
        resultsEl.innerHTML = '';
        return;
    }
    if (liveSearchTimer) clearTimeout(liveSearchTimer);
    liveSearchTimer = setTimeout(() => {
        searchMushafVerse(true);
    }, 220);
}

async function searchMushafVerse(isLive = false) {
    const input = document.getElementById('mushafVerseSearchInput');
    const resultsEl = document.getElementById('mushafSearchResults');
    if (!input || !resultsEl) return;

    const rawQuery = input.value.trim();
    if (!rawQuery) {
        if (!isLive) {
            resultsEl.innerHTML = '<p class="text-amber-300">اكتب كلمة أو جزءاً من آية أولاً.</p>';
        } else {
            resultsEl.innerHTML = '';
        }
        return;
    }

    if (!isLive) {
        resultsEl.innerHTML = '<p class="text-emerald-300 py-1">جاري البحث في جميع آيات المصحف...</p>';
    }

    const normQuery = normalizeArabicForSearch(rawQuery);
    const tokens = normQuery.split(' ').filter(Boolean);
    if (tokens.length === 0) return;

    try {
        const allAyahs = await ensureFullQuranAyahsLoaded();
        const matches = allAyahs.filter((item) => tokens.every((tok) => item.normText.includes(tok)));
        renderMushafSearchResults(matches, resultsEl);
    } catch (e) {
        resultsEl.innerHTML = '<p class="text-red-400 py-1">تعذر إتمام البحث، تحقق من الاتصال بالإنترنت.</p>';
    }
}

function beginVerseHighlightFadeOut() {
    isVerseHighlightFading = true;
    const mushafSec = document.getElementById('section-mushaf');
    const container = mushafSec || document;

    container.querySelectorAll('[data-verse-highlighted="true"]').forEach((el) => {
        el.style.transition = 'background-color 1400ms ease-out, box-shadow 1400ms ease-out, color 1400ms ease-out';
        requestAnimationFrame(() => {
            el.style.backgroundColor = 'rgba(16, 185, 129, 0)';
            el.style.boxShadow = '0 0 0 0 rgba(16, 185, 129, 0)';
            el.classList.remove('ring-1', 'ring-emerald-400/70', 'font-bold');
        });
    });

    if (highlightVerseTimer) clearTimeout(highlightVerseTimer);
    highlightVerseTimer = setTimeout(() => {
        highlightedVerseKey = null;
        isVerseHighlightFading = false;
        container.querySelectorAll('[data-verse-highlighted="true"]').forEach((prev) => {
            prev.removeAttribute('data-verse-highlighted');
            prev.style.transition = '';
            prev.style.backgroundColor = '';
            prev.style.boxShadow = '';
            prev.classList.remove(
                'bg-emerald-200/90',
                'dark:bg-emerald-800/70',
                'text-emerald-950',
                'dark:text-emerald-100',
                'px-2',
                'py-0.5',
                'rounded-xl',
                'ring-1',
                'ring-emerald-400/70',
                'font-bold'
            );
        });
    }, 1450);
}

function scheduleVerseHighlightFade(delayMs = 2000) {
    if (highlightVerseTimer) clearTimeout(highlightVerseTimer);
    highlightVerseTimer = setTimeout(() => {
        beginVerseHighlightFadeOut();
    }, delayMs);
}

function applyVerseHighlightInDom(verseKey) {
    if (!verseKey) return null;
    const mushafSec = document.getElementById('section-mushaf');
    const container = mushafSec || document;

    container.querySelectorAll('[data-verse-highlighted="true"]').forEach((prev) => {
        if (prev.getAttribute('data-verse-key') !== verseKey) {
            prev.removeAttribute('data-verse-highlighted');
            prev.style.transition = '';
            prev.style.backgroundColor = '';
            prev.style.boxShadow = '';
            prev.classList.remove(
                'bg-emerald-200/90',
                'dark:bg-emerald-800/70',
                'text-emerald-950',
                'dark:text-emerald-100',
                'px-2',
                'py-0.5',
                'rounded-xl',
                'ring-1',
                'ring-emerald-400/70',
                'font-bold'
            );
        }
    });

    if (verseKey === '__clear__') return null;

    const targetEl = container.querySelector(`[data-verse-key="${verseKey}"]`);
    if (targetEl) {
        targetEl.setAttribute('data-verse-highlighted', 'true');
        targetEl.classList.add(
            'bg-emerald-200/90',
            'dark:bg-emerald-800/70',
            'text-emerald-950',
            'dark:text-emerald-100',
            'px-2',
            'py-0.5',
            'rounded-xl',
            'ring-1',
            'ring-emerald-400/70',
            'font-bold'
        );
        if (!isVerseHighlightFading) {
            targetEl.style.transition = 'none';
            targetEl.style.backgroundColor = '';
            targetEl.style.boxShadow = '';
        }
    }
    return targetEl;
}

function jumpToSearchedVerse(pageNum, surahNum, ayahNum) {
    const parsedPage = parseInt(pageNum, 10);
    const sNum = parseInt(surahNum, 10) || 0;
    const aNum = parseInt(ayahNum, 10) || 0;

    if (!parsedPage || parsedPage < 1 || parsedPage > TOTAL_MUSHAF_PAGES) {
        showToast('تعذر تحديد رقم صفحة الآية بدقة');
        return;
    }

    if (highlightVerseTimer) clearTimeout(highlightVerseTimer);
    isVerseHighlightFading = false;

    const verseKey = (sNum && aNum) ? `${sNum}:${aNum}` : null;
    highlightedVerseKey = verseKey;

    const searchBar = document.getElementById('mushafSearchBar');
    if (searchBar) searchBar.classList.add('hidden');

    mushafPageCache.delete(parsedPage);
    currentMushafPage = parsedPage;

    currentTabName = 'mushaf';
    document.querySelectorAll('.tab-section').forEach((sec) => sec.classList.add('hidden'));
    const mushafSec = document.getElementById('section-mushaf');
    if (mushafSec) {
        mushafSec.classList.remove('hidden');
        mushafSec.classList.add('flex-1', 'flex', 'flex-col');
    }
    document.querySelectorAll('.nav-tab').forEach((btn) => {
        btn.className = 'nav-tab px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-slate-700';
    });
    const activeMushafTab = document.getElementById('tab-mushaf');
    if (activeMushafTab) {
        activeMushafTab.className = 'nav-tab active px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition bg-emerald-600 text-white shadow-md shadow-emerald-600/20';
    }
    syncStickyBannersVisibility();
    setMushafFullscreenState(true);

    loadMushafPage(parsedPage, 0).then(() => {
        const scrollToVerse = (attempt = 0) => {
            const el = applyVerseHighlightInDom(verseKey);
            if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } else if (attempt < 8) {
                setTimeout(() => scrollToVerse(attempt + 1), 100);
            }
        };
        setTimeout(() => scrollToVerse(0), 60);

        if (searchVerseAudioEnabled && !audioEl.muted) {
            playSearchedVerseAudio(sNum, aNum, () => scheduleVerseHighlightFade(2000));
        } else {
            scheduleVerseHighlightFade(2000);
        }
    });
}

function saveCurrentMushafBookmark() {
    const headingEl = document.getElementById('mushafHeading');
    const infoEl = document.getElementById('mushafPageInfo');
    const surahTitle = headingEl ? headingEl.textContent : `صفحة ${currentMushafPage}`;
    const pageInfo = infoEl ? infoEl.textContent : `صفحة ${currentMushafPage}`;
    const existingIdx = savedMushafBookmarks.findIndex((b) => b.page === currentMushafPage);

    if (existingIdx !== -1) {
        savedMushafBookmarks.splice(existingIdx, 1);
        saveAppState();
        updateMushafBookmarkIcon();
        renderSavedBookmarks();
        showToast(`تم إلغاء الحفظ لصفحة ${currentMushafPage}`);
        return;
    }

    savedMushafBookmarks.unshift({
        page: currentMushafPage,
        title: surahTitle,
        info: pageInfo,
        savedAt: new Date().toLocaleDateString('ar-EG')
    });
    savedMushafBookmarks = savedMushafBookmarks.slice(0, 20);
    saveAppState();
    updateMushafBookmarkIcon();
    renderSavedBookmarks();
    showToast(`تم حفظ صفحة ${currentMushafPage} في المحفوظات`);
}

function updateMushafBookmarkIcon() {
    const icon = document.getElementById('mushafBookmarkIcon');
    const btn = document.getElementById('mushafBookmarkBtn');
    const isSaved = savedMushafBookmarks.some((b) => b.page === currentMushafPage);
    if (icon) {
        icon.classList.toggle('fa-solid', isSaved);
        icon.classList.toggle('fa-regular', !isSaved);
    }
    if (btn) {
        btn.classList.toggle('bg-amber-600/90', isSaved);
        btn.classList.toggle('hover:bg-amber-500', isSaved);
        btn.classList.toggle('bg-emerald-600/90', !isSaved);
        btn.classList.toggle('hover:bg-emerald-500', !isSaved);
    }
}

function renderSavedBookmarks() {
    const listEl = document.getElementById('savedBookmarksList');
    const badgeEl = document.getElementById('bookmarksCountBadge');
    if (badgeEl) badgeEl.textContent = String(savedMushafBookmarks.length);
    if (!listEl) return;

    if (savedMushafBookmarks.length === 0) {
        listEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-3">لا توجد صفحات محفوظة بعد. اضغط على علامة الحفظ أعلى المصحف.</p>`;
        return;
    }

    listEl.innerHTML = savedMushafBookmarks.map((b) => `
        <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700">
            <button type="button" onclick="openSavedBookmarkPage(${b.page})" class="text-right flex-1 min-w-0">
                <div class="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 truncate">${b.title}</div>
                <div class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${b.info} — ${b.savedAt || ''}</div>
            </button>
            <button type="button" onclick="deleteSavedBookmark(${b.page})" class="w-7 h-7 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50 flex items-center justify-center text-xs transition shrink-0" title="حذف المحفوظ">
                <i class="fa-solid fa-trash"></i>
            </button>
        </div>
    `).join('');
}

function openSavedBookmarkPage(pageNum) {
    closeSettingsModal();
    switchTab('mushaf');
    loadMushafPage(pageNum, 0);
    showToast(`تم الانتقال إلى صفحة ${pageNum}`);
}

function deleteSavedBookmark(pageNum) {
    savedMushafBookmarks = savedMushafBookmarks.filter((b) => b.page !== pageNum);
    saveAppState();
    updateMushafBookmarkIcon();
    renderSavedBookmarks();
    showToast('تم حذف الصفحة من المحفوظات');
}

function setupMushafSliderInteraction() {
    const slider = document.getElementById('mushafPageSlider');
    if (!slider || slider.dataset.dragBound === 'true') return;
    slider.dataset.dragBound = 'true';

    let isScrubbing = false;

    const calcPageFromClientX = (clientX) => {
        const rect = slider.getBoundingClientRect();
        if (!rect.width) return currentMushafPage;
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const rtlRatio = 1 - ratio;
        const rawPage = 1 + rtlRatio * (TOTAL_MUSHAF_PAGES - 1);
        return Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, Math.round(rawPage)));
    };

    slider.addEventListener('pointerdown', (e) => {
        isScrubbing = true;
        try { slider.setPointerCapture(e.pointerId); } catch (err) {}
        const pg = calcPageFromClientX(e.clientX);
        slider.value = pg;
        previewMushafSlider(pg);
    });

    slider.addEventListener('pointermove', (e) => {
        if (!isScrubbing) return;
        const pg = calcPageFromClientX(e.clientX);
        if (Number(slider.value) !== pg) {
            slider.value = pg;
            previewMushafSlider(pg);
        }
    });

    const finishScrub = (e) => {
        if (!isScrubbing) return;
        isScrubbing = false;
        try { slider.releasePointerCapture(e.pointerId); } catch (err) {}
        const finalPage = calcPageFromClientX(e.clientX);
        slider.value = finalPage;
        goToMushafPage(finalPage);
    };

    slider.addEventListener('pointerup', finishScrub);
    slider.addEventListener('pointercancel', finishScrub);
}

function setupMushafSwipe() {
    setupMushafSliderInteraction();
    setupMushafVerseLongPress();
    const shell = document.getElementById('mushafPageShell');
    const contentArea = document.getElementById('mushafPageContentArea');
    if (!shell || shell.dataset.swipeBound === 'true') return;
    shell.dataset.swipeBound = 'true';

    let startX = 0;
    let startY = 0;
    let currentDx = 0;
    let isHorizontalSwipe = false;
    let touchMoved = false;
    let lastTapTime = 0;
    let singleTapTimer = null;

    const resetContentTransform = (animate = true) => {
        if (!contentArea) return;
        contentArea.style.transition = animate ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease' : 'none';
        contentArea.style.transform = 'translate3d(0, 0, 0)';
        contentArea.style.opacity = '1';
    };

    const registerTapSequence = (targetEl) => {
        if (suppressNextMushafTap) {
            suppressNextMushafTap = false;
            return;
        }
        if (targetEl && targetEl.closest('button, select, input, a, #mushafBottomSliderBar, #mushafTopBar, #mushafSearchBar')) return;
        const now = Date.now();
        if (now - lastTapTime < 420) {
            clearTimeout(singleTapTimer);
            lastTapTime = 0;
            toggleMushafFullscreen();
            showToast(isMushafFullscreen ? 'وضع ملء الشاشة' : 'تم الخروج من وضع ملء الشاشة');
        } else {
            lastTapTime = now;
            clearTimeout(singleTapTimer);
            singleTapTimer = setTimeout(() => {
                if (isMushafFullscreen) {
                    toggleMushafControlsVisibility();
                }
            }, 280);
        }
    };

    shell.addEventListener('dblclick', (e) => {
        if (currentTabName !== 'mushaf') return;
        if (e.target.closest('button, select, input, a, #mushafBottomSliderBar, #mushafTopBar, #mushafSearchBar')) return;
        clearTimeout(singleTapTimer);
        lastTapTime = 0;
        toggleMushafFullscreen();
    });

    shell.addEventListener('touchstart', (e) => {
        if (e.target.closest('#mushafBottomSliderBar, input[type="range"], select, button, a')) {
            isHorizontalSwipe = false;
            touchMoved = true;
            return;
        }
        if (!e.touches || e.touches.length !== 1) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        currentDx = 0;
        isHorizontalSwipe = false;
        touchMoved = false;
        if (contentArea) contentArea.style.transition = 'none';
    }, { passive: true });

    shell.addEventListener('touchmove', (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        const dx = e.touches[0].clientX - startX;
        const dy = e.touches[0].clientY - startY;
        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
            touchMoved = true;
        }
        if (!isMushafFullscreen) return;
        if (e.target.closest('#mushafBottomSliderBar, input[type="range"]')) return;
        if (!isHorizontalSwipe && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.35) {
            isHorizontalSwipe = true;
        }
        if (isHorizontalSwipe && contentArea) {
            currentDx = dx;
            const damped = Math.max(-110, Math.min(110, dx * 0.45));
            contentArea.style.transform = `translate3d(${damped}px, 0, 0)`;
            contentArea.style.opacity = String(Math.max(0.55, 1 - Math.abs(damped) / 260));
        }
    }, { passive: true });

    shell.addEventListener('touchend', (e) => {
        const endX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : startX;
        const endY = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : startY;
        const dx = isHorizontalSwipe ? currentDx : (endX - startX);
        const dy = endY - startY;

        if (!isMushafFullscreen) {
            resetContentTransform(false);
            if (!touchMoved && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
                registerTapSequence(e.target);
            }
            isHorizontalSwipe = false;
            currentDx = 0;
            touchMoved = false;
            return;
        }

        if (isHorizontalSwipe && Math.abs(dx) > 55) {
            clearTimeout(singleTapTimer);
            const goingNext = dx > 0 && currentMushafPage < TOTAL_MUSHAF_PAGES;
            const goingPrev = dx < 0 && currentMushafPage > 1;
            if (goingNext || goingPrev) {
                const nextPage = goingNext ? currentMushafPage + 1 : currentMushafPage - 1;
                if (contentArea) {
                    contentArea.style.transition = 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease';
                    contentArea.style.transform = `translate3d(${goingNext ? 90 : -90}px, 0, 0)`;
                    contentArea.style.opacity = '0.2';
                }
                setTimeout(() => {
                    loadMushafPage(nextPage, goingNext ? 1 : -1).then(() => {
                        if (contentArea) {
                            contentArea.style.transition = 'none';
                            contentArea.style.transform = `translate3d(${goingNext ? -45 : 45}px, 0, 0)`;
                            contentArea.style.opacity = '0.4';
                            void contentArea.offsetWidth;
                            resetContentTransform(true);
                        }
                    });
                }, 110);
            } else {
                resetContentTransform(true);
            }
        } else {
            resetContentTransform(true);
            if (!isHorizontalSwipe && !touchMoved && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
                registerTapSequence(e.target);
            }
        }
        isHorizontalSwipe = false;
        currentDx = 0;
        touchMoved = false;
    }, { passive: true });
}

function buildMushafPageFromAyahs(pageNum, ayahs) {
    const firstAyah = ayahs[0];
    const surahNumber = firstAyah?.surah?.number || 1;
    const surahNameRaw = firstAyah?.surah?.name || `سورة ${surahsList[surahNumber - 1] || ''}`;
    const surahNameClean = surahNameRaw.replace(/^سُورَةُ\s*/i, '').trim() || surahsList[surahNumber - 1];
    const juz = firstAyah?.juz || 1;

    let html = '';
    let lastSurahInPage = null;

    ayahs.forEach((ayah) => {
        const sNum = ayah.surah?.number || surahNumber;
        const sNameClean = (ayah.surah?.name || '').replace(/^سُورَةُ\s*/i, '').trim() || surahsList[sNum - 1];

        if (sNum !== lastSurahInPage && ayah.numberInSurah === 1) {
            lastSurahInPage = sNum;
            html += `
                <div class="my-1.5 py-1 px-3 rounded-xl bg-gradient-to-r from-emerald-700 via-emerald-100 to-emerald-700 text-slate-900 text-center font-quran text-lg sm:text-xl font-bold border border-emerald-600/40 shadow-sm">
                    سُورَةُ ${sNameClean}
                </div>
            `;
            if (sNum !== 1 && sNum !== 9) {
                html += `
                    <div class="text-center font-quran text-base sm:text-lg text-emerald-900 dark:text-emerald-300 mb-1">
                        بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
                    </div>
                `;
            }
        } else if (lastSurahInPage === null) {
            lastSurahInPage = sNum;
        }

        let ayahText = ayah.text.trim();
        if (sNum !== 1 && sNum !== 9 && ayah.numberInSurah === 1) {
            ayahText = ayahText.replace(/^بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s*/u, '').trim();
        }

        const verseKey = `${sNum}:${ayah.numberInSurah}`;
        const isHighlighted = highlightedVerseKey === verseKey;
        const highlightClasses = isHighlighted
            ? 'bg-emerald-200/90 dark:bg-emerald-800/70 text-emerald-950 dark:text-emerald-100 px-2 py-0.5 rounded-xl ring-1 ring-emerald-400/70 font-bold'
            : '';

        html += `<span data-verse-key="${verseKey}" ${isHighlighted ? 'data-verse-highlighted="true"' : ''} class="mushaf-verse-item ${highlightClasses}">${ayahText}</span> <span class="inline-flex items-center justify-center w-5 h-5 mx-0.5 text-[10px] font-sans font-bold text-emerald-800 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-900/70 rounded-full border border-emerald-400/70 align-middle">${ayah.numberInSurah}</span> `;
    });

    return {
        page: pageNum,
        surahNumber,
        surahNameClean,
        juz,
        html: `<div class="w-full max-w-2xl mx-auto tracking-normal">${html}</div>`
    };
}

async function fetchMushafPageData(pageNum) {
    if (mushafPageCache.has(pageNum)) return mushafPageCache.get(pageNum);

    const storedPage = await offlineDBGet('pages', pageNum);
    if (storedPage && storedPage.html) {
        mushafPageCache.set(pageNum, storedPage);
        return storedPage;
    }

    const res = await fetch(`https://api.alquran.cloud/v1/page/${pageNum}/quran-uthmani`);
    const data = await res.json();
    if (data.code !== 200 || !data.data || !Array.isArray(data.data.ayahs)) return null;

    const result = buildMushafPageFromAyahs(pageNum, data.data.ayahs);
    mushafPageCache.set(pageNum, result);
    offlineDBPut('pages', result).catch(() => {});
    return result;
}

function prefetchAdjacentPages(pageNum) {
    [pageNum + 1, pageNum - 1].forEach((p) => {
        if (p >= 1 && p <= TOTAL_MUSHAF_PAGES && !mushafPageCache.has(p)) {
            fetchMushafPageData(p).catch(() => {});
        }
    });
}

async function loadMushafPage(pageNum, direction = 0) {
    const targetPage = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, parseInt(pageNum, 10) || 1));
    currentMushafPage = targetPage;
    saveAppState();

    const mushafSection = document.getElementById('section-mushaf');
    const area = mushafSection ? mushafSection.querySelector('#mushafPageContentArea') : document.getElementById('mushafPageContentArea');
    const slider = mushafSection ? mushafSection.querySelector('#mushafPageSlider') : document.getElementById('mushafPageSlider');
    const fraction = mushafSection ? mushafSection.querySelector('#mushafPageFraction') : document.getElementById('mushafPageFraction');
    if (slider) slider.value = targetPage;
    if (fraction) fraction.textContent = `${targetPage} / ${TOTAL_MUSHAF_PAGES}`;
    updateMushafBookmarkIcon();

    try {
        const pageData = await fetchMushafPageData(targetPage);
        if (pageData && area) {
            const headingEl = mushafSection ? mushafSection.querySelector('#mushafHeading') : document.getElementById('mushafHeading');
            const infoEl = mushafSection ? mushafSection.querySelector('#mushafPageInfo') : document.getElementById('mushafPageInfo');
            const surahSelectEl = mushafSection ? mushafSection.querySelector('#mushafSurahSelect') : document.getElementById('mushafSurahSelect');
            if (headingEl) headingEl.textContent = `سورة ${pageData.surahNameClean}`;
            if (infoEl) infoEl.textContent = `صفحة ${targetPage} ، جزء ${pageData.juz}`;
            if (surahSelectEl) surahSelectEl.value = pageData.surahNumber;
            area.innerHTML = pageData.html;
            fitMushafPageToViewport();
            if (highlightedVerseKey) {
                applyVerseHighlightInDom(highlightedVerseKey);
            }
            prefetchAdjacentPages(targetPage);
        }
    } catch (e) {
        if (area) {
            area.innerHTML = `
                <div class="text-center font-sans py-10 px-4">
                    <i class="fa-solid fa-wifi text-3xl text-amber-500 mb-3"></i>
                    <p class="text-slate-700 dark:text-slate-200 font-bold text-sm mb-2">هذه الصفحة غير محفوظة بعد في وضع بدون إنترنت</p>
                    <p class="text-xs text-slate-500 dark:text-slate-400 mb-4">اتصل بالإنترنت مرة واحدة واضغط «تنزيل المصحف كاملاً أوفلاين» من الإعدادات لتعمل جميع الصفحات الـ 604 بدون شبكة.</p>
                    <button type="button" onclick="openSettingsModal()" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">فتح الإعدادات</button>
                </div>
            `;
        }
    }
}

function goToMushafPage(pageNum) {
    hideMushafSliderPreview();
    loadMushafPage(pageNum, 0);
}

function hideMushafSliderPreview() {
    const badge = document.getElementById('mushafSliderPreviewBadge');
    if (badge) badge.classList.add('hidden');
}

function previewMushafSlider(val) {
    const clamped = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, parseInt(val, 10) || 1));
    const fraction = document.getElementById('mushafPageFraction');
    const slider = document.getElementById('mushafPageSlider');
    const badge = document.getElementById('mushafSliderPreviewBadge');
    const pageEl = document.getElementById('mushafSliderPreviewPage');
    const metaEl = document.getElementById('mushafSliderPreviewMeta');

    if (slider && Number(slider.value) !== clamped) {
        slider.value = clamped;
    }
    if (fraction) {
        fraction.style.transition = 'opacity 120ms ease';
        fraction.textContent = `${clamped} / ${TOTAL_MUSHAF_PAGES}`;
    }
    if (badge && pageEl && metaEl) {
        badge.classList.remove('hidden');
        pageEl.textContent = `صفحة ${clamped}`;
        const cached = mushafPageCache.get(clamped);
        if (cached) {
            metaEl.textContent = `سورة ${cached.surahNameClean} - الجزء ${cached.juz}`;
        } else {
            const approxJuz = Math.min(30, Math.max(1, Math.ceil(clamped / 20.13)));
            metaEl.textContent = `الجزء ${approxJuz}`;
            fetchMushafPageData(clamped).then((d) => {
                if (d && Number(document.getElementById('mushafPageSlider')?.value) === clamped) {
                    metaEl.textContent = `سورة ${d.surahNameClean} - الجزء ${d.juz}`;
                }
            }).catch(() => {});
        }
    }
}

async function goToMushafSurah(surahNumber) {
    const sNum = parseInt(surahNumber, 10) || 1;
    try {
        const allAyahs = await ensureFullQuranAyahsLoaded();
        const firstAyahOfSurah = allAyahs.find((a) => a.surahNumber === sNum);
        if (firstAyahOfSurah && firstAyahOfSurah.page) {
            loadMushafPage(firstAyahOfSurah.page, 0);
            return;
        }
    } catch (e) {}

    try {
        const res = await fetch(`https://api.alquran.cloud/v1/surah/${sNum}`);
        const data = await res.json();
        const startPage = data?.data?.ayahs?.[0]?.page || 1;
        loadMushafPage(startPage, 0);
    } catch (e) {
        loadMushafPage(1, 0);
    }
}

/* =========================================================================
   5. المحفّظ الذكي للتسميع — معالجة الرسم العثماني والمدود والشدة والتكرار
   ========================================================================= */
function updateHifzSheikhLabel() {
    const lbl = document.getElementById('hifzCorrectBtnLabel');
    if (lbl && recitersData[currentReciter]) {
        lbl.textContent = `تصحيح بصوت ${recitersData[currentReciter].shortName}`;
    }
}

function normalizeArabicForHifz(text) {
    if (!text) return '';
    let clean = text
        .replace(/\u0670/g, 'ا')
        .replace(/[\u064B-\u0650\u0652-\u065F\u06D6-\u06ED\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/([\u0621-\u064A])\u0651/g, '$1$1')
        .replace(/\u0651/g, '')
        .replace(/[^\u0621-\u064A]/g, '')
        .trim();

    clean = clean
        .replace(/ا{2,}/g, 'ا')
        .replace(/و{2,}/g, 'و')
        .replace(/ي{2,}/g, 'ي');

    const specialWordsMap = {
        'الرحمن': 'الرحمان', 'رحمن': 'رحمان',
        'العلمين': 'العالمين', 'علمين': 'عالمين',
        'ملك': 'مالك', 'ملكي': 'مالكي',
        'الصلوه': 'الصلاه', 'صلوه': 'صلاه',
        'الزكوه': 'الزكاه', 'زكوه': 'زكاه',
        'الحيوه': 'الحياه', 'حيوه': 'حياه',
        'السموت': 'السماوات', 'سموت': 'سماوات', 'السماوات': 'السماوات',
        'يايها': 'ياايها', 'ياايها': 'ياايها',
        'ياهل': 'يااهل', 'يااهل': 'يااهل',
        'يبني': 'يابني', 'يابني': 'يابني',
        'يقوم': 'ياقوم', 'ياقوم': 'ياقوم',
        'يمريم': 'يامريم', 'يامريم': 'يامريم',
        'يموسي': 'ياموسي', 'ياموسي': 'ياموسي',
        'يعيسي': 'ياعيسي', 'ياعيسي': 'ياعيسي',
        'يانوح': 'يانوح', 'ينوح': 'يانوح',
        'اولئك': 'اولائك', 'اوليك': 'اولائك',
        'هؤلاء': 'هاؤلاء', 'هاولا': 'هاؤلاء', 'هولا': 'هاؤلاء',
        'هذا': 'هاذا', 'هذه': 'هاذه', 'هذان': 'هاذان', 'هذين': 'هاذين',
        'ذلك': 'ذالك', 'ذلكم': 'ذالكم', 'ذلكما': 'ذالكما',
        'لكن': 'لاكن', 'اله': 'الاه', 'الهكم': 'الاهكم', 'الهنا': 'الاهنا',
        'الشيطن': 'الشيطان', 'شيطن': 'شيطان',
        'القرءان': 'القران', 'قرءان': 'قران',
        'الانسن': 'الانسان', 'انسن': 'انسان',
        'لئلا': 'ليلا',
        'الضالين': 'الضالين', 'الضآلين': 'الضالين',
        'ءامنوا': 'امنوا', 'امنوا': 'امنوا',
        'ءادم': 'ادم', 'ادم': 'ادم',
        'ءاخر': 'اخر', 'اخر': 'اخر',
        'ءايات': 'ايات', 'ايات': 'ايات', 'ايت': 'ايات'
    };

    return specialWordsMap[clean] || clean;
}

function computeEditDistance(a, b) {
    const len1 = a.length;
    const len2 = b.length;
    const dp = Array.from({ length: len1 + 1 }, () => Array(len2 + 1).fill(0));
    for (let i = 0; i <= len1; i++) dp[i][0] = i;
    for (let j = 0; j <= len2; j++) dp[0][j] = j;
    for (let i = 1; i <= len1; i++) {
        for (let j = 1; j <= len2; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        }
    }
    return dp[len1][len2];
}

function isWordSimilar(spoken, expectedObjOrClean, expectedAltClean = '') {
    if (!spoken) return false;
    const expected = typeof expectedObjOrClean === 'string'
        ? expectedObjOrClean
        : (expectedObjOrClean?.clean || '');
    const altExpected = typeof expectedObjOrClean === 'object' && expectedObjOrClean?.altClean
        ? expectedObjOrClean.altClean
        : expectedAltClean;

    if (!expected) return false;

    if (spoken === expected || (altExpected && spoken === altExpected)) return true;

    const collapseDoubles = (s) => s.replace(/([\u0621-\u064A])\1+/g, '$1');
    const spokenCollapsed = collapseDoubles(spoken);
    const expectedCollapsed = collapseDoubles(expected);
    const altCollapsed = altExpected ? collapseDoubles(altExpected) : '';

    if (spokenCollapsed === expectedCollapsed || (altCollapsed && spokenCollapsed === altCollapsed)) {
        return true;
    }

    const getConsonantSkeleton = (s) => s.replace(/[اوي]/g, '');
    const sSkel = getConsonantSkeleton(spokenCollapsed);
    const eSkel = getConsonantSkeleton(expectedCollapsed);
    const aSkel = altCollapsed ? getConsonantSkeleton(altCollapsed) : '';

    if (sSkel.length >= 2 && (sSkel === eSkel || (aSkel && sSkel === aSkel))) {
        return true;
    }

    const targetBase = altCollapsed || expectedCollapsed;
    const maxLen = Math.max(spokenCollapsed.length, targetBase.length);
    if (maxLen >= 5) {
        const dist = computeEditDistance(spokenCollapsed, targetBase);
        if (dist <= 1) return true;
    }

    return false;
}

function resetHifzSession() {
    const wasListening = isHifzListening;
    if (wasListening) {
        stopHifzListening();
    }

    hifzCurrentWordIdx = 0;
    processedTokensCount = 0;
    hifzRecapMatchIdx = -1;

    if (Array.isArray(hifzWords)) {
        hifzWords.forEach((w) => {
            w.status = 'pending';
        });
    }

    const corrAudio = document.getElementById('hifzCorrectionAudio');
    if (corrAudio) {
        corrAudio.pause();
        corrAudio.currentTime = 0;
    }

    renderHifzWords();
    const container = document.getElementById('hifzWordsContainer');
    if (container) container.scrollTo({ top: 0, behavior: 'smooth' });

    updateHifzStatus('idle', 'تمت إعادة السورة من البداية — اضغط «بدء التسميع» أو ابدأ القراءة');
    showToast('تمت إعادة السورة من البداية');

    if (wasListening) {
        setTimeout(() => startHifzListening(), 150);
    }
}

async function loadHifzSurah(surahNumber) {
    stopHifzListening();
    const sNum = parseInt(surahNumber, 10) || 1;
    const container = document.getElementById('hifzWordsContainer');
    container.innerHTML = `<div class="flex flex-col items-center justify-center py-10 text-slate-400 font-sans text-sm"><i class="fa-solid fa-spinner fa-spin text-2xl text-emerald-600 mb-2"></i>جاري تحميل كلمات السورة من المصحف...</div>`;

    const populateHifzFromAyahs = (ayahsList, simpleAyahsList = []) => {
        hifzWords = [];
        hifzCurrentWordIdx = 0;
        hifzRecapMatchIdx = -1;

        ayahsList.forEach((ayah, aIdx) => {
            let ayahText = ayah.text.trim();
            let simpleText = (simpleAyahsList[aIdx]?.text || '').trim();

            if (sNum !== 1 && sNum !== 9 && aIdx === 0) {
                ayahText = ayahText.replace(/^بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ\s*/u, '').trim();
                simpleText = simpleText.replace(/^بسم الله الرحمن الرحيم\s*/u, '').trim();
            }

            const tokens = ayahText.split(/\s+/).filter(Boolean);
            const simpleTokens = simpleText ? simpleText.split(/\s+/).filter(Boolean) : [];

            tokens.forEach((word, wIdx) => {
                const clean = normalizeArabicForHifz(word);
                const altWord = simpleTokens[wIdx] || '';
                const altClean = altWord ? normalizeArabicForHifz(altWord) : '';
                if (clean.length > 0) {
                    hifzWords.push({
                        display: word,
                        clean,
                        altClean,
                        ayahNum: ayah.numberInSurah,
                        isEndOfAyah: wIdx === tokens.length - 1,
                        status: 'pending'
                    });
                }
            });
        });
        renderHifzWords();
        updateHifzStatus('idle', 'اضغط على «بدء التسميع» واقرأ؛ ستظهر كل كلمة تنطقها بشكل صحيح');
    };

    try {
        const cachedSurah = await offlineDBGet('kv', `surah_uthmani_${sNum}`);
        if (cachedSurah && Array.isArray(cachedSurah.ayahs)) {
            populateHifzFromAyahs(cachedSurah.ayahs, cachedSurah.simpleAyahs || []);
            return;
        }

        const storedFull = await offlineDBGet('kv', 'full_quran_search_v1');
        if (storedFull && Array.isArray(storedFull.data)) {
            const surahItems = storedFull.data.filter((item) => item.surahNumber === sNum);
            if (surahItems.length > 0) {
                const uthList = surahItems.map((item) => ({ text: item.text, numberInSurah: item.numberInSurah }));
                const simpList = surahItems.map((item) => ({ text: item.simpText || '', numberInSurah: item.numberInSurah }));
                populateHifzFromAyahs(uthList, simpList);
                return;
            }
        }

        const [uthRes, simpRes] = await Promise.all([
            fetch(`https://api.alquran.cloud/v1/surah/${sNum}/quran-uthmani`),
            fetch(`https://api.alquran.cloud/v1/surah/${sNum}/quran-simple-clean`).catch(() => null)
        ]);
        const quranData = await uthRes.json();
        const simpleData = simpRes ? await simpRes.json().catch(() => null) : null;

        if (quranData.code === 200 && quranData.data && Array.isArray(quranData.data.ayahs)) {
            const simpleAyahs = simpleData?.data?.ayahs || [];
            await offlineDBPut('kv', {
                key: `surah_uthmani_${sNum}`,
                ayahs: quranData.data.ayahs,
                simpleAyahs
            });
            populateHifzFromAyahs(quranData.data.ayahs, simpleAyahs);
        }
    } catch (err) {
        container.innerHTML = `<p class="text-center text-amber-600 dark:text-amber-400 font-sans py-8 font-bold">لتحميل السور بدون إنترنت، افتح الإعدادات واضغط «تنزيل المصحف كاملاً أوفلاين» مرة واحدة.</p>`;
    }
}

function renderHifzWords() {
    const container = document.getElementById('hifzWordsContainer');
    const counter = document.getElementById('hifzProgressCounter');
    if (!container) return;
    counter.textContent = `${hifzCurrentWordIdx} / ${hifzWords.length}`;

    let html = '';
    hifzWords.forEach((w, idx) => {
        let wordClass = 'inline-block px-2 py-0.5 mx-0.5 my-0.5 rounded-lg transition-all duration-200 ';
        if (w.status === 'correct') {
            wordClass += 'text-emerald-800 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-950/70 font-bold';
        } else if (w.status === 'error') {
            wordClass += 'text-white bg-red-600 font-bold shadow-md scale-105 animate-pulse';
        } else {
            if (idx === hifzCurrentWordIdx && isHifzListening) wordClass += 'border-b-2 border-amber-500 ';
            wordClass += isHifzMasked ? 'bg-slate-200/80 dark:bg-slate-800/90 text-transparent select-none rounded-md' : 'text-slate-700 dark:text-slate-300';
        }

        html += `<span id="hifz-word-${idx}" class="${wordClass}">${w.display}</span>`;
        if (w.isEndOfAyah) {
            html += `<span class="inline-flex items-center justify-center w-7 h-7 mx-1 text-xs font-sans font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-900/60 rounded-full border border-emerald-300 dark:border-emerald-700 align-middle">${w.ayahNum}</span>`;
        }
    });
    container.innerHTML = html;
}

function toggleHifzVisibility() {
    isHifzMasked = !isHifzMasked;
    const btn = document.getElementById('toggleHifzMaskBtn');
    btn.innerHTML = isHifzMasked
        ? `<i class="fa-solid fa-eye"></i><span>إظهار الكلمات للمساعدة</span>`
        : `<i class="fa-solid fa-eye-slash"></i><span>إخفاء الكلمات القادمة</span>`;
    saveAppState();
    renderHifzWords();
}

function updateHifzStatus(state, message) {
    const indicator = document.getElementById('hifzMicIndicator');
    const textEl = document.getElementById('hifzStatusText');
    textEl.textContent = message;
    if (state === 'listening') {
        indicator.className = 'w-3 h-3 rounded-full bg-emerald-500 animate-ping shrink-0';
    } else if (state === 'error') {
        indicator.className = 'w-3 h-3 rounded-full bg-red-600 shrink-0';
    } else {
        indicator.className = 'w-3 h-3 rounded-full bg-slate-400 shrink-0';
    }
}

function toggleHifzListening() {
    if (isHifzListening) stopHifzListening();
    else startHifzListening();
}

function startHifzListening() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
        showToast("متصفحك لا يدعم التعرف الصوتي، يرجى استخدام Chrome أو Edge");
        return;
    }
    if (hifzWords[hifzCurrentWordIdx] && hifzWords[hifzCurrentWordIdx].status === 'error') {
        hifzWords[hifzCurrentWordIdx].status = 'pending';
        renderHifzWords();
    }
    processedTokensCount = 0;
    hifzRecapMatchIdx = -1;
    speechRecognition = new SpeechRec();
    speechRecognition.lang = 'ar-SA';
    speechRecognition.continuous = true;
    speechRecognition.interimResults = true;

    speechRecognition.onstart = () => {
        isHifzListening = true;
        const btn = document.getElementById('hifzStartBtn');
        btn.className = 'px-5 py-3 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm shadow-lg flex items-center gap-2 transition';
        btn.innerHTML = `<i class="fa-solid fa-stop"></i><span>إيقاف التسميع</span>`;
        updateHifzStatus('listening', 'جاري الاستماع... اقرأ الآيات بصوت واضح');
        renderHifzWords();
    };

    speechRecognition.onresult = (event) => {
        if (!isHifzListening) return;
        let fullSessionTranscript = '';
        let isFinalResult = false;
        for (let i = event.resultIndex; i < event.results.length; i++) {
            fullSessionTranscript += ' ' + event.results[i][0].transcript;
            if (event.results[i].isFinal) isFinalResult = true;
        }

        const tokens = fullSessionTranscript.trim().split(/\s+/).map(normalizeArabicForHifz).filter(Boolean);
        if (tokens.length < processedTokensCount) {
            processedTokensCount = 0;
        }

        while (processedTokensCount < tokens.length) {
            const spokenWord = tokens[processedTokensCount];
            const nextSpokenWord = tokens[processedTokensCount + 1] || '';
            const isLastInterim = !isFinalResult && (processedTokensCount === tokens.length - 1);

            if (hifzCurrentWordIdx >= hifzWords.length) {
                stopHifzListening();
                updateHifzStatus('idle', 'أحسنت! أتممت تسميع السورة بنجاح');
                return;
            }

            const expectedWord = hifzWords[hifzCurrentWordIdx];

            if (isWordSimilar(spokenWord, expectedWord)) {
                expectedWord.status = 'correct';
                hifzCurrentWordIdx++;
                processedTokensCount++;
                hifzRecapMatchIdx = -1;
                renderHifzWords();
                const activeEl = document.getElementById(`hifz-word-${hifzCurrentWordIdx}`);
                if (activeEl) {
                    activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
                continue;
            }

            if (nextSpokenWord && isWordSimilar(spokenWord + nextSpokenWord, expectedWord)) {
                expectedWord.status = 'correct';
                hifzCurrentWordIdx++;
                processedTokensCount += 2;
                hifzRecapMatchIdx = -1;
                renderHifzWords();
                continue;
            }

            const nextExpectedWord = hifzWords[hifzCurrentWordIdx + 1];
            if (nextExpectedWord) {
                const mergedExpected = {
                    clean: expectedWord.clean + nextExpectedWord.clean,
                    altClean: (expectedWord.altClean || expectedWord.clean) + (nextExpectedWord.altClean || nextExpectedWord.clean)
                };
                if (isWordSimilar(spokenWord, mergedExpected)) {
                    expectedWord.status = 'correct';
                    nextExpectedWord.status = 'correct';
                    hifzCurrentWordIdx += 2;
                    processedTokensCount++;
                    hifzRecapMatchIdx = -1;
                    renderHifzWords();
                    continue;
                }
            }

            if (hifzCurrentWordIdx > 0) {
                const recapWindowStart = Math.max(0, hifzCurrentWordIdx - 35);
                let foundRecapAt = -1;

                if (hifzRecapMatchIdx >= recapWindowStart && hifzRecapMatchIdx + 1 < hifzCurrentWordIdx) {
                    if (isWordSimilar(spokenWord, hifzWords[hifzRecapMatchIdx + 1])) {
                        foundRecapAt = hifzRecapMatchIdx + 1;
                    } else if (nextSpokenWord && isWordSimilar(spokenWord + nextSpokenWord, hifzWords[hifzRecapMatchIdx + 1])) {
                        foundRecapAt = hifzRecapMatchIdx + 1;
                        processedTokensCount++;
                    }
                }

                if (foundRecapAt === -1) {
                    for (let backIdx = hifzCurrentWordIdx - 1; backIdx >= recapWindowStart; backIdx--) {
                        if (isWordSimilar(spokenWord, hifzWords[backIdx])) {
                            foundRecapAt = backIdx;
                            break;
                        }
                        if (nextSpokenWord && isWordSimilar(spokenWord + nextSpokenWord, hifzWords[backIdx])) {
                            foundRecapAt = backIdx;
                            processedTokensCount++;
                            break;
                        }
                    }
                }

                if (foundRecapAt !== -1) {
                    hifzRecapMatchIdx = foundRecapAt;
                    processedTokensCount++;
                    updateHifzStatus('listening', `تكرار للوصل («${hifzWords[foundRecapAt].display}»)... أكمل نحو الآية التالية`);
                    continue;
                }
            }

            if (isLastInterim) {
                break;
            }

            expectedWord.status = 'error';
            stopHifzListening();
            renderHifzWords();
            updateHifzStatus('error', `خطأ عند كلمة «${expectedWord.display}» — اضغط على التصحيح لسماعها بصوت الشيخ`);
            return;
        }

        if (isFinalResult) {
            processedTokensCount = 0;
        }
    };

    speechRecognition.onend = () => {
        if (isHifzListening) {
            processedTokensCount = 0;
            try { speechRecognition.start(); } catch (e) {}
        }
    };

    try { speechRecognition.start(); } catch (e) { showToast("تعذر تشغيل الميكروفون"); }
}

function stopHifzListening() {
    isHifzListening = false;
    if (speechRecognition) {
        try { speechRecognition.stop(); } catch (e) {}
    }
    const btn = document.getElementById('hifzStartBtn');
    if (btn) {
        btn.className = 'px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-lg shadow-emerald-600/20 flex items-center gap-2 transition';
        btn.innerHTML = `<i class="fa-solid fa-microphone"></i><span>بدء التسميع</span>`;
    }
    renderHifzWords();
}

function skipHifzCurrentWord() {
    if (hifzWords.length === 0) return;
    const wasListening = isHifzListening;
    if (wasListening) stopHifzListening();

    if (hifzCurrentWordIdx < hifzWords.length) {
        hifzWords[hifzCurrentWordIdx].status = 'correct';
        hifzCurrentWordIdx = Math.min(hifzWords.length, hifzCurrentWordIdx + 1);
    }

    processedTokensCount = 0;
    hifzRecapMatchIdx = -1;
    renderHifzWords();

    if (hifzCurrentWordIdx >= hifzWords.length) {
        updateHifzStatus('idle', 'أحسنت! أتممت تسميع السورة');
        return;
    }

    const nextWord = hifzWords[hifzCurrentWordIdx];
    updateHifzStatus('idle', `تم التخطي — أكمل من كلمة «${nextWord.display}»`);
    if (wasListening) {
        setTimeout(() => startHifzListening(), 150);
    }
}

function correctMistakeWithSheikh() {
    if (hifzWords.length === 0) return;
    const targetWord = hifzWords[hifzCurrentWordIdx] || hifzWords[hifzWords.length - 1];
    const surahNum = parseInt(document.getElementById('hifzSurahSelect').value, 10) || 1;
    const ayahNum = targetWord.ayahNum || 1;
    const reciter = recitersData[currentReciter];
    const folder = reciter?.ayahFolder || 'Yasser_Ad-Dussary_128kbps';
    const fallbackFolder = reciter?.ayahFallbackFolder || 'Yasser_Ad-Dussary_128kbps';
    const sPad = surahNum.toString().padStart(3, '0');
    const aPad = ayahNum.toString().padStart(3, '0');
    const ayahAudioUrl = `https://everyayah.com/data/${folder}/${sPad}${aPad}.mp3`;
    const fallbackAudioUrl = `https://everyayah.com/data/${fallbackFolder}/${sPad}${aPad}.mp3`;

    const corrAudio = document.getElementById('hifzCorrectionAudio');
    if (corrAudio) {
        corrAudio.onerror = () => {
            if (corrAudio.src !== fallbackAudioUrl) {
                corrAudio.src = fallbackAudioUrl;
                corrAudio.play().catch(() => setSurahAudio(surahNum - 1, true));
            }
        };
        corrAudio.src = ayahAudioUrl;
        corrAudio.play().then(() => {
            showToast(`تصحيح الآية (${ayahNum}) بصوت ${reciter.shortName}`);
        }).catch(() => {
            corrAudio.src = fallbackAudioUrl;
            corrAudio.play().catch(() => setSurahAudio(surahNum - 1, true));
        });
    }
}

function refreshAzkarIfNewDay() {
    try {
        const raw = localStorage.getItem('wesaluk_full_state_v1');
        const state = raw ? JSON.parse(raw) : null;
        const todayKey = getTodayDateKey();
        if (!state || state.azkarDateKey !== todayKey) {
            azkarCounters = {};
            saveAppState();
        }
    } catch (e) {}
}

function filterAzkar(category) {
    refreshAzkarIfNewDay();
    currentAzkarCategory = category;
    const btnM = document.getElementById('btn-azkar-morning');
    const btnE = document.getElementById('btn-azkar-evening');
    if (category === 'morning') {
        btnM.className = 'px-5 py-2 rounded-xl text-sm font-bold bg-amber-500 text-white transition flex items-center gap-2';
        btnE.className = 'px-5 py-2 rounded-xl text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center gap-2';
    } else {
        btnE.className = 'px-5 py-2 rounded-xl text-sm font-bold bg-indigo-600 text-white transition flex items-center gap-2';
        btnM.className = 'px-5 py-2 rounded-xl text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center gap-2';
    }
    renderAzkar(category);
}

function renderAzkar(category) {
    const container = document.getElementById('azkarContainer');
    container.innerHTML = '';
    azkarData.filter((z) => z.type === category).forEach((zikr) => {
        if (azkarCounters[zikr.id] === undefined) azkarCounters[zikr.id] = zikr.count;
        const remaining = azkarCounters[zikr.id];
        const isDone = remaining === 0;
        const card = document.createElement('div');
        card.onclick = () => decrementZikr(zikr.id, zikr.count);
        card.className = `cursor-pointer select-none rounded-3xl p-6 border transition-all flex flex-col justify-between ${isDone ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 opacity-75' : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-emerald-500 shadow-sm'}`;
        card.innerHTML = `
            <div>
                <p class="font-quran text-xl sm:text-2xl leading-relaxed text-slate-800 dark:text-slate-100 mb-4">${zikr.text}</p>
                <p class="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 p-2.5 rounded-xl mb-4"><i class="fa-solid fa-sparkles ml-1"></i> ${zikr.benefit}</p>
            </div>
            <div class="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                <button type="button" onclick="event.stopPropagation(); copyText('${zikr.text.replace(/'/g, "\\'")}')" class="text-slate-400 hover:text-emerald-600 text-xs flex items-center gap-1 font-bold"><i class="fa-regular fa-copy"></i> نسخ</button>
                <div class="flex items-center gap-2">
                    <span class="text-xs text-slate-400">التكرار المتبقي:</span>
                    <span class="w-10 h-10 rounded-full flex items-center justify-center font-extrabold text-sm ${isDone ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white shadow-md'}">${isDone ? '<i class="fa-solid fa-check"></i>' : remaining}</span>
                </div>
            </div>
        `;
        container.appendChild(card);
    });
}

function decrementZikr(id, maxCount) {
    azkarCounters[id] = azkarCounters[id] > 0 ? azkarCounters[id] - 1 : maxCount;
    if (azkarCounters[id] === 0) showToast('تقبل الله طاعتك');
    saveAppState();
    renderAzkar(currentAzkarCategory);
}

function renderDuas() {
    const container = document.getElementById('duasContainer');
    container.innerHTML = '';
    duasData.forEach((dua) => {
        const card = document.createElement('div');
        card.className = 'bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between';
        card.innerHTML = `
            <div>
                <span class="inline-block px-3 py-1 rounded-full text-xs font-bold bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 mb-3">${dua.category}</span>
                <p class="font-quran text-xl sm:text-2xl leading-relaxed text-slate-800 dark:text-slate-100 mb-4">${dua.text}</p>
            </div>
            <div class="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-400">
                <span>${dua.source}</span>
                <button type="button" onclick="copyText('${dua.text.replace(/'/g, "\\'")}')" class="text-emerald-600 hover:text-emerald-700 font-bold flex items-center gap-1"><i class="fa-regular fa-copy"></i> نسخ الدعاء</button>
            </div>
        `;
        container.appendChild(card);
    });
}

/* =========================================================================
   6. محرك موسوعة الحديث النبوي الشريف (14 ديواناً حديثياً موثوقاً + بحث مزدوج)
   ========================================================================= */
function renderHadithBooksGrid(filterQuery = '') {
    const grid = document.getElementById('hadithBooksGrid');
    if (!grid) return;

    const normQ = normalizeArabicForSearch(filterQuery);
    const filteredBooks = hadithBooksCatalog.filter((book) => {
        if (!normQ) return true;
        const searchable = normalizeArabicForSearch(`${book.title} ${book.author} ${book.badge} ${book.description}`);
        return normQ.split(' ').filter(Boolean).every((tok) => searchable.includes(tok));
    });

    if (filteredBooks.length === 0) {
        grid.innerHTML = `
            <div class="col-span-full text-center py-12 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800">
                <i class="fa-solid fa-magnifying-glass text-3xl text-slate-300 dark:text-slate-600 mb-3"></i>
                <p class="text-sm font-bold text-slate-600 dark:text-slate-300">لا يوجد كتاب حديث يطابق عبارة البحث</p>
                <button type="button" onclick="document.getElementById('hadithBookSearchInput').value=''; renderHadithBooksGrid();" class="mt-3 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">إظهار جميع الكتب</button>
            </div>
        `;
        return;
    }

    grid.innerHTML = filteredBooks.map((book) => `
        <button type="button" onclick="openHadithBook('${book.id}')" class="group text-right bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200/90 dark:border-slate-800 hover:border-emerald-500 dark:hover:border-emerald-500 shadow-sm hover:shadow-md transition-all duration-200 flex flex-col justify-between">
            <div>
                <div class="flex items-start justify-between gap-3 mb-3.5">
                    <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 text-white flex items-center justify-center text-lg shadow-sm group-hover:scale-105 transition-transform shrink-0">
                        <i class="fa-solid ${book.icon}"></i>
                    </div>
                    <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                        ${book.badge}
                    </span>
                </div>

                <h3 class="text-lg font-extrabold text-slate-800 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
                    ${book.title}
                </h3>
                <p class="text-xs font-medium text-emerald-700 dark:text-emerald-400 mt-1 line-clamp-1">
                    ${book.author}
                </p>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed line-clamp-2">
                    ${book.description}
                </p>
            </div>

            <div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span class="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <i class="fa-solid fa-layer-group text-emerald-600"></i>
                    ${book.countLabel}
                </span>
                <span class="font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 group-hover:-translate-x-1 transition-transform">
                    <span>تصفح الأحاديث</span>
                    <i class="fa-solid fa-arrow-left text-[11px]"></i>
                </span>
            </div>
        </button>
    `).join('');
}

function filterHadithBooks() {
    const q = document.getElementById('hadithBookSearchInput')?.value || '';
    renderHadithBooksGrid(q);
}

function backToHadithBooks() {
    activeHadithBook = null;
    document.getElementById('hadithDetailsView')?.classList.add('hidden');
    document.getElementById('hadithBooksView')?.classList.remove('hidden');
}

async function fetchHadithBookCollection(bookObj) {
    if (hadithEditionCache.has(bookObj.id)) {
        return hadithEditionCache.get(bookObj.id);
    }

    const dbCacheKey = `hadith_collection_v1_${bookObj.id}`;
    const cachedInDb = await offlineDBGet('kv', dbCacheKey);
    if (cachedInDb && Array.isArray(cachedInDb.hadiths) && cachedInDb.hadiths.length > 0) {
        hadithEditionCache.set(bookObj.id, cachedInDb.hadiths);
        return cachedInDb.hadiths;
    }

    const endpoints = [
        `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/${bookObj.editionSlug}.min.json`,
        `https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/${bookObj.editionSlug}.json`
    ];

    for (const url of endpoints) {
        try {
            const res = await fetch(url);
            if (!res.ok) continue;
            const data = await res.json();
            const rawList = Array.isArray(data?.hadiths) ? data.hadiths : [];
            if (rawList.length > 0) {
                const formatted = rawList
                    .filter((h) => h && typeof h.text === 'string' && h.text.trim().length > 0)
                    .map((h, idx) => {
                        const hNum = h.hadithnumber || h.arabicnumber || (idx + 1);
                        const cleanText = h.text.trim();
                        return {
                            number: hNum,
                            text: cleanText,
                            normText: normalizeArabicForSearch(`${hNum} ${cleanText}`),
                            grade: bookObj.gradeLabel
                        };
                    });

                if (formatted.length > 0) {
                    hadithEditionCache.set(bookObj.id, formatted);
                    offlineDBPut('kv', { key: dbCacheKey, hadiths: formatted }).catch(() => {});
                    return formatted;
                }
            }
        } catch (err) {}
    }

    const fallbackList = (localHadithFallbackByBook[bookObj.id] || localHadithFallbackByBook.bukhari).map((h) => ({
        number: h.number,
        text: h.text,
        normText: normalizeArabicForSearch(`${h.number} ${h.text} ${h.narrator || ''}`),
        grade: h.grade || bookObj.gradeLabel
    }));
    return fallbackList;
}

async function openHadithBook(bookId) {
    const bookObj = hadithBooksCatalog.find((b) => b.id === bookId);
    if (!bookObj) return;

    activeHadithBook = bookObj;
    hadithDisplayLimit = 30;

    document.getElementById('hadithBooksView')?.classList.add('hidden');
    document.getElementById('hadithDetailsView')?.classList.remove('hidden');

    document.getElementById('selectedHadithBookTitle').textContent = bookObj.title;
    document.getElementById('selectedHadithBookBadge').textContent = bookObj.badge;
    document.getElementById('selectedHadithBookAuthor').textContent = bookObj.author;
    document.getElementById('hadithResultsCountBadge').textContent = 'جاري التحميل...';

    const insideInput = document.getElementById('hadithInsideSearchInput');
    if (insideInput) insideInput.value = '';
    document.getElementById('clearHadithSearchBtn')?.classList.add('hidden');
    document.getElementById('hadithLoadMoreWrap')?.classList.add('hidden');

    const container = document.getElementById('hadithContainer');
    container.innerHTML = `
        <div class="bg-white dark:bg-slate-900 rounded-3xl p-10 border border-slate-200/80 dark:border-slate-800 text-center">
            <i class="fa-solid fa-spinner fa-spin text-3xl text-emerald-600 mb-3"></i>
            <p class="text-sm font-bold text-slate-700 dark:text-slate-200">جاري تحميل أحاديث ${bookObj.title} من المصدر المعتمد...</p>
            <p class="text-xs text-slate-400 mt-1">سيتم حفظ الكتاب تلقائياً في جهازك ليعمل بسرعة وبدون إنترنت لاحقاً</p>
        </div>
    `;

    const hadiths = await fetchHadithBookCollection(bookObj);
    if (!activeHadithBook || activeHadithBook.id !== bookObj.id) return;

    currentBookAllHadiths = hadiths;
    currentFilteredHadiths = hadiths;
    renderHadithCardsList();
}

let hadithInsideSearchTimer = null;
function onHadithInsideSearchInput() {
    const input = document.getElementById('hadithInsideSearchInput');
    const clearBtn = document.getElementById('clearHadithSearchBtn');
    const q = input?.value?.trim() || '';
    if (clearBtn) clearBtn.classList.toggle('hidden', q.length === 0);

    if (hadithInsideSearchTimer) clearTimeout(hadithInsideSearchTimer);
    hadithInsideSearchTimer = setTimeout(() => {
        filterHadithsInsideBook(q);
    }, 180);
}

function clearHadithInsideSearch() {
    const input = document.getElementById('hadithInsideSearchInput');
    if (input) input.value = '';
    document.getElementById('clearHadithSearchBtn')?.classList.add('hidden');
    filterHadithsInsideBook('');
}

function filterHadithsInsideBook(queryStr) {
    hadithDisplayLimit = 30;
    const normQ = normalizeArabicForSearch(queryStr);
    if (!normQ) {
        currentFilteredHadiths = currentBookAllHadiths;
    } else {
        const tokens = normQ.split(' ').filter(Boolean);
        currentFilteredHadiths = currentBookAllHadiths.filter((h) =>
            tokens.every((tok) => h.normText.includes(tok))
        );
    }
    renderHadithCardsList();
}

function loadMoreHadithsPage() {
    hadithDisplayLimit += 30;
    renderHadithCardsList(true);
}

function renderHadithCardsList(appendOnly = false) {
    const container = document.getElementById('hadithContainer');
    const countBadge = document.getElementById('hadithResultsCountBadge');
    const loadMoreWrap = document.getElementById('hadithLoadMoreWrap');
    const loadMoreLabel = document.getElementById('hadithLoadMoreLabel');
    if (!container || !activeHadithBook) return;

    const totalMatched = currentFilteredHadiths.length;
    if (countBadge) {
        countBadge.textContent = `${totalMatched.toLocaleString('ar-EG')} حديث`;
    }

    if (totalMatched === 0) {
        container.innerHTML = `
            <div class="bg-white dark:bg-slate-900 rounded-3xl p-10 border border-slate-200/80 dark:border-slate-800 text-center">
                <i class="fa-solid fa-magnifying-glass text-3xl text-slate-300 dark:text-slate-600 mb-3"></i>
                <p class="text-sm font-bold text-slate-700 dark:text-slate-200">لم يتم العثور على أحاديث مطابقة لبحثك في ${activeHadithBook.title}</p>
                <button type="button" onclick="clearHadithInsideSearch()" class="mt-3 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">عرض كل أحاديث الكتاب</button>
            </div>
        `;
        if (loadMoreWrap) loadMoreWrap.classList.add('hidden');
        return;
    }

    const visibleSlice = currentFilteredHadiths.slice(0, hadithDisplayLimit);
    container.innerHTML = visibleSlice.map((h) => {
        const safeCopyText = `${h.text} — [${activeHadithBook.title} - حديث رقم ${h.number}]`.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, ' ');
        return `
            <article class="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/40 shadow-sm transition">
                <div class="flex items-center justify-between gap-2 mb-3">
                    <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800">
                        <i class="fa-solid fa-hashtag text-[10px]"></i>
                        حديث رقم ${h.number}
                    </span>
                    <span class="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50">
                        ${activeHadithBook.title}
                    </span>
                </div>

                <p class="font-quran text-xl sm:text-2xl leading-[2.05] text-slate-800 dark:text-slate-100 mb-4 text-justify">
                    «${h.text}»
                </p>

                <div class="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <span class="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1.5">
                        <i class="fa-solid fa-certificate text-amber-500"></i>
                        ${h.grade}
                    </span>
                    <button type="button" onclick="copyText('${safeCopyText}')" class="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-emerald-600 text-slate-600 dark:text-slate-300 hover:text-white font-bold flex items-center gap-1.5 transition">
                        <i class="fa-regular fa-copy"></i>
                        <span>نسخ الحديث</span>
                    </button>
                </div>
            </article>
        `;
    }).join('');

    if (loadMoreWrap) {
        const remaining = totalMatched - visibleSlice.length;
        if (remaining > 0) {
            loadMoreWrap.classList.remove('hidden');
            if (loadMoreLabel) {
                loadMoreLabel.textContent = `عرض المزيد (متبقي ${remaining.toLocaleString('ar-EG')} حديث)`;
            }
        } else {
            loadMoreWrap.classList.add('hidden');
        }
    }
}

function renderHadiths() {
    renderHadithBooksGrid();
}

function renderRecitersOptions(filter = '') {
    const listContainer = document.getElementById('recitersOptionsList');
    listContainer.innerHTML = '';
    Object.entries(recitersData).forEach(([key, reciter]) => {
        if (reciter.name.includes(filter)) {
            const isSelected = currentReciter === key;
            const item = document.createElement('button');
            item.type = 'button';
            item.onclick = () => selectReciter(key);
            item.className = `w-full text-right px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition ${isSelected ? 'bg-emerald-600 text-white' : 'text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-slate-800'}`;
            item.innerHTML = `<span>${reciter.name}</span>${isSelected ? '<i class="fa-solid fa-check"></i>' : ''}`;
            listContainer.appendChild(item);
        }
    });
}

function toggleReciterDropdown() {
    const menu = document.getElementById('reciterDropdownMenu');
    const arrow = document.getElementById('reciterDropdownArrow');
    const isHidden = menu.classList.contains('hidden');
    if (isHidden) {
        menu.classList.remove('hidden');
        arrow.classList.add('rotate-180');
        document.getElementById('reciterSearchInput').value = '';
        renderRecitersOptions();
        document.getElementById('reciterSearchInput').focus();
    } else {
        menu.classList.add('hidden');
        arrow.classList.remove('rotate-180');
    }
}

function filterRecitersList() {
    renderRecitersOptions(document.getElementById('reciterSearchInput').value.trim());
}

function selectReciter(reciterKey) {
    currentReciter = reciterKey;
    const reciter = recitersData[reciterKey];
    document.getElementById('selectedReciterLabel').textContent = reciter.name;
    document.getElementById('audioSectionHeading').textContent = `المصحف المرتل بصوت ${reciter.name}`;
    document.getElementById('audioSectionSubheading').textContent = reciter.sub;
    document.getElementById('currentReciterTitle').textContent = reciter.name;
    updateHifzSheikhLabel();
    toggleReciterDropdown();
    saveAppState();
    renderAudioSurahs();
    setSurahAudio(currentSurahIndex, isPlaying);
    showToast(`تم اختيار ${reciter.name}`);
}

document.addEventListener('click', (e) => {
    const container = document.getElementById('reciterDropdownContainer');
    if (container && !container.contains(e.target)) {
        document.getElementById('reciterDropdownMenu').classList.add('hidden');
        document.getElementById('reciterDropdownArrow').classList.remove('rotate-180');
    }
});

function renderAudioSurahs(filter = '') {
    const grid = document.getElementById('audioSurahsGrid');
    grid.innerHTML = '';
    surahsList.forEach((name, idx) => {
        if (name.includes(filter)) {
            const num = idx + 1;
            const isCurrent = currentSurahIndex === idx;
            const card = document.createElement('div');
            card.className = `p-4 rounded-2xl border transition-all flex items-center justify-between gap-2 ${isCurrent ? 'bg-emerald-50/90 dark:bg-emerald-950/60 border-emerald-500 shadow-sm' : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-emerald-400'}`;
            card.innerHTML = `
                <button type="button" onclick="playSurah(${idx})" class="flex items-center gap-3.5 text-right flex-1 min-w-0">
                    <span class="w-10 h-10 rounded-xl ${isCurrent ? 'bg-emerald-600 text-white' : 'bg-emerald-50 dark:bg-slate-800 text-emerald-700 dark:text-emerald-400'} font-bold text-sm flex items-center justify-center shrink-0">${num}</span>
                    <div class="truncate">
                        <h3 class="font-bold text-slate-800 dark:text-white text-base truncate">سورة ${name}</h3>
                        <p class="text-xs text-slate-400 truncate">${recitersData[currentReciter].shortName}</p>
                    </div>
                </button>
                <div class="flex items-center gap-2 shrink-0">
                    <button type="button" onclick="downloadSurahByIndex(${idx})" class="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 text-slate-600 dark:text-slate-300 hover:text-white flex items-center justify-center transition text-xs" title="حفظ السورة أوفلاين">
                        <i class="fa-solid fa-download"></i>
                    </button>
                    <button type="button" onclick="playSurah(${idx})" class="w-9 h-9 rounded-full ${isCurrent && isPlaying ? 'bg-amber-500 text-white' : 'bg-emerald-50 dark:bg-slate-800 text-emerald-600'} flex items-center justify-center transition">
                        <i class="fa-solid ${isCurrent && isPlaying ? 'fa-pause' : 'fa-play ml-0.5'}"></i>
                    </button>
                </div>
            `;
            grid.appendChild(card);
        }
    });
}

function filterAudioSurahs() {
    renderAudioSurahs(document.getElementById('surahAudioSearch').value.trim());
}

function getSurahUrl(index) {
    return `${recitersData[currentReciter].baseUrl}${(index + 1).toString().padStart(3, '0')}.mp3`;
}

function setSurahAudio(index, autoPlay = false) {
    currentSurahIndex = index;
    saveAppState();
    const surahName = surahsList[index];
    document.getElementById('currentSurahTitle').textContent = `سورة ${surahName}`;
    document.getElementById('currentReciterTitle').textContent = recitersData[currentReciter].name;
    audioEl.src = getSurahUrl(index);
    renderAudioSurahs(document.getElementById('surahAudioSearch').value.trim());

    if (autoPlay) {
        audioEl.play().then(() => {
            isPlaying = true;
            updatePlayButtonUI();
        }).catch(() => {
            isPlaying = false;
            updatePlayButtonUI();
        });
    } else {
        isPlaying = false;
        updatePlayButtonUI();
    }
}

function playSurah(index) {
    if (currentSurahIndex === index && audioEl.src) {
        togglePlayPause();
    } else {
        setSurahAudio(index, true);
    }
}

function togglePlayPause() {
    if (!audioEl.src) {
        setSurahAudio(0, true);
        return;
    }
    if (audioEl.paused) {
        audioEl.play().then(() => {
            isPlaying = true;
            updatePlayButtonUI();
        });
    } else {
        audioEl.pause();
        isPlaying = false;
        updatePlayButtonUI();
    }
}

function updatePlayButtonUI() {
    const btn = document.getElementById('playPauseBtn');
    const iconBox = document.getElementById('playerIconBox');
    if (isPlaying) {
        btn.innerHTML = '<i class="fa-solid fa-pause"></i>';
        iconBox.classList.add('pulse-effect');
    } else {
        btn.innerHTML = '<i class="fa-solid fa-play ml-0.5"></i>';
        iconBox.classList.remove('pulse-effect');
    }
    renderAudioSurahs(document.getElementById('surahAudioSearch').value.trim());
}

function updateAutoNextButtonUI() {
    const btn = document.getElementById('autoNextBtn');
    const label = document.getElementById('autoNextLabel');
    if (!btn || !label) return;
    if (autoNextEnabled) {
        btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 transition';
        label.textContent = 'تلقائي: مفعل';
    } else {
        btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 transition';
        label.textContent = 'تلقائي: متوقف';
    }
}

function toggleAutoNext() {
    autoNextEnabled = !autoNextEnabled;
    updateAutoNextButtonUI();
    saveAppState();
    showToast(autoNextEnabled ? 'تم تفعيل الانتقال التلقائي للسورة التالية' : 'تم إيقاف الانتقال التلقائي');
}

function nextSurah() {
    setSurahAudio((currentSurahIndex + 1) % surahsList.length, true);
}

function prevSurah() {
    setSurahAudio((currentSurahIndex - 1 + surahsList.length) % surahsList.length, true);
}

async function downloadSurahByIndex(index) {
    const url = getSurahUrl(index);
    const surahName = surahsList[index];
    const reciterName = recitersData[currentReciter].shortName;
    showToast(`جاري حفظ سورة ${surahName} (${reciterName}) أوفلاين...`);
    try {
        const response = await fetch(url);
        const blob = await response.blob();
        if ('caches' in window) {
            const cache = await caches.open(WESALUK_AUDIO_CACHE);
            await cache.put(url, new Response(blob, { headers: { 'Content-Type': 'audio/mpeg' } }));
            showToast(`تم حفظ سورة ${surahName} بنجاح للاستماع بدون إنترنت`);
            return;
        }
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `سورة_${surahName}_${reciterName}.mp3`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
        showToast(`تم تنزيل سورة ${surahName}`);
    } catch (e) {
        showToast('تعذر حفظ السورة أوفلاين حالياً');
    }
}

function downloadCurrentSurah() {
    downloadSurahByIndex(currentSurahIndex);
}

audioEl.addEventListener('timeupdate', () => {
    if (audioEl.duration) {
        audioProgress.value = (audioEl.currentTime / audioEl.duration) * 100;
        currentTimeDisplay.textContent = formatTime(audioEl.currentTime);
        durationDisplay.textContent = formatTime(audioEl.duration);
    }
});

audioEl.addEventListener('ended', () => {
    if (autoNextEnabled) {
        nextSurah();
    } else {
        isPlaying = false;
        updatePlayButtonUI();
    }
});

function seekAudio(val) {
    if (audioEl.duration) audioEl.currentTime = (val / 100) * audioEl.duration;
}

function setVolume(val) {
    audioEl.volume = val;
}

function formatTime(sec) {
    if (isNaN(sec)) return '00:00';
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = Math.floor(sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
}

function openTasbihModal() {
    const modal = document.getElementById('tasbihModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

function closeTasbihModal() {
    const modal = document.getElementById('tasbihModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
}

function incrementTasbih() {
    tasbihCounter++;
    document.getElementById('tasbihCount').textContent = tasbihCounter;
    saveAppState();
    if (navigator.vibrate) navigator.vibrate(20);
}

function resetTasbih() {
    tasbihCounter = 0;
    document.getElementById('tasbihCount').textContent = '0';
    saveAppState();
}

function initApp() {
    initializeWesalukBrandIcons();
    openWesalukOfflineDB();
    registerWesalukServiceWorker();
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
        if (currentTabName === 'mushaf') fitMushafPageToViewport();
    });
    loadPrayerTimesForCurrentDay();
    setInterval(updatePrayerCountdownAndAdhan, 1000);
    loadHifzSurah(parseInt(hifzSelect.value, 10) || 1);
    switchTab(currentTabName);
}

window.addEventListener('DOMContentLoaded', initApp);
    


/* =========================================================================
   ويدجت مواقيت الصلاة (3 أشكال + ربط بشريط الإشعارات)
   ========================================================================= */
let currentWidgetStyle = 'classic';

function openPrayerWidgetModal() {
    renderPrayerWidgetPreview();
    const modal = document.getElementById('prayerWidgetModal');
    if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }
}

function closePrayerWidgetModal() {
    const modal = document.getElementById('prayerWidgetModal');
    if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
    }
}

function setPrayerWidgetStyle(styleName) {
    currentWidgetStyle = styleName;
    ['classic', 'night', 'gold'].forEach((s) => {
        const btn = document.getElementById(`wStyleBtn-${s}`);
        if (btn) {
            btn.className = s === styleName
                ? 'py-2 px-2 rounded-xl bg-emerald-600 text-white transition'
                : 'py-2 px-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 transition';
        }
    });
    const card = document.getElementById('prayerWidgetCardPreview');
    if (card) {
        if (styleName === 'classic') {
            card.className = 'cursor-pointer rounded-3xl p-4 shadow-lg grid grid-cols-2 gap-3 items-center transition-all duration-200 bg-gradient-to-br from-[#3f7a12] to-[#2e630a] text-white';
        } else if (styleName === 'night') {
            card.className = 'cursor-pointer rounded-3xl p-4 shadow-lg grid grid-cols-2 gap-3 items-center transition-all duration-200 bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900 text-emerald-100 border border-emerald-500/40';
        } else {
            card.className = 'cursor-pointer rounded-3xl p-4 shadow-lg grid grid-cols-2 gap-3 items-center transition-all duration-200 bg-gradient-to-br from-amber-100 via-amber-50 to-emerald-50 text-slate-900 border border-amber-300';
        }
    }
    renderPrayerWidgetPreview();
}

function renderPrayerWidgetPreview() {
    const col = document.getElementById('widgetPrayersCol');
    const lbl = document.getElementById('widgetNextPrayerLabel');
    const clk = document.getElementById('widgetCountdownClock');
    if (!col) return;

    const nextKey = getNextPrayerKey();
    const list = [
        { key: 'Fajr', name: 'الفجر', time: currentPrayerTimings.Fajr },
        { key: 'Sunrise', name: 'الشروق', time: currentPrayerTimings.Sunrise },
        { key: 'Dhuhr', name: 'الظهر', time: currentPrayerTimings.Dhuhr },
        { key: 'Asr', name: 'العصر', time: currentPrayerTimings.Asr },
        { key: 'Maghrib', name: 'المغرب', time: currentPrayerTimings.Maghrib },
        { key: 'Isha', name: 'العشاء', time: currentPrayerTimings.Isha }
    ];

    const activeTextClass = currentWidgetStyle === 'gold'
        ? 'text-emerald-700 font-extrabold'
        : 'text-yellow-300 font-extrabold';

    col.innerHTML = list.map((p) => {
        const isNext = p.key === nextKey;
        const tClean = format12HourArabic(p.time).replace(/^[صم]\s*/, '');
        return `<div class="flex items-center justify-between ${isNext ? activeTextClass : 'opacity-90'}">
            <span>${p.name}</span>
            <span dir="ltr">${tClean}</span>
        </div>`;
    }).join('');

    if (lbl) lbl.textContent = document.getElementById('nextPrayerSubtitle')?.textContent || 'باقي على الصلاة';
    if (clk) clk.textContent = document.getElementById('prayerCountdown')?.textContent || '00:00:00';
}

async function pinLivePrayerWidgetNotification() {
    if ('Notification' in window && Notification.permission !== 'granted') {
        const ok = await requestNotificationPermission();
        if (!ok) return;
    }
    const nextTitle = document.getElementById('nextPrayerSubtitle')?.textContent || 'مواقيت الصلاة';
    const countdown = document.getElementById('prayerCountdown')?.textContent || '';
    const bodyStr = `الفجر ${format12HourArabic(currentPrayerTimings.Fajr)} • الظهر ${format12HourArabic(currentPrayerTimings.Dhuhr)} • العصر ${format12HourArabic(currentPrayerTimings.Asr)} • المغرب ${format12HourArabic(currentPrayerTimings.Maghrib)} • العشاء ${format12HourArabic(currentPrayerTimings.Isha)}`;

    await showSystemNotification(`وصالك — ${nextTitle} (${countdown})`, {
        body: bodyStr,
        tag: 'wesaluk-live-prayer-widget',
        requireInteraction: true,
        data: { tab: 'prayers' }
    });
    showToast('تم إظهار ويدجت المواقيت في شريط الإشعارات');
}
