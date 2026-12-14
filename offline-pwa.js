/* =========================================================================
   محرك العمل بدون إنترنت والتثبيت كتطبيق (Service Worker + IndexedDB + PWA)
   ========================================================================= */
const WESALUK_OFFLINE_DB_NAME = 'wesaluk_offline_vault_v1';
const WESALUK_CACHE_NAME = 'wesaluk-assets-v2';
const WESALUK_AUDIO_CACHE = 'wesaluk-audio-v1';
let wesalukOfflineDB = null;
let wesalukSwRegistration = null;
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
    let isFullAudioFlag = false; try { isFullAudioFlag = localStorage.getItem('wesaluk_all_reciters_offline_v1') === 'true'; } catch (e) {}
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
        try { localStorage.setItem('wesaluk_all_reciters_offline_v1', 'true'); } catch (e) {}
        showToast('تم حفظ الترتيل بصوت جميع الشيوخ بالكامل! يعمل الآن بدون إنترنت');
    } catch (e) {
        showToast('تعذر إكمال تحميل بعض التلاوات، حاول مجدداً عند استقرار الإنترنت');
    } finally {
        isDownloadingAllRecitersAudio = false;
        if (btn) btn.disabled = false;
        await updateOfflineStatusUI();
    }
}

async function registerWesalukServiceWorker() {
    if (!('serviceWorker' in navigator)) return null;
    try {
        const reg = await navigator.serviceWorker.register('./sw.js');
        wesalukSwRegistration = reg;
        return reg;
    } catch (e) {
        return null;
    }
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
                './',
                './index.html',
                './manifest.webmanifest',
                './style.css',
                './logo.svg',
                './icon-192.png',
                './icon-512.png',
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

function isRunningAsInstalledPwa() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function syncInstallButtonsVisibility() {
    const installed = isRunningAsInstalledPwa();
    const headerInstallBtn = document.getElementById('headerInstallAppBtn');
    const settingsInstallBtn = document.getElementById('installPwaAppBtn');

    if (headerInstallBtn) {
        headerInstallBtn.classList.toggle('hidden', installed);
        headerInstallBtn.classList.toggle('flex', !installed);
    }
    if (settingsInstallBtn) {
        settingsInstallBtn.classList.toggle('hidden', installed);
    }
}

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    syncInstallButtonsVisibility();
});

window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    syncInstallButtonsVisibility();
    showToast('تم تثبيت تطبيق وصالك بنجاح على جهازك!');
});

async function promptInstallPwaApp() {
    if (isRunningAsInstalledPwa()) {
        showToast('تطبيق وصالك مثبّت ويعمل بالفعل');
        return;
    }

    if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
            deferredInstallPrompt = null;
            syncInstallButtonsVisibility();
        }
        return;
    }

    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isIos) {
        showToast('على آيفون: اضغط زر المشاركة ثم اختر «إضافة إلى الشاشة الرئيسية»');
    } else {
        showToast('لتثبيت التطبيق: افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»');
    }
}
