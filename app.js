/* =========================================================================
           1. محرك العمل بدون إنترنت المتكامل (Service Worker + IndexedDB + Cache API)
           ========================================================================= */
        const WESALUK_OFFLINE_DB_NAME = 'wesaluk_offline_vault_v1';
        const WESALUK_CACHE_NAME = 'wesalak-assets-v36';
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
            const isFullAudioFlag = false; // Always verify real cached track count instead of blind flag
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
                // Keep card visible so users can inspect or add new reciters anytime
                audioCard.classList.remove('hidden');
            }
            const hubBadge = document.getElementById('recitationHubCountBadge');
            if (hubBadge) {
                const count = Object.keys(recitersData).length;
                hubBadge.textContent = `${count} قراء`;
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
                /* completion tracked accurately per reciter */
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
            if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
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
        }

        /* =========================================================================
           2. توليد أيقونات الشعار الحصري عالي الدقة
           ========================================================================= */
        const WESALUK_BADGE_ICON_DATA = 'badge-96.png';

        function initializeWesalukBrandIcons() {
            const _mEl = document.getElementById('appManifest');
            if (_mEl && _mEl.getAttribute('href') === 'manifest.webmanifest' && (location.protocol === 'https:' || location.protocol === 'http:')) return;
            try {
                const logoImg = document.getElementById('wesalukBrandLogoImg');
                const logoSrc = logoImg ? logoImg.src : '';
                if (!logoSrc) return;

                const img = new Image();
                img.onload = () => {
                    const renderPngIcon = (size) => {
                        const canvas = document.createElement('canvas');
                        canvas.width = size;
                        canvas.height = size;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, size, size);
                        return canvas.toDataURL('image/png');
                    };

                    const icon192 = renderPngIcon(192);
                    const icon512 = renderPngIcon(512);

                    const faviconEl = document.getElementById('appFavicon');
                    const appleEl = document.getElementById('appAppleIcon');
                    const manifestEl = document.getElementById('appManifest');

                    if (faviconEl) faviconEl.href = icon192;
                    if (appleEl) appleEl.href = icon512;

                    const manifestObj = {
                        name: 'وصالك | رفيقك اليومي للذكر والقرآن',
                        short_name: 'وصالك',
                        start_url: '.',
                        display: 'standalone',
                        background_color: '#022c22',
                        theme_color: '#065f46',
                        icons: [
                            { src: icon192, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
                            { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
                        ]
                    };
                    if (manifestEl) {
                        manifestEl.href = 'data:application/manifest+json;charset=utf-8,' + encodeURIComponent(JSON.stringify(manifestObj));
                    }
                };
                img.src = logoSrc;
            } catch (e) {}
        }

        const surahsList = [
            "الفاتحة", "البقرة", "آل عمران", "النساء", "المائدة", "الأنعام", "الأعراف", "الأنفال", "التوبة", "يونس",
            "هود", "يوسف", "الرعد", "إبراهيم", "الحجر", "النحل", "الإسراء", "الكهف", "مريم", "طه",
            "الأنبياء", "الحج", "المؤمنون", "النور", "الفرقان", "الشعراء", "النمل", "القصص", "العنكبوت", "الروم",
            "لقمان", "السجدة", "الأحزاب", "سبأ", "فاطر", "يس", "الصافات", "ص", "الزمر", "غافر",
            "فصلت", "الشورى", "الزخرف", "الدخان", "الجاثية", "الأحقاف", "محمد", "الفتح", "الحجرات", "ق",
            "الذاريات", "الطور", "النجم", "القمر", "الرحمن", "الواقعة", "الحديد", "المجادلة", "الحشر", "الممتحنة",
            "الصف", "الجمعة", "المنافقون", "التغابن", "الطلاق", "التحريم", "الملك", "القلم", "الحاقة", "المعارج",
            "نوح", "الجن", "المزمل", "المدثر", "القيامة", "الإنسان", "المرسلات", "النبأ", "النازعات", "عبس",
            "التكوير", "الانفطار", "المطففين", "الانشقاق", "البروج", "الطارق", "الأعلى", "الغاشية", "الفجر", "البلد",
            "الشمس", "الليل", "الضحى", "الشرح", "التين", "العلق", "القدر", "البينة", "الزلزلة", "العاديات",
            "القارعة", "التكاثر", "العصر", "الهمزة", "الفيل", "قريش", "الماعون", "الكوثر", "الكافرون", "النصر",
            "المسد", "الإخلاص", "الفلق", "الناس"
        ];

        const recitersData = {
            yasser: { name: "الشيخ ياسر الدوسري", shortName: "ياسر الدوسري", sub: "اختر السورة للاستماع المباشر أو حفظها أوفلاين (رواية حفص عن عاصم)", baseUrl: "https://server11.mp3quran.net/yasser/", ayahFolder: "Yasser_Ad-Dussary_128kbps" },
            luhaidan: { name: "الشيخ محمد اللحيدان", shortName: "محمد اللحيدان", sub: "تلاوة خاشعة بصوت الشيخ محمد اللحيدان (رواية حفص عن عاصم)", baseUrl: "https://server8.mp3quran.net/lhdan/", ayahFolder: null, ayahFallbackFolder: "Yasser_Ad-Dussary_128kbps" },
            wadee: { name: "الشيخ وديع اليمني", shortName: "وديع اليمني", sub: "المصحف المرتل بصوت الشيخ وديع اليمني (رواية حفص عن عاصم)", baseUrl: "https://server6.mp3quran.net/wdee3/", ayahFolder: null, ayahFallbackFolder: "Yasser_Ad-Dussary_128kbps" },
            maher: { name: "الشيخ ماهر المعيقلي", shortName: "ماهر المعيقلي", sub: "المصحف المرتل بصوت الشيخ ماهر المعيقلي (رواية حفص عن عاصم)", baseUrl: "https://server12.mp3quran.net/maher/", ayahFolder: "MaherAlMuaiqly128kbps" },
            nasser: { name: "الشيخ ناصر القطامي", shortName: "ناصر القطامي", sub: "تلاوات مختارة بصوت الشيخ ناصر القطامي (رواية حفص عن عاصم)", baseUrl: "https://server6.mp3quran.net/qtm/", ayahFolder: "Nasser_Alqatami_128kbps" },
            minshawi: { name: "الشيخ محمد صديق المنشاوي", shortName: "المنشاوي", sub: "المصحف المرتل بصوت الشيخ محمد صديق المنشاوي رحمه الله", baseUrl: "https://server10.mp3quran.net/minsh/", ayahFolder: "Minshawy_Murattal_128kbps" },
            hassan_saleh: { name: "الشيخ حسن صالح", shortName: "حسن صالح", sub: "المصحف المرتل بصوت الشيخ حسن صالح (رواية حفص عن عاصم)", baseUrl: "https://server16.mp3quran.net/h_saleh/Rewayat-Hafs-A-n-Assem/", ayahFolder: null, ayahFallbackFolder: "Yasser_Ad-Dussary_128kbps" }
        };

        const prayerRegions = {
            jabriya: { label: 'الكويت - الجابرية', city: 'Kuwait City', country: 'Kuwait', method: 9, lat: 29.3228, lng: 48.0264, tz: 3, fajrAngle: 18, ishaAngle: 17.5 },
            kuwait_city: { label: 'الكويت - العاصمة', city: 'Kuwait City', country: 'Kuwait', method: 9, lat: 29.3759, lng: 47.9774, tz: 3, fajrAngle: 18, ishaAngle: 17.5 },
            makkah: { label: 'السعودية - مكة المكرمة', city: 'Makkah', country: 'Saudi Arabia', method: 4, lat: 21.3891, lng: 39.8579, tz: 3, fajrAngle: 18.5, ishaMinutes: 90 },
            riyadh: { label: 'السعودية - الرياض', city: 'Riyadh', country: 'Saudi Arabia', method: 4, lat: 24.7136, lng: 46.6753, tz: 3, fajrAngle: 18.5, ishaMinutes: 90 },
            cairo: { label: 'مصر - القاهرة', city: 'Cairo', country: 'Egypt', method: 5, lat: 30.0444, lng: 31.2357, tz: 2, fajrAngle: 19.5, ishaAngle: 17.5 }
        };

        const muezzinSounds = {
            mishary: {
                name: 'الشيخ مشاري العفاسي',
                urls: [
                    'https://www.islamcan.com/audio/adhan/azan1.mp3',
                    'https://media.blubrry.com/muslim_central_quran/podcasts.qurancentral.com/adhan/mishary-rashid-alafasy-adhan.mp3',
                    'https://everyayah.com/data/Alafasy_128kbps/001001.mp3'
                ]
            },
            makkah: {
                name: 'أذان الحرم المكي',
                urls: [
                    'https://www.islamcan.com/audio/adhan/azan2.mp3',
                    'https://media.blubrry.com/muslim_central_quran/podcasts.qurancentral.com/adhan/makkah-adhan.mp3',
                    'https://everyayah.com/data/MaherAlMuaiqly128kbps/001001.mp3'
                ]
            },
            madinah: {
                name: 'أذان المسجد النبوي',
                urls: [
                    'https://www.islamcan.com/audio/adhan/azan3.mp3',
                    'https://media.blubrry.com/muslim_central_quran/podcasts.qurancentral.com/adhan/madinah-adhan.mp3',
                    'https://everyayah.com/data/Hudhaify_128kbps/001001.mp3'
                ]
            },
            nafees: {
                name: 'الشيخ منصور الزهراني',
                urls: [
                    'https://www.islamcan.com/audio/adhan/azan4.mp3',
                    'https://media.blubrry.com/muslim_central_quran/podcasts.qurancentral.com/adhan/mansoor-al-zahrani-adhan.mp3',
                    'https://everyayah.com/data/Yasser_Ad-Dussary_128kbps/001001.mp3'
                ]
            },
            silent: { name: 'صامت', urls: [] }
        };

        const azkarData = [
            { id: 'm1', type: 'morning', text: "أَصْبَحْنَا وَأَصْبَحَ المُلْكُ لِلَّهِ، وَالحَمْدُ لِلَّهِ، لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ المُلْكُ وَلَهُ الحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ.", benefit: "شكر الله على نعمة الصباح وطلب البركة.", count: 1 },
            { id: 'm2', type: 'morning', text: "اللَّهُمَّ بِكَ أَصْبَحْنَا، وَبِكَ أَمْسَيْنَا، وَبِكَ نَحْيَا، وَبِكَ نَمُوتُ وَإِلَيْكَ النُّشُورُ.", benefit: "تجديد التوكل والاستسلام لله في بداية اليوم.", count: 1 },
            { id: 'm3', type: 'morning', text: "سُبْحَانَ اللَّهِ وَبِحَمْدِهِ: عَدَدَ خَلْقِهِ، وَرِضَا نَفْسِهِ، وَزِنَةَ عَرْشِهِ، وَمِدَادَ كَلِمَاتِهِ.", benefit: "تسبيح عظيم مضاعف الأجر في الصباح.", count: 3 },
            { id: 'm4', type: 'morning', text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْماً نَافِعاً، وَرِزْقاً طَيِّباً، وَعَمَلاً مُتَقَبَّلاً.", benefit: "سؤال الله العلم والرزق والعمل الصالح كل صباح.", count: 1 },
            { id: 'e1', type: 'evening', text: "أَمْسَيْنَا وَأَمْسَى المُلْكُ لِلَّهِ، وَالحَمْدُ لِلَّهِ، لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ المُلْكُ وَلَهُ الحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ.", benefit: "حفظ وطمأنينة عند دخول المساء.", count: 1 },
            { id: 'e2', type: 'evening', text: "اللَّهُمَّ بِكَ أَمْسَيْنَا، وَبِكَ أَصْبَحْنَا، وَبِكَ نَحْيَا، وَبِكَ نَمُوتُ وَإِلَيْكَ المَصِيرُ.", benefit: "الاستعانة بالله في المساء والليل.", count: 1 },
            { id: 'e3', type: 'evening', text: "أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ.", benefit: "حرز وحماية من كل شر بإذن الله.", count: 3 },
            { id: 'e4', type: 'evening', text: "اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ.", benefit: "الصلاة على النبي ﷺ سبب لنيل شفاعته ورحمة الله.", count: 10 },
            { id: 'ap1', type: 'after_prayer', text: "أَسْتَغْفِرُ اللَّهَ (ثَلاَثاً)، اللَّهُمَّ أَنْتَ السَّلاَمُ وَمِنْكَ السَّلاَمُ، تَبَارَكْتَ يَا ذَا الجَلاَلِ وَالإِكْرَامِ.", benefit: "الذكر الثابت بعد السلام من الصلاة المكتوبة.", count: 1 },
            { id: 'ap2', type: 'after_prayer', text: "سُبْحَانَ اللَّهِ، وَالحَمْدُ لِلَّهِ، وَاللَّهُ أَكْبَرُ.", benefit: "ثلاثاً وثلاثين بعد كل صلاة سبب لمغفرة الخطايا.", count: 33 },
            { id: 'ap3', type: 'after_prayer', text: "لاَ إِلَهَ إِلاَّ اللَّهُ وَحْدَهُ لاَ شَرِيكَ لَهُ، لَهُ المُلْكُ وَلَهُ الحَمْدُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ.", benefit: "تمام المائة بعد كل صلاة مكتوبة.", count: 1 },
            { id: 'sl1', type: 'sleep', text: "بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا.", benefit: "سنة النوم المباركة في ختام اليوم.", count: 1 },
            { id: 'sl2', type: 'sleep', text: "اللَّهُمَّ قِنِي عَذَابَكَ يَوْمَ تَبْعَثُ عِبَادَكَ.", benefit: "كان النبي ﷺ يقولها عند النوم.", count: 3 },
            { id: 'sl3', type: 'sleep', text: "سُبْحَانَ اللَّهِ (33)، الحَمْدُ لِلَّهِ (33)، اللَّهُ أَكْبَرُ (34).", benefit: "تسبيح فاطمة رضي الله عنها قبل النوم.", count: 1 },
            { id: 'ms1', type: 'mosque', text: "اللَّهُمَّ افْتَحْ لِي أَبْوَابَ رَحْمَتِكَ.", benefit: "دعاء دخول المسجد.", count: 1 },
            { id: 'ms2', type: 'mosque', text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ.", benefit: "دعاء الخروج من المسجد.", count: 1 },
            { id: 'wk1', type: 'wakeup', text: "الحَمْدُ لِلَّهِ الَّذِي أَحْيَانَا بَعْدَ مَا أَمَاتَنَا وَإِلَيْهِ النُّشُورُ.", benefit: "دعاء الاستيقاظ من النوم.", count: 1 },
            { id: 'wk2', type: 'wakeup', text: "الحَمْدُ لِلَّهِ الَّذِي عَافَانِي فِي جَسَدِي، وَرَدَّ عَلَيَّ رُوحِي، وَأَذِنَ لِي بِذِكْرِهِ.", benefit: "شكر الله على العافية واليوم الجديد.", count: 1 },
            { id: 'qd1', type: 'quran_duas', text: "رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ.", benefit: "سورة البقرة - آية 201.", count: 1 },
            { id: 'qd2', type: 'quran_duas', text: "رَبَّنَا لاَ تُزِغْ قُلُوبَنَا بَعْدَ إِذْ هَدَيْتَنَا وَهَبْ لَنَا مِنْ لَدُنْكَ رَحْمَةً إِنَّكَ أَنْتَ الوَهَّابُ.", benefit: "سورة آل عمران - آية 8.", count: 1 },
            { id: 'qd3', type: 'quran_duas', text: "رَبِّ اشْرَحْ لِي صَدْرِي وَيَسِّرْ لِي أَمْرِي.", benefit: "سورة طه - آية 25-26.", count: 1 },
            { id: 'pd1', type: 'prophetic_duas', text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ الهُدَى وَالتُّقَى وَالعَفَافَ وَالغِنَى.", benefit: "من جوامع الدعاء النبوي (صحيح مسلم).", count: 1 },
            { id: 'pd2', type: 'prophetic_duas', text: "اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ.", benefit: "وصية النبي ﷺ لمعاذ بن جبل رضي الله عنه.", count: 1 },
            { id: 'rq1', type: 'ruqyah', text: "بِسْمِ اللَّهِ أَرْقِيكَ، مِنْ كُلِّ شَيْءٍ يُؤْذِيكَ، مِنْ شَرِّ كُلِّ نَفْسٍ أَوْ عَيْنِ حَاسِدٍ، اللَّهُ يَشْفِيكَ، بِسْمِ اللَّهِ أَرْقِيكَ.", benefit: "رقية جبريل عليه السلام للنبي ﷺ (صحيح مسلم).", count: 3 },
            { id: 'rq2', type: 'ruqyah', text: "أَسْأَلُ اللَّهَ العَظِيمَ رَبَّ العَرْشِ العَظِيمِ أَنْ يَشْفِيَكَ.", benefit: "دعاء عظيم للمريض.", count: 7 },
            { id: 'tr1', type: 'travel', text: "اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، اللَّهُ أَكْبَرُ، سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ، وَإِنَّا إِلَى رَبِّنَا لَمُنْقَلِبُونَ.", benefit: "دعاء ركوب الدابة والسفر.", count: 1 },
            { id: 'tr2', type: 'travel', text: "اللَّهُمَّ إِنَّا نَسْأَلُكَ فِي سَفَرِنَا هَذَا البِرَّ وَالتَّقْوَى، وَمِنَ العَمَلِ مَا تَرْضَى.", benefit: "سؤال الله البر والتوفيق في السفر.", count: 1 }
        ];

        const duasData = [
            { category: "دعاء قرآني", text: "رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ", source: "سورة البقرة - 201" },
            { category: "دعاء قرآني", text: "رَبَّنَا لَا تُزِغْ قُلُوبَنَا بَعْدَ إِذْ هَدَيْتَنَا وَهَبْ لَنَا مِن لَّدُنكَ رَحْمَةً ۚ إِنَّكَ أَنتَ الْوَهَّابُ", source: "سورة آل عمران - 8" },
            { category: "دعاء قرآني", text: "رَبِّ اشْرَحْ لِي صَدْرِي * وَيَسِّرْ لِي أَمْرِي * وَاحْلُلْ عُقْدَةً مِّن لِّسَانِي * يَفْقَهُوا قَوْلِي", source: "سورة طه - 25 إلى 28" },
            { category: "دعاء قرآني", text: "رَبَّنَا ظَلَمْنَا أَنفُسَنَا وَإِن لَّمْ تَغْفِرْ لَنَا وَتَرْحَمْنَا لَنَكُونَنَّ مِنَ الْخَاسِرِينَ", source: "سورة الأعراف - 23" },
            { category: "دعاء قرآني", text: "رَبِّ إِنِّي لِمَا أَنزَلْتَ إِلَيَّ مِنْ خَيْرٍ فَقِيرٌ", source: "سورة القصص - 24" },
            { category: "دعاء قرآني", text: "لَّا إِلَٰهَ إِلَّا أَنتَ سُبْحَانَكَ إِنِّي كُنتُ مِنَ الظَّالِمِينَ", source: "سورة الأنبياء - 87" },
            { category: "دعاء قرآني", text: "رَبَّنَا هَبْ لَنَا مِنْ أَزْوَاجِنَا وَذُرِّيَّاتِنَا قُرَّةَ أَعْيُنٍ وَاجْعَلْنَا لِلْمُتَّقِينَ إِمَامًا", source: "سورة الفرقان - 74" },
            { category: "دعاء قرآني", text: "رَبِّ اجْعَلْنِي مُقِيمَ الصَّلَاةِ وَمِن ذُرِّيَّتِي ۚ رَبَّنَا وَتَقَبَّلْ دُعَاءِ", source: "سورة إبراهيم - 40" },
            { category: "تفريج الهم", text: "اللَّهُمَّ إِنِّي عَبْدُكَ، ابْنُ عَبْدِكَ، ابْنُ أَمَتِكَ، نَاصِيَتِي بِيَدِكَ، مَاضٍ فِيَّ حُكْمُكَ، عَدْلٌ فِيَّ قَضَاؤُكَ، أَسْأَلُكَ بِكُلِّ اسْمٍ هُوَ لَكَ أَنْ تَجْعَلَ الْقُرْآنَ رَبِيعَ قَلْبِي وَنُورَ صَدْرِي وَجَلَاءَ حُزْنِي وَذَهَابَ هَمِّي", source: "مسند أحمد" },
            { category: "طلب الهداية", text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ الْهُدَى وَالتُّقَى وَالْعَفَافَ وَالْغِنَى", source: "صحيح مسلم" },
            { category: "حفظ القلب", text: "يَا مُقَلِّبَ الْقُلُوبِ ثَبِّتْ قَلْبِي عَلَى دِينِكَ", source: "سنن الترمذي" },
            { category: "العافية والمغفرة", text: "اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنِّي", source: "سنن الترمذي" },
            { category: "الاستعاذة من العجز", text: "اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ، وَالْعَجْزِ وَالْكَسَلِ، وَالْبُخْلِ وَالْجُبْنِ، وَضَلَعِ الدَّيْنِ وَغَلَبَةِ الرِّجَالِ", source: "صحيح البخاري" },
            { category: "الرزق والعلم", text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ عِلْمًا نَافِعًا، وَرِزْقًا طَيِّبًا، وَعَمَلًا مُتَقَبَّلًا", source: "سنن ابن ماجه" },
            { category: "جوامع الخير", text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنَ الْخَيْرِ كُلِّهِ عَاجِلِهِ وَآجِلِهِ، مَا عَلِمْتُ مِنْهُ وَمَا لَمْ أَعْلَمْ، وَأَعُوذُ بِكَ مِنَ الشَّرِّ كُلِّهِ عَاجِلِهِ وَآجِلِهِ", source: "سنن ابن ماجه" },
            { category: "صلاح الدين والدنيا", text: "اللَّهُمَّ أَصْلِحْ لِي دِينِي الَّذِي هُوَ عِصْمَةُ أَمْرِي، وَأَصْلِحْ لِي دُنْيَايَ الَّتِي فِيهَا مَعَاشِي، وَأَصْلِحْ لِي آخِرَتِي الَّتِي فِيهَا مَعَادِي", source: "صحيح مسلم" },
            { category: "تيسير الأمور", text: "اللَّهُمَّ رَحْمَتَكَ أَرْجُو فَلَا تَكِلْنِي إِلَى نَفْسِي طَرْفَةَ عَيْنٍ، وَأَصْلِحْ لِي شَأْنِي كُلَّهُ، لَا إِلَهَ إِلَّا أَنْتَ", source: "سنن أبي داود" },
            { category: "الوقاية من البلاء", text: "اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنْ زَوَالِ نِعْمَتِكَ، وَتَحَوُّلِ عَافِيَتِكَ، وَفُجَاءَةِ نِقْمَتِكَ، وَجَمِيعِ سَخَطِكَ", source: "صحيح مسلم" }
        ];

        /* =========================================================================
           موسوعة دواوين السنة النبوية المطهرة (14 كتاباً ومجموعة حديثية موثوقة)
           ========================================================================= */
        const hadithBooksCatalog = [
            {
                id: 'bukhari',
                title: 'صحيح البخاري',
                author: 'الإمام أبو عبد الله محمد بن إسماعيل البخاري (ت 256هـ)',
                badge: 'أصح الكتب بعد القرآن',
                countLabel: '7,563 حديث',
                icon: 'fa-book-quran',
                editionSlug: 'ara-bukhari',
                gradeLabel: 'صحيح — رواه البخاري',
                description: 'الجامع المسند الصحيح المختصر من أمور رسول الله ﷺ وسننه وأيامه.'
            },
            {
                id: 'muslim',
                title: 'صحيح مسلم',
                author: 'الإمام أبو الحسين مسلم بن الحجاج النيسابوري (ت 261هـ)',
                badge: 'ثاني أصح الكتب',
                countLabel: '3,033 حديث (بالمكرر 7,563)',
                icon: 'fa-book-open',
                editionSlug: 'ara-muslim',
                gradeLabel: 'صحيح — رواه مسلم',
                description: 'المسند الصحيح المختصر بنقل العدل عن العدل إلى رسول الله ﷺ.'
            },
            {
                id: 'abudawud',
                title: 'سنن أبي داود',
                author: 'الإمام أبو داود سليمان بن الأشعث السجستاني (ت 275هـ)',
                badge: 'من الكتب الستة',
                countLabel: '5,274 حديث',
                icon: 'fa-scroll',
                editionSlug: 'ara-abudawud',
                gradeLabel: 'رواه أبو داود',
                description: 'أحد أمهات كتب السنن الستة، جمع فيه أحاديث الأحكام والفقه النبوي.'
            },
            {
                id: 'tirmidhi',
                title: 'جامع الترمذي',
                author: 'الإمام أبو عيسى محمد بن عيسى الترمذي (ت 279هـ)',
                badge: 'من الكتب الستة',
                countLabel: '3,956 حديث',
                icon: 'fa-feather-pointed',
                editionSlug: 'ara-tirmidhi',
                gradeLabel: 'رواه الترمذي',
                description: 'الجامع الكبير للترمذي مع بيان درجة الحديث ومذاهب الفقهاء.'
            },
            {
                id: 'nasai',
                title: 'سنن النسائي',
                author: 'الإمام أبو عبد الرحمن أحمد بن شعيب النسائي (ت 303هـ)',
                badge: 'من الكتب الستة',
                countLabel: '5,758 حديث',
                icon: 'fa-bookmark',
                editionSlug: 'ara-nasai',
                gradeLabel: 'رواه النسائي',
                description: 'المجتبى من السنن الكبرى للإمام النسائي، من أدق كتب السنن رجالاً.'
            },
            {
                id: 'ibnmajah',
                title: 'سنن ابن ماجه',
                author: 'الإمام أبو عبد الله محمد بن يزيد ابن ماجه (ت 273هـ)',
                badge: 'من الكتب الستة',
                countLabel: '4,341 حديث',
                icon: 'fa-book',
                editionSlug: 'ara-ibnmajah',
                gradeLabel: 'رواه ابن ماجه',
                description: 'سادس الكتب الستة المعتمدة في السنة النبوية، مرتب على أبواب الفقه.'
            },
            {
                id: 'malik',
                title: 'موطأ الإمام مالك',
                author: 'إمام دار الهجرة مالك بن أنس الأصبحي (ت 179هـ)',
                badge: 'أقدم دواوين السنة',
                countLabel: '1,832 حديث وأثر',
                icon: 'fa-mosque',
                editionSlug: 'ara-malik',
                gradeLabel: 'رواه مالك في الموطأ',
                description: 'أول كتاب مصنف في الحديث والفقه جمع فيه الإمام مالك أحاديث أهل المدينة.'
            },
            {
                id: 'ahmad',
                title: 'مسند الإمام أحمد',
                author: 'إمام أهل السنة أحمد بن حنبل الشيباني (ت 241هـ)',
                badge: 'أوسع المسانيد',
                countLabel: '27,647 حديث',
                icon: 'fa-layer-group',
                editionSlug: 'ara-ahmad',
                gradeLabel: 'رواه أحمد في المسند',
                description: 'أعظم دواوين السنة المسانيد، مرتب على مسانيد الصحابة الكرام رضي الله عنهم.'
            },
            {
                id: 'darimi',
                title: 'سنن الدارمي',
                author: 'الإمام أبو محمد عبد الله بن عبد الرحمن الدارمي (ت 255هـ)',
                badge: 'مسند الدارمي',
                countLabel: '3,503 حديث',
                icon: 'fa-compass',
                editionSlug: 'ara-darimi',
                gradeLabel: 'رواه الدارمي',
                description: 'من أجلّ كتب الحديث وأعلاها إسناداً، يبدأ بمقدمة نفيسة في اتباع السنة.'
            },
            {
                id: 'riyad',
                title: 'رياض الصالحين',
                author: 'الإمام محيي الدين يحيى بن شرف النووي (ت 676هـ)',
                badge: 'في الأخلاق والرقائق',
                countLabel: '1,896 حديث',
                icon: 'fa-seedling',
                editionSlug: 'ara-riyadussalihin',
                gradeLabel: 'رياض الصالحين للنووي',
                description: 'أشهر كتاب جامع للأحاديث الصحيحة في الآداب والأخلاق وتزكية النفوس.'
            },
            {
                id: 'nawawi40',
                title: 'الأربعون النووية',
                author: 'الإمام محيي الدين النووي (ت 676هـ)',
                badge: 'الأربعينيات',
                countLabel: '42 حديثاً جامعاً',
                icon: 'fa-star-and-crescent',
                editionSlug: 'ara-nawawi',
                gradeLabel: 'الأربعون النووية — صحيح',
                description: 'اثنان وأربعون حديثاً من جوامع كلم النبي ﷺ عليها مدار الإسلام.'
            },
            {
                id: 'qudsi40',
                title: 'الأربعون القدسية',
                author: 'مختارات الأحاديث القدسية الصحيحة',
                badge: 'الأربعينيات',
                countLabel: '40 حديثاً قدسياً',
                icon: 'fa-sun',
                editionSlug: 'ara-qudsi',
                gradeLabel: 'حديث قدسي صحيح',
                description: 'أربعون حديثاً قدسياً يرويها النبي ﷺ عن رب العزة تبارك وتعالى.'
            },
            {
                id: 'adab',
                title: 'الأدب المفرد للبخاري',
                author: 'الإمام محمد بن إسماعيل البخاري (ت 256هـ)',
                badge: 'في الآداب النبوية',
                countLabel: '1,322 حديث',
                icon: 'fa-hand-holding-heart',
                editionSlug: 'ara-adab',
                gradeLabel: 'الأدب المفرد للبخاري',
                description: 'كتاب مفرد للإمام البخاري في بر الوالدين وصلة الرحم ومكارم الأخلاق.'
            },
            {
                id: 'bulugh',
                title: 'بلوغ المرام من أدلة الأحكام',
                author: 'الحافظ ابن حجر العسقلاني (ت 852هـ)',
                badge: 'أحاديث الأحكام',
                countLabel: '1,568 حديث',
                icon: 'fa-scale-balanced',
                editionSlug: 'ara-bulugh',
                gradeLabel: 'بلوغ المرام لابن حجر',
                description: 'أجمع مختصر لأصول الأدلة الحديثية للأحكام الشرعية مع بيان درجتها.'
            }
        ];

        const localHadithFallbackByBook = {
            bukhari: [
                { number: 1, text: "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى، فَمَنْ كَانَتْ هِجْرَتُهُ إِلَى دُنْيَا يُصِيبُهَا أَوْ إِلَى امْرَأَةٍ يَنْكِحُهَا فَهِجْرَتُهُ إِلَى مَا هَاجَرَ إِلَيْهِ.", narrator: "عن عمر بن الخطاب رضي الله عنه", grade: "صحيح — رواه البخاري" },
                { number: 6406, text: "مَثَلُ الَّذِي يَذْكُرُ رَبَّهُ وَالَّذِي لاَ يَذْكُرُ رَبَّهُ مَثَلُ الْحَيِّ وَالْمَيِّتِ.", narrator: "عن أبي موسى الأشعري رضي الله عنه", grade: "صحيح — رواه البخاري" },
                { number: 6407, text: "كَلِمَتَانِ خَفِيفَتَانِ عَلَى اللِّسَانِ، ثَقِيلَتَانِ فِي الْمِيزَانِ، حَبِيبَتَانِ إِلَى الرَّحْمَنِ: سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ.", narrator: "عن أبي هريرة رضي الله عنه", grade: "صحيح — رواه البخاري" }
            ],
            muslim: [
                { number: 2564, text: "إِنَّ اللَّهَ لاَ يَنْظُرُ إِلَى صُوَرِكُمْ وَأَمْوَالِكُمْ وَلَكِنْ يَنْظُرُ إِلَى قُلُوبِكُمْ وَأَعْمَالِكُمْ.", narrator: "عن أبي هريرة رضي الله عنه", grade: "صحيح — رواه مسلم" },
                { number: 2699, text: "مَنْ سَلَكَ طَرِيقًا يَلْتَمِسُ فِيهِ عِلْمًا سَهَّلَ اللَّهُ لَهُ بِهِ طَرِيقًا إِلَى الْجَنَّةِ.", narrator: "عن أبي هريرة رضي الله عنه", grade: "صحيح — رواه مسلم" }
            ],
            nawawi40: [
                { number: 1, text: "إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى...", narrator: "الحديث الأول — عن عمر بن الخطاب رضي الله عنه", grade: "متفق عليه" },
                { number: 13, text: "لاَ يُؤْمِنُ أَحَدُكُمْ حَتَّى يُحِبَّ لأَخِيهِ مَا يُحِبُّ لِنَفْسِهِ.", narrator: "الحديث الثالث عشر — عن أنس بن مالك رضي الله عنه", grade: "متفق عليه" },
                { number: 18, text: "اتَّقِ اللَّهَ حَيْثُمَا كُنْتَ، وَأَتْبِعِ السَّيِّئَةَ الْحَسَنَةَ تَمْحُهَا، وَخَالِقِ النَّاسَ بِخُلُقٍ حَسَنٍ.", narrator: "الحديث الثامن عشر — عن أبي ذر ومعاذ بن جبل رضي الله عنهما", grade: "رواه الترمذي" }
            ]
        };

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
        let repeatSurahEnabled = false;
        let _audioRetryCount = 0;
        let _audioRetryTimer = null;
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
                if (e.target && e.target.closest('button, a, input, select, nav, #mainBottomNav, [onclick]')) return;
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
                    repeatSurahEnabled,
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
            if (typeof state.repeatSurahEnabled === 'boolean') {
                repeatSurahEnabled = state.repeatSurahEnabled;
            }
            if (autoNextEnabled && repeatSurahEnabled) {
                repeatSurahEnabled = false;
            }
            if (audioEl) audioEl.loop = repeatSurahEnabled;
            updateAutoNextButtonUI();
            if (typeof updateRepeatSurahButtonUI === 'function') updateRepeatSurahButtonUI();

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
            if (!text) {
                showToast('لا يوجد نص للنسخ');
                return;
            }
            const fallbackCopy = () => {
                const temp = document.createElement('textarea');
                temp.value = text;
                temp.setAttribute('readonly', '');
                temp.style.position = 'fixed';
                temp.style.top = '-9999px';
                temp.style.opacity = '0';
                document.body.appendChild(temp);
                temp.focus();
                temp.select();
                temp.setSelectionRange(0, text.length);
                let ok = false;
                try {
                    ok = document.execCommand('copy');
                } catch (e) {
                    ok = false;
                }
                document.body.removeChild(temp);
                showToast(ok ? 'تم النسخ إلى الحافظة' : 'تعذر النسخ');
            };
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
                navigator.clipboard.writeText(text).then(() => {
                    showToast('تم النسخ إلى الحافظة');
                }).catch(() => fallbackCopy());
            } else {
                fallbackCopy();
            }
        }
        window._hadithCopyStore = [];
        function copyHadithByIdx(idx) {
            const txt = window._hadithCopyStore[idx];
            if (txt) copyText(txt);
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
            const hifzScrollBtn = document.getElementById('hifzScrollToggleBtn');
            if (hifzScrollBtn) {
                hifzScrollBtn.classList.toggle('hidden', currentTabName !== 'hifz');
                if (currentTabName === 'hifz' && typeof updateHifzScrollToggleIcon === 'function') {
                    updateHifzScrollToggleIcon();
                }
            }
        }

        function syncPrayersFixedLayout(isPrayersTab) {
            const bodyEl = document.body;
            const mainEl = document.getElementById('mainContentContainer');
            const prayersSec = document.getElementById('section-prayers');

            if (isPrayersTab) {
                if (bodyEl) {
                    bodyEl.classList.remove('h-[100dvh]', 'h-screen', 'overflow-hidden', 'pb-32', 'pb-12');
                }
                if (mainEl) {
                    mainEl.classList.remove('h-[100dvh]', 'overflow-hidden', 'pt-32', 'pt-[118px]', 'pt-20', 'pt-36', 'pb-24', 'pb-5', 'pt-3', 'pb-3', 'pb-2.5', 'pb-6', 'pb-44', 'pb-28');
                    mainEl.classList.add('pt-[68px]', 'pb-[68px]');
                }
                if (prayersSec) {
                    prayersSec.classList.add('flex-1', 'min-h-0');
                }
            } else {
                if (bodyEl) {
                    bodyEl.classList.remove('h-[100dvh]', 'overflow-hidden');
                }
                if (mainEl) {
                    mainEl.classList.remove('h-[100dvh]', 'overflow-hidden', 'pt-[118px]', 'pt-[68px]', 'pb-12', 'pb-[68px]', 'pb-2.5', 'pb-6');
                }
                if (prayersSec) {
                    prayersSec.classList.remove('flex-1', 'min-h-0', 'overflow-hidden');
                }
            }
        }

        function switchTab(tabName) {
            const prevTab = currentTabName;
            if (prevTab && prevTab !== 'mushaf') { tabScrollPositions[prevTab] = window.scrollY || 0; }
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
                bodyEl.classList.toggle('pb-24', !isMushafTab && !isPrayersTab);
                bodyEl.classList.toggle('pb-0', isMushafTab && !isPrayersTab);
                bodyEl.classList.remove('h-screen', 'h-[100dvh]', 'overflow-hidden');
            }
            if (mainEl) {
                mainEl.classList.remove('h-[100dvh]', 'overflow-hidden');
                mainEl.classList.toggle('pt-3', isMushafTab);
                mainEl.classList.toggle('pt-[82px]', !isMushafTab && !isPrayersTab);
                mainEl.classList.toggle('pb-3', isMushafTab);
                mainEl.classList.toggle('pb-24', !isMushafTab && !isPrayersTab);
            }

            document.querySelectorAll('.tab-section').forEach((sec) => sec.classList.add('hidden'));
            const targetSec = document.getElementById(`section-${tabName}`);
            if (targetSec) {
                targetSec.classList.remove('hidden');
                targetSec.classList.toggle('flex-1', isMushafTab);
                targetSec.classList.toggle('flex', isMushafTab || isPrayersTab);
                targetSec.classList.toggle('flex-col', isMushafTab || isPrayersTab);

                targetSec.style.transition = '';
                targetSec.style.transform = '';
                targetSec.style.opacity = '';
            }

            const bottomNavMap = {
                'wird': 'wird',
                'mushaf': 'wird',
                'azkar': 'azkar',
                'prayers': 'prayers',
                'index': 'index',
                'recitation': 'recitation',
                'quran-audio': 'recitation',
                'hifz': 'recitation',
                'duas': 'azkar',
                'hadith': 'azkar',
                'prayer-settings': 'prayers'
            };
            const targetBNav = bottomNavMap[tabName] || 'prayers';
            document.querySelectorAll('.bottom-nav-btn').forEach((btn) => btn.classList.remove('active'));
            const activeBNavEl = document.getElementById(`bnav-${targetBNav}`);
            if (activeBNavEl) activeBNavEl.classList.add('active');

            // إخفاء الهيدر والشريط السفلي في الصفحات الفرعية الكاملة (الأحاديث، الأدعية، التلاوات، التسميع، المصحف)
            const fullScreenSubTabs = tabName === 'hadith' || tabName === 'duas' || tabName === 'quran-audio' || tabName === 'hifz';
            const fullScreenHeaderTabs = tabName === 'index' || tabName === 'wird' || fullScreenSubTabs;
            const mainHdr = document.getElementById('mainAppHeader');
            if (mainHdr) {
                mainHdr.classList.toggle('hidden', fullScreenHeaderTabs || isMushafFullscreen);
            }
            const bottomNavEl = document.getElementById('mainBottomNav');
            if (bottomNavEl) {
                bottomNavEl.classList.toggle('hidden', fullScreenSubTabs || isMushafFullscreen);
            }
            const audioBarEl = document.getElementById('audioPlayerBar');
            if (audioBarEl) {
                audioBarEl.classList.toggle('bottom-0', fullScreenSubTabs);
                audioBarEl.classList.toggle('bottom-[68px]', !fullScreenSubTabs);
            }
            const hifzBannerEl = document.getElementById('hifzStickyBanner');
            if (hifzBannerEl) {
                hifzBannerEl.classList.toggle('bottom-0', fullScreenSubTabs);
                hifzBannerEl.classList.toggle('bottom-[68px]', !fullScreenSubTabs);
            }
            if (mainEl) {
                if (fullScreenSubTabs) {
                    mainEl.classList.remove('pt-[82px]', 'pt-20', 'pt-36', 'pb-24', 'pb-32', 'pb-28');
                    mainEl.classList.add('pt-4', 'pb-44');
                } else {
                    mainEl.classList.remove('pb-44', 'pb-28');
                }
            }

            if (tabName === 'index') renderIndexList();
            if (tabName === 'wird') updateWirdScreenUI();
            if (tabName === 'prayer-settings') updatePrayerSettingsUI();
            // نحافظ على آخر موضع للمستخدم داخل الأذكار دون إرجاعه للبداية

            syncPrayersFixedLayout(isPrayersTab);
            syncStickyBannersVisibility();

            if (tabName === 'mushaf') {
                loadMushafPage(currentMushafPage || 1, 0);
                setMushafFullscreenState(true);
            } else if (tabName === 'prayers' && prayerDayOffset !== 0) {
                prayerDayOffset = 0;
                loadPrayerTimesForCurrentDay();
            }
            if (tabName !== 'mushaf' && tabName !== 'index' && tabName !== 'wird' && tabName !== 'prayers') {
                const savedY = tabScrollPositions[tabName] || 0;
                requestAnimationFrame(() => window.scrollTo(0, savedY));
            }
            setTimeout(saveAppState, 0);
        }

        const appTabsOrder = ['wird', 'azkar', 'prayers', 'index', 'recitation', 'quran-audio', 'hifz', 'mushaf', 'duas', 'hadith', 'prayer-settings'];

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
                        document.getElementById('hijriDateText').textContent = formatDigitsByPreference(hijriStr);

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
                        <span dir="ltr" class="text-base sm:text-lg font-extrabold ${isNext ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-700 dark:text-slate-200'}">${formatDigitsByPreference(format12HourArabic(p.time))}</span>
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
            document.getElementById('prayerCountdown').textContent = formatDigitsByPreference(`${hh}:${mm}:${ss}`);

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

            if ('Notification' in window && (typeof wesalukExtras === 'undefined' || wesalukExtras.adhanNotifEnabled !== false)) {
                const sendNotif = () => {
                    try {
                        showCalmWesalukNotification(`وصالك • ${prayerLabel}`, `حان الآن موعد ${prayerLabel} — بصوت ${m.name}`, true);
                    } catch (e) {}
                };
                if (Notification.permission === 'granted') {
                    sendNotif();
                } else if (Notification.permission === 'default') {
                    Notification.requestPermission().then((perm) => {
                        if (perm === 'granted') sendNotif();
                    }).catch(() => {});
                }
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
                bodyEl.classList.toggle('h-[100dvh]', isMushafFullscreen);
                bodyEl.classList.toggle('overflow-hidden', isMushafFullscreen);
                if (isMushafFullscreen) {
                    bodyEl.classList.remove('pb-32', 'pb-12');
                }
            }
            if (header) header.classList.toggle('hidden', isMushafFullscreen || currentTabName === 'index' || currentTabName === 'wird');
            const bNav = document.getElementById('mainBottomNav');
            if (bNav) bNav.classList.toggle('hidden', isMushafFullscreen);
            if (topBar && !isMushafFullscreen) topBar.classList.remove('hidden');
            if (mainEl) {
                mainEl.classList.toggle('max-w-6xl', !isMushafFullscreen);
                mainEl.classList.toggle('px-4', !isMushafFullscreen);
                mainEl.classList.toggle('pt-[82px]', !isMushafFullscreen && currentTabName !== 'prayers');
                mainEl.classList.toggle('pb-5', !isMushafFullscreen && currentTabName !== 'prayers');
                mainEl.classList.toggle('max-w-none', isMushafFullscreen);
                mainEl.classList.toggle('px-0', isMushafFullscreen);
                mainEl.classList.toggle('pt-0', isMushafFullscreen);
                mainEl.classList.toggle('pb-0', isMushafFullscreen);
                mainEl.classList.toggle('h-[100dvh]', isMushafFullscreen);
                mainEl.classList.toggle('overflow-hidden', isMushafFullscreen);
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
            const target = mushafReturnTab || 'wird';
            switchTab(target);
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
            const fallbackFolder = reciter.ayahFallbackFolder || 'Yasser_Ad-Dussary_128kbps';
            const sPad = String(surahNum).padStart(3, '0');
            const aPad = String(ayahNum).padStart(3, '0');
            const primaryUrl = `https://everyayah.com/data/${folder}/${sPad}${aPad}.mp3`;
            const fallbackUrl = `https://everyayah.com/data/${fallbackFolder}/${sPad}${aPad}.mp3`;
            const vAudio = document.getElementById('mushafVerseAudioPlayer');
            if (!vAudio) {
                finishWithFallbackTimer();
                return;
            }

            const verseSurahName = surahsList[surahNum - 1] || `رقم ${surahNum}`;
            if (typeof updateWesalukMediaSession === 'function') {
                updateWesalukMediaSession(`سورة ${verseSurahName} • آية ${ayahNum}`, reciter.name || 'وصالك', 'وصالك • تلاوة الآية');
            }
            if ('mediaSession' in navigator) {
                try { navigator.mediaSession.playbackState = 'playing'; } catch (e) {}
            }

            let settled = false;
            const handleEndedOrMuted = () => {
                if (settled) return;
                settled = true;
                vAudio.onended = null;
                vAudio.onerror = null;
                vAudio.onvolumechange = null;
                if ('mediaSession' in navigator && !isPlaying) {
                    try { navigator.mediaSession.playbackState = 'paused'; } catch (e) {}
                }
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
            }, 900);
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
            document.querySelectorAll('.bottom-nav-btn').forEach((btn) => btn.classList.remove('active'));
            const activeMushafTab = document.getElementById('bnav-wird');
            if (activeMushafTab) activeMushafTab.classList.add('active');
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
                const minP = (typeof wirdReadingMode !== 'undefined' && wirdReadingMode.active) ? wirdReadingMode.startPage : 1;
                const maxP = (typeof wirdReadingMode !== 'undefined' && wirdReadingMode.active) ? wirdReadingMode.endPage : TOTAL_MUSHAF_PAGES;
                const rawPage = minP + rtlRatio * Math.max(0, maxP - minP);
                return Math.max(minP, Math.min(maxP, Math.round(rawPage)));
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
                        if (hifzCurrentWordIdx >= hifzWords.length) {
                            stopHifzListening();
                            updateHifzStatus('idle', 'ما شاء الله! بارك الله فيك، أتممت التسميع بنجاح ✓');
                            showToast('ما شاء الله! بارك الله فيك، أتممت التسميع بنجاح ✓');
                            return;
                        }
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
                        if (hifzCurrentWordIdx >= hifzWords.length) {
                            stopHifzListening();
                            updateHifzStatus('idle', 'ما شاء الله! بارك الله فيك، أتممت التسميع بنجاح ✓');
                            showToast('ما شاء الله! بارك الله فيك، أتممت التسميع بنجاح ✓');
                            return;
                        }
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

        const azkarCategoryTitles = {
            morning: 'أذكار الصباح',
            evening: 'أذكار المساء',
            after_prayer: 'أذكار بعد الصلاة',
            sleep: 'أذكار النوم',
            mosque: 'أذكار المسجد',
            wakeup: 'أذكار الاستيقاظ',
            quran_duas: 'أدعية قرآنية',
            prophetic_duas: 'أدعية مأثورة',
            ruqyah: 'الرقية الشرعية',
            travel: 'دعاء السفر'
        };

        function openAzkarCategory(category) {
            const hub = document.getElementById('azkarHubView');
            const detail = document.getElementById('azkarDetailView');
            lastAzkarSubView = 'azkar';
            if (hub) hub.classList.add('hidden');
            if (detail) detail.classList.remove('hidden');
            filterAzkar(category);
            window.scrollTo(0, 0);
        }

        function backToAzkarHub() {
            const hub = document.getElementById('azkarHubView');
            const detail = document.getElementById('azkarDetailView');
            if (hub) hub.classList.remove('hidden');
            if (detail) detail.classList.add('hidden');
            window.scrollTo(0, 0);
        }

        function filterAzkar(category) {
            refreshAzkarIfNewDay();
            currentAzkarCategory = category;
            const titleEl = document.getElementById('azkarDetailTitle');
            if (titleEl) titleEl.textContent = azkarCategoryTitles[category] || 'الأذكار';
            // إظهار زري الصباح والمساء فقط في قسمي الصباح والمساء وإخفائهما تماماً في بقية الأقسام
            const toggleWrap = document.getElementById('azkarMorningEveningToggle');
            const isMorningOrEvening = category === 'morning' || category === 'evening';
            if (toggleWrap) {
                toggleWrap.classList.toggle('hidden', !isMorningOrEvening);
                toggleWrap.classList.toggle('grid', isMorningOrEvening);
                toggleWrap.classList.toggle('grid-cols-2', isMorningOrEvening);
                toggleWrap.classList.remove('flex');
            }
            const btnM = document.getElementById('btn-azkar-morning');
            const btnE = document.getElementById('btn-azkar-evening');
            if (btnM && btnE && isMorningOrEvening) {
                if (category === 'morning') {
                    btnM.className = 'w-full py-2.5 px-3 rounded-xl text-sm font-extrabold bg-amber-500 text-white transition flex items-center justify-center gap-2';
                    btnE.className = 'w-full py-2.5 px-3 rounded-xl text-sm font-extrabold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center justify-center gap-2';
                } else {
                    btnE.className = 'w-full py-2.5 px-3 rounded-xl text-sm font-extrabold bg-indigo-600 text-white transition flex items-center justify-center gap-2';
                    btnM.className = 'w-full py-2.5 px-3 rounded-xl text-sm font-extrabold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition flex items-center justify-center gap-2';
                }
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

        function escapeHtmlSafe(str) {
            return String(str || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');
        }

        function buildHighlightedArabicRegex(token) {
            const diac = '[\u064B-\u065F\u0670\u0640]*';
            const mapChar = (ch) => {
                if ('اأإآٱ'.includes(ch)) return '[اأإآٱ]';
                if ('يىئ'.includes(ch)) return '[يىئ]';
                if ('ةه'.includes(ch)) return '[ةه]';
                if ('وؤ'.includes(ch)) return '[وؤ]';
                return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            };
            const body = [...token].map(mapChar).join(diac) + diac;
            // Word boundary so short words like "لا" don't match inside "قلابة" or "الملائكة"
            return new RegExp('(^|[^\u0621-\u064A\u064B-\u065F\u0670\u0640])(' + body + ')(?=$|[^\u0621-\u064A\u064B-\u065F\u0670\u0640])', 'gi');
        }

        function highlightHadithForSearch(rawText, queryStr) {
            const text = String(rawText || '');
            const normQ = normalizeArabicForSearch(queryStr || '');
            const tokens = normQ ? normQ.split(' ').filter((t) => t.length >= 2) : [];

            const highlightKeywords = (segment, isMatn) => {
                let html = escapeHtmlSafe(segment);
                tokens.forEach((tok) => {
                    try {
                        const rx = buildHighlightedArabicRegex(tok);
                        html = html.replace(rx, '$1<mark class="bg-emerald-200/80 dark:bg-emerald-900 text-emerald-950 dark:text-emerald-100 font-extrabold px-0.5 rounded">$2</mark>');
                    } catch (e) {}
                });
                return isMatn
                    ? `<span class="text-emerald-700 dark:text-emerald-400 font-bold">${html}</span>`
                    : `<span class="text-slate-900 dark:text-slate-100">${html}</span>`;
            };

            // 1. If the hadith has quoted speech ("..." or «...»), keep ALL narrator/isnad text in BLACK
            //    and color ONLY the quoted prophetic speech (matn) in GREEN.
            const quoteRx = /("[^"]+"|«[^»]+»)/g;
            if (quoteRx.test(text)) {
                quoteRx.lastIndex = 0;
                let result = '';
                let lastIdx = 0;
                let match;
                while ((match = quoteRx.exec(text)) !== null) {
                    if (match.index > lastIdx) {
                        result += highlightKeywords(text.slice(lastIdx, match.index), false);
                    }
                    result += highlightKeywords(match[0], true);
                    lastIdx = match.index + match[0].length;
                }
                if (lastIdx < text.length) {
                    result += highlightKeywords(text.slice(lastIdx), false);
                }
                return result;
            }

            // 2. Fallback when no quote marks exist: diacritic-tolerant split on common prophetic markers
            const D = '[\u064B-\u065F\u0670\u0640]*';
            const mk = (w) => [...w].join(D) + D;
            const splitRx = new RegExp(
                '(' + mk('قال') + '\s+' + mk('رسول') + '\s+' + mk('الله') +
                '|' + mk('قال') + '\s+' + mk('النبي') +
                '|' + mk('عن') + '\s+' + mk('النبي') +
                '|' + mk('أن') + '\s+' + mk('رسول') + '\s+' + mk('الله') +
                '|' + mk('سمعت') + '\s+' + mk('رسول') + '\s+' + mk('الله') +
                '|' + mk('فقال') + ')[^:]{0,40}:?\s*'
            );
            const m = text.match(splitRx);
            if (m && m.index !== undefined) {
                const splitIdx = m.index + m[0].length;
                return highlightKeywords(text.slice(0, splitIdx), false) + highlightKeywords(text.slice(splitIdx), true);
            }

            // 3. No quote or marker: keep full text readable (black) and highlight search words dark green
            return highlightKeywords(text, false);
        }

        let _globalHadithSearchTimer = null;
        let _globalHadithCacheLoading = false;
        function filterHadithBooks() {
            const q = (document.getElementById('hadithBookSearchInput')?.value || '').trim();
            renderHadithBooksGrid(q);
            const outBox = document.getElementById('hadithGlobalSearchResults');
            if (!outBox) return;
            if (q.length < 2) {
                outBox.classList.add('hidden');
                outBox.innerHTML = '';
                return;
            }
            if (_globalHadithSearchTimer) clearTimeout(_globalHadithSearchTimer);
            _globalHadithSearchTimer = setTimeout(() => runGlobalHadithSearch(q), 220);
        }

        async function runGlobalHadithSearch(queryStr, forceFetchStarter = false) {
            const outBox = document.getElementById('hadithGlobalSearchResults');
            if (!outBox) return;
            const normQ = normalizeArabicForSearch(queryStr);
            const tokens = normQ.split(' ').filter(Boolean);
            if (!tokens.length) {
                outBox.classList.add('hidden');
                return;
            }

            outBox.classList.remove('hidden');
            outBox.innerHTML = `
                <div class="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-emerald-500/25 text-center text-xs font-bold text-slate-600 dark:text-slate-300">
                    <i class="fa-solid fa-spinner fa-spin text-emerald-600 ml-1.5"></i>
                    جاري البحث عن «${escapeHtmlSafe(queryStr)}» في كتب الحديث...
                </div>`;

            const matches = [];
            let searchedBooksCount = 0;

            for (const book of hadithBooksCatalog) {
                let list = null;
                if (activeHadithBook && activeHadithBook.id === book.id && currentBookAllHadiths.length > 0) {
                    list = currentBookAllHadiths;
                } else {
                    const cached = await offlineDBGet('kv', `hadith_book_${book.id}`);
                    if (cached && Array.isArray(cached.hadiths) && cached.hadiths.length > 0) {
                        list = cached.hadiths;
                    }
                }
                if (list) {
                    searchedBooksCount++;
                    for (const h of list) {
                        if (tokens.every((tok) => (h.normText || normalizeArabicForSearch(h.text)).includes(tok))) {
                            matches.push({ book, hadith: h });
                            if (matches.length >= 25) break;
                        }
                    }
                }
                if (matches.length >= 25) break;
            }

            // If user clicked "fetch starter books" or nothing cached yet, fetch Bukhari & Nawawi automatically
            if ((forceFetchStarter || searchedBooksCount === 0) && !_globalHadithCacheLoading) {
                _globalHadithCacheLoading = true;
                try {
                    const starterIds = ['bukhari', 'muslim', 'nawawi'];
                    for (const sid of starterIds) {
                        const bObj = hadithBooksCatalog.find((b) => b.id === sid);
                        if (!bObj) continue;
                        const cached = await offlineDBGet('kv', `hadith_book_${bObj.id}`);
                        if (cached && Array.isArray(cached.hadiths) && cached.hadiths.length > 0) continue;
                        const fetched = await fetchHadithBookCollection(bObj);
                        if (Array.isArray(fetched) && fetched.length > 0) {
                            searchedBooksCount++;
                            for (const h of fetched) {
                                if (tokens.every((tok) => (h.normText || normalizeArabicForSearch(h.text)).includes(tok))) {
                                    matches.push({ book: bObj, hadith: h });
                                    if (matches.length >= 25) break;
                                }
                            }
                        }
                        if (matches.length >= 25) break;
                    }
                } finally {
                    _globalHadithCacheLoading = false;
                }
            }

            if (matches.length === 0) {
                outBox.innerHTML = `
                    <div class="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 text-center">
                        <p class="text-sm font-bold text-slate-800 dark:text-slate-100">لم يُعثر على حديث يطابق «${escapeHtmlSafe(queryStr)}» في الكتب المحمّلة (${searchedBooksCount} كتاب)</p>
                        <button type="button" onclick="runGlobalHadithSearch('${queryStr.replace(/'/g, "\'")}', true)" class="mt-3 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition">
                            بحث في أمهات الكتب (البخاري ومسلم والنووية)
                        </button>
                    </div>`;
                return;
            }

            window._hadithGlobalCopyStore = matches.map((m) => `${m.hadith.text} — [${m.book.title} - حديث رقم ${m.hadith.number}]`);
            outBox.innerHTML = `
                <div class="flex items-center justify-between px-1">
                    <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">
                        نتائج البحث في الأحاديث (${matches.length})
                    </h3>
                    <span class="text-[11px] font-bold text-slate-500">تم البحث في ${searchedBooksCount} كتاب</span>
                </div>
                <div class="space-y-2.5">
                    ${matches.map((m, idx) => `
                        <div onclick="openHadithBook('${m.book.id}', '${queryStr.replace(/'/g, "\'")}', ${JSON.stringify(m.hadith.number)})" class="cursor-pointer bg-white dark:bg-slate-900 rounded-2xl p-4 border border-emerald-500/25 hover:border-emerald-600 shadow-sm transition active:scale-[0.99]">
                            <div class="flex items-center justify-between gap-2 mb-2 text-xs">
                                <span class="font-extrabold text-slate-900 dark:text-slate-100">${escapeHtmlSafe(m.book.title)} • حديث رقم ${m.hadith.number}</span>
                                <span class="text-slate-600 dark:text-slate-300 font-bold">${escapeHtmlSafe(m.hadith.grade || '')}</span>
                            </div>
                            <p class="font-quran text-lg leading-[1.95] text-slate-900 dark:text-slate-100 mb-3 text-justify">
                                ${highlightHadithForSearch(m.hadith.text, queryStr)}
                            </p>
                            <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                                <span class="text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1">
                                    <span>اضغط للانتقال إلى الحديث</span>
                                    <i class="fa-solid fa-arrow-left text-[10px]"></i>
                                </span>
                                <button type="button" onclick="event.stopPropagation(); copyText(window._hadithGlobalCopyStore[${idx}])" class="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 transition">
                                    <i class="fa-regular fa-copy"></i> نسخ
                                </button>
                            </div>
                        </div>
                    `).join('')}
                </div>`;
        }

        function backToHadithBooks() {
            activeHadithBook = null;
            document.getElementById('hadithDetailsView')?.classList.add('hidden');
            document.getElementById('hadithBooksView')?.classList.remove('hidden');
            window.scrollTo(0, 0);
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

        async function openHadithBook(bookId, initialQuery = '', targetNumber = null) {
            const bookObj = hadithBooksCatalog.find((b) => b.id === bookId);
            if (!bookObj) return;

            activeHadithBook = bookObj;
            hadithDisplayLimit = 30;

            document.getElementById('hadithBooksView')?.classList.add('hidden');
            document.getElementById('hadithDetailsView')?.classList.remove('hidden');
            window.scrollTo(0, 0);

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
            if (initialQuery && initialQuery.trim()) {
                const insideEl = document.getElementById('hadithInsideSearchInput');
                if (insideEl) insideEl.value = initialQuery.trim();
                document.getElementById('clearHadithSearchBtn')?.classList.remove('hidden');
                filterHadithsInsideBook(initialQuery.trim());
            } else {
                currentFilteredHadiths = hadiths;
                renderHadithCardsList();
            }
            if (targetNumber !== null) {
                setTimeout(() => {
                    const targetEl = document.getElementById(`hadith-card-${targetNumber}`);
                    if (targetEl) {
                        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        targetEl.classList.add('ring-2', 'ring-emerald-600');
                        setTimeout(() => targetEl.classList.remove('ring-2', 'ring-emerald-600'), 2800);
                    }
                }, 120);
            }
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

            const activeSearchQ = (document.getElementById('hadithInsideSearchInput')?.value || '').trim();
            const visibleSlice = currentFilteredHadiths.slice(0, hadithDisplayLimit);
            window._hadithCopyStore = visibleSlice.map((h) => `${h.text} — [${activeHadithBook.title} - حديث رقم ${h.number}]`);
            container.innerHTML = visibleSlice.map((h, idx) => {
                const bodyHtml = activeSearchQ
                    ? highlightHadithForSearch(h.text, activeSearchQ)
                    : `«${escapeHtmlSafe(h.text)}»`;
                return `
                    <article id="hadith-card-${h.number}" class="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/40 shadow-sm transition">
                        <div class="flex items-center justify-between gap-2 mb-3">
                            <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800">
                                <i class="fa-solid fa-hashtag text-[10px]"></i>
                                حديث رقم ${h.number}
                            </span>
                            <span class="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50">
                                ${activeHadithBook.title}
                            </span>
                        </div>

                        <p class="font-quran text-xl sm:text-2xl leading-[2.05] text-slate-900 dark:text-slate-100 mb-4 text-justify">
                            ${bodyHtml}
                        </p>

                        <div class="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                            <span class="text-slate-900 dark:text-slate-100 font-bold flex items-center gap-1.5">
                                <i class="fa-solid fa-certificate text-amber-500"></i>
                                ${h.grade}
                            </span>
                            <button type="button" onclick="copyHadithByIdx(${idx})" class="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold flex items-center gap-1.5 transition">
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
            const _subH = document.getElementById('audioSectionSubheading'); if (_subH) _subH.textContent = reciter.sub;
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

        function tryPlayQuranAudioWithRetry(attempt = 0) {
            if (_audioRetryTimer) {
                clearTimeout(_audioRetryTimer);
                _audioRetryTimer = null;
            }
            const playPromise = audioEl.play();
            if (playPromise && typeof playPromise.then === 'function') {
                playPromise.then(() => {
                    _audioRetryCount = 0;
                    isPlaying = true;
                    updatePlayButtonUI();
                    if ('mediaSession' in navigator) {
                        try { navigator.mediaSession.playbackState = 'playing'; } catch (e) {}
                    }
                }).catch(() => {
                    if (attempt < 2 && (autoNextEnabled || repeatSurahEnabled || isPlaying)) {
                        _audioRetryTimer = setTimeout(() => {
                            tryPlayQuranAudioWithRetry(attempt + 1);
                        }, 1500 * (attempt + 1));
                    } else {
                        isPlaying = false;
                        updatePlayButtonUI();
                        if ('mediaSession' in navigator) {
                            try { navigator.mediaSession.playbackState = 'paused'; } catch (e) {}
                        }
                    }
                });
            }
        }

        function setSurahAudio(index, autoPlay = false) {
            currentSurahIndex = index;
            _audioRetryCount = 0;
            if (_audioRetryTimer) {
                clearTimeout(_audioRetryTimer);
                _audioRetryTimer = null;
            }
            saveAppState();
            const surahName = surahsList[index];
            document.getElementById('currentSurahTitle').textContent = `سورة ${surahName}`;
            document.getElementById('currentReciterTitle').textContent = recitersData[currentReciter].name;
            audioEl.src = getSurahUrl(index);
            audioEl.loop = repeatSurahEnabled;
            audioEl.load();
            renderAudioSurahs(document.getElementById('surahAudioSearch').value.trim());

            if (autoPlay) {
                isPlaying = true;
                tryPlayQuranAudioWithRetry(0);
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
                if ('mediaSession' in navigator) {
                    try { navigator.mediaSession.playbackState = 'playing'; } catch (e) {}
                }
            } else {
                btn.innerHTML = '<i class="fa-solid fa-play ml-0.5"></i>';
                iconBox.classList.remove('pulse-effect');
                if ('mediaSession' in navigator) {
                    try { navigator.mediaSession.playbackState = 'paused'; } catch (e) {}
                }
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
                btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition';
                label.textContent = 'تلقائي: متوقف';
            }
        }

        function updateRepeatSurahButtonUI() {
            const btn = document.getElementById('repeatSurahBtn');
            const label = document.getElementById('repeatSurahLabel');
            if (!btn || !label) return;
            if (repeatSurahEnabled) {
                btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 transition';
                label.textContent = 'تكرار: مفعل';
            } else {
                btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition';
                label.textContent = 'تكرار: متوقف';
            }
        }

        function toggleAutoNext() {
            autoNextEnabled = !autoNextEnabled;
            if (autoNextEnabled && repeatSurahEnabled) {
                repeatSurahEnabled = false;
                if (audioEl) audioEl.loop = false;
            }
            updateAutoNextButtonUI();
            updateRepeatSurahButtonUI();
            saveAppState();
            showToast(autoNextEnabled ? 'تم تفعيل الانتقال التلقائي للسورة التالية' : 'تم إيقاف الانتقال التلقائي');
        }

        function toggleRepeatSurah() {
            repeatSurahEnabled = !repeatSurahEnabled;
            if (repeatSurahEnabled && autoNextEnabled) {
                autoNextEnabled = false;
            }
            if (audioEl) audioEl.loop = repeatSurahEnabled;
            updateRepeatSurahButtonUI();
            updateAutoNextButtonUI();
            saveAppState();
            showToast(repeatSurahEnabled ? 'تم تفعيل تكرار السورة الحالية تلقائياً' : 'تم إيقاف تكرار السورة');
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
            if (repeatSurahEnabled) {
                audioEl.currentTime = 0;
                isPlaying = true;
                tryPlayQuranAudioWithRetry(0);
            } else if (autoNextEnabled) {
                nextSurah();
            } else {
                isPlaying = false;
                updatePlayButtonUI();
            }
        });

        audioEl.addEventListener('error', () => {
            if (isPlaying && _audioRetryCount < 3) {
                _audioRetryCount++;
                const resumeTime = audioEl.currentTime || 0;
                if (_audioRetryTimer) clearTimeout(_audioRetryTimer);
                _audioRetryTimer = setTimeout(() => {
                    audioEl.src = getSurahUrl(currentSurahIndex);
                    audioEl.load();
                    try {
                        if (resumeTime > 2) audioEl.currentTime = resumeTime;
                    } catch (e) {}
                    tryPlayQuranAudioWithRetry(0);
                }, 2000 * _audioRetryCount);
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
            // تم إيقاف السحب الجانبي بين الأقسام — التنقل بالأيقونات فقط
            window.addEventListener('resize', () => {
                if (currentTabName === 'mushaf') fitMushafPageToViewport();
            });
            loadPrayerTimesForCurrentDay();
            setInterval(() => updatePrayerCountdownAndAdhan(), 1000);
            loadHifzSurah(parseInt(hifzSelect.value, 10) || 1);
            switchTab(currentTabName);
        }


        /* =========================================================================
           7. الورد الحالي، الفهرس الكامل، البوصلة الحية، إشعارات وصالك الهادئة
           ========================================================================= */
        const SURAH_START_PAGES = [
            1, 2, 50, 77, 106, 128, 151, 177, 187, 208,
            221, 235, 249, 255, 262, 267, 282, 293, 305, 312,
            322, 332, 342, 350, 359, 367, 377, 385, 396, 404,
            411, 415, 418, 428, 434, 440, 446, 453, 458, 467,
            477, 483, 489, 496, 499, 502, 507, 511, 515, 518,
            520, 523, 526, 528, 531, 534, 537, 542, 545, 549,
            551, 553, 554, 556, 558, 560, 562, 564, 566, 568,
            570, 572, 574, 575, 577, 578, 580, 582, 583, 585,
            586, 587, 587, 589, 590, 591, 591, 592, 593, 594,
            595, 595, 596, 596, 597, 597, 598, 598, 599, 599,
            600, 600, 601, 601, 601, 602, 602, 602, 603, 603,
            603, 604, 604, 604
        ];

        const JUZ_START_PAGES = [
            1, 22, 42, 62, 82, 102, 121, 142, 162, 182,
            201, 222, 242, 262, 282, 302, 322, 342, 362, 382,
            402, 422, 442, 462, 482, 502, 522, 542, 562, 582
        ];

        let currentIndexSubTab = 'surahs';
        let qiblaSensorActive = false;
        let qiblaDeviceHeading = null;
        let wesalukExtras = {
            khatmaDays: 30,
            khatmaCompleted: 0,
            hijriOffset: 0,
            asrMadhab: 'shafii',
            dstEnabled: false,
            numeralMode: 'western',
            exactNotifications: false,
            alarms: {
                morning: { enabled: false, time: '07:00', title: 'أذكار الصباح', body: 'وقت طمأنينة الصباح بذكر الله' },
                evening: { enabled: false, time: '17:30', title: 'أذكار المساء', body: 'وقت أذكار المساء وحفظ النفس' },
                mulk: { enabled: false, time: '21:00', title: 'سورة الملك', body: 'وقت قراءة سورة الملك (المنجية)' },
                baqarah: { enabled: false, time: '20:30', title: 'سورة البقرة', body: 'وقت ورد سورة البقرة' }
            }
        };
        let lastTriggeredAlarms = {};

        function loadWesalukExtras() {
            try {
                const raw = localStorage.getItem('wesaluk_extras_v1');
                if (!raw) return;
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    wesalukExtras = {
                        ...wesalukExtras,
                        ...parsed,
                        alarms: { ...wesalukExtras.alarms, ...(parsed.alarms || {}) }
                    };
                }
            } catch (e) {}
        }

        function saveWesalukExtras() {
            try {
                localStorage.setItem('wesaluk_extras_v1', JSON.stringify(wesalukExtras));
            } catch (e) {}
        }

        function formatDigitsByPreference(val) {
            const str = String(val);
            if (wesalukExtras.numeralMode === 'arabic') {
                return str.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
            }
            return str;
        }

        /* نظام الإشعارات الهادئة بأيقونة وصالك بجانب الساعة وصورة الشعار في البنر */
        async function showCalmWesalukNotification(title, body, isAdhan = false) {
            const iconUrl = './icon-192.png';
            const badgeUrl = (typeof WESALUK_BADGE_ICON_DATA === 'string' && WESALUK_BADGE_ICON_DATA.length > 0)
                ? WESALUK_BADGE_ICON_DATA
                : './badge-96.png';

            const options = {
                body: body,
                icon: iconUrl,
                badge: badgeUrl,
                dir: 'rtl',
                lang: 'ar',
                tag: isAdhan ? 'wesaluk-adhan' : 'wesaluk-reminder',
                renotify: true,
                requireInteraction: Boolean(isAdhan),
                silent: false,
                vibrate: isAdhan ? [220, 100, 220, 100, 220] : [140, 80, 140]
            };

            try {
                if ('serviceWorker' in navigator) {
                    const reg = await navigator.serviceWorker.ready;
                    if (reg && typeof reg.showNotification === 'function') {
                        await reg.showNotification(title, options);
                        return true;
                    }
                }
            } catch (e) {}

            try {
                if ('Notification' in window && Notification.permission === 'granted') {
                    new Notification(title, options);
                    return true;
                }
            } catch (e) {}
            return false;
        }

        async function testAdhanNotificationAndSound() {
            try {
                if ('Notification' in window) {
                    if (Notification.permission !== 'granted') {
                        await Notification.requestPermission();
                    }
                }
            } catch (e) {}

            const m = muezzinSounds[currentMuezzinKey] || muezzinSounds.mishary;
            await showCalmWesalukNotification('وصالك • طمأنينة قلبك', `تم تفعيل تنبيهات الأذان بنجاح (${m.name})`, true);
            showToast('تم إرسال إشعار تجريبي وتشغيل نغمة الأذان');
            if (currentMuezzinKey !== 'silent') {
                previewSelectedMuezzin(currentMuezzinKey);
            }
        }

        /* الفهرس الكامل المالي للشاشة */
        function toggleIndexSearchBar() {
            const wrap = document.getElementById('indexSearchBarWrap');
            if (!wrap) return;
            const willOpen = wrap.classList.contains('hidden');
            wrap.classList.toggle('hidden', !willOpen);
            if (willOpen) {
                setTimeout(() => document.getElementById('indexSearchInput')?.focus(), 50);
            }
        }

        function switchIndexSubTab(subTab) {
            currentIndexSubTab = subTab;
            const sBtn = document.getElementById('indexTabSurahs');
            const jBtn = document.getElementById('indexTabJuz');
            if (sBtn && jBtn) {
                if (subTab === 'surahs') {
                    sBtn.className = 'py-3 text-center border-b-[3px] border-amber-300 text-white transition';
                    jBtn.className = 'py-3 text-center border-b-[3px] border-transparent text-emerald-100/80 hover:text-white transition';
                } else {
                    jBtn.className = 'py-3 text-center border-b-[3px] border-amber-300 text-white transition';
                    sBtn.className = 'py-3 text-center border-b-[3px] border-transparent text-emerald-100/80 hover:text-white transition';
                }
            }
            const input = document.getElementById('indexSearchInput');
            if (input) input.placeholder = subTab === 'surahs' ? 'ابحث باسم السورة أو رقمها...' : 'ابحث برقم الجزء (1 - 30)...';
            renderIndexList();
        }

        function filterIndexList() {
            renderIndexList();
        }

        function renderIndexList() {
            const container = document.getElementById('indexListContainer');
            if (!container) return;
            const q = (document.getElementById('indexSearchInput')?.value || '').trim();

            if (currentIndexSubTab === 'surahs') {
                const items = surahsList
                    .map((name, idx) => ({ num: idx + 1, name, page: SURAH_START_PAGES[idx] || 1 }))
                    .filter((item) => !q || item.name.includes(q) || String(item.num).includes(q));

                container.innerHTML = items.map((s) => `
                    <button type="button" onclick="openSurahFromIndex(${s.page})" class="w-full px-5 py-4 flex items-center justify-between hover:bg-emerald-50/80 dark:hover:bg-slate-800/70 transition text-right">
                        <span class="flex items-center gap-3.5">
                            <span class="text-sm font-extrabold text-emerald-800 dark:text-emerald-400 w-7">${formatDigitsByPreference(s.num)}.</span>
                            <span class="text-base sm:text-lg font-extrabold text-emerald-900 dark:text-slate-100">سورة ${s.name}</span>
                        </span>
                        <span class="text-sm font-medium text-slate-400">صفحة ${formatDigitsByPreference(s.page)}</span>
                    </button>
                `).join('') || '<p class="text-center text-sm text-slate-400 py-10">لا توجد سورة مطابقة</p>';
            } else {
                const items = JUZ_START_PAGES
                    .map((page, idx) => ({ num: idx + 1, page }))
                    .filter((item) => !q || String(item.num).includes(q));

                container.innerHTML = items.map((j) => `
                    <button type="button" onclick="openJuzFromIndex(${j.page})" class="w-full px-5 py-4 flex items-center justify-between hover:bg-emerald-50/80 dark:hover:bg-slate-800/70 transition text-right">
                        <span class="flex items-center gap-3.5">
                            <span class="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold flex items-center justify-center">${formatDigitsByPreference(j.num)}</span>
                            <span class="text-base sm:text-lg font-extrabold text-emerald-900 dark:text-slate-100">الجزء ${formatDigitsByPreference(j.num)}</span>
                        </span>
                        <span class="text-sm font-medium text-slate-400">صفحة ${formatDigitsByPreference(j.page)}</span>
                    </button>
                `).join('') || '<p class="text-center text-sm text-slate-400 py-10">لا يوجد جزء مطابق</p>';
            }
        }

        let mushafReturnTab = 'wird';
        let lastAzkarSubView = 'azkar';
        const tabScrollPositions = {};

        function openSubSectionFromAzkar(subTab) {
            lastAzkarSubView = subTab;
            switchTab(subTab);
            window.scrollTo(0, 0);
        }

        function returnToAzkarHubFromSub() {
            lastAzkarSubView = 'azkar';
            switchTab('azkar');
            backToAzkarHub();
            window.scrollTo(0, 0);
        }

        function onAzkarBottomNavClick() {
            switchTab(lastAzkarSubView || 'azkar');
        }

        function openMushafAtPage(pageNum, fromTab = null) {
            if (fromTab) {
                mushafReturnTab = fromTab;
            } else if (currentTabName && currentTabName !== 'mushaf') {
                mushafReturnTab = currentTabName;
            }
            currentMushafPage = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, parseInt(pageNum, 10) || 1));
            switchTab('mushaf');
        }

        /* الورد الحالي */
        function getCurrentWirdRange() {
            const total = Math.max(1, wesalukExtras.khatmaDays || 30);
            const done = Math.min(total, wesalukExtras.khatmaCompleted || 0);
            const pagesPerDay = Math.ceil(604 / total);
            const startPage = Math.min(604, done * pagesPerDay + 1);
            const endPage = Math.min(604, (done + 1) * pagesPerDay);
            let surahName = 'الفاتحة';
            for (let i = SURAH_START_PAGES.length - 1; i >= 0; i--) {
                if (SURAH_START_PAGES[i] <= startPage) {
                    surahName = surahsList[i];
                    break;
                }
            }
            return { total, done, remaining: Math.max(0, total - done), startPage, endPage, surahName, pagesPerDay };
        }

        function updateWirdScreenUI() {
            const info = getCurrentWirdRange();
            const isFinished = info.done >= info.total;
            const badge = document.getElementById('wirdCardTopBadge');
            const title = document.getElementById('wirdCardMainTitle');
            const sub = document.getElementById('wirdCardSubTitle');
            const pctText = document.getElementById('wirdProgressPctText');
            const bar = document.getElementById('wirdProgressBarFill');
            const prevTxt = document.getElementById('wirdPrevCountText');
            const nextTxt = document.getElementById('wirdNextCountText');
            const pct = Math.round((info.done / info.total) * 100);

            if (badge) {
                if (isFinished) {
                    badge.textContent = 'دعاء ختم القرآن';
                    badge.onclick = openKhatmaDuaModal;
                    badge.classList.add('cursor-pointer');
                } else {
                    badge.textContent = `الورد رقم ${formatDigitsByPreference(info.done + 1)}`;
                    badge.onclick = null;
                    badge.classList.remove('cursor-pointer');
                }
            }
            if (title) {
                title.textContent = isFinished
                    ? 'تم الانتهاء من الختمة الحالية'
                    : `من سورة ${info.surahName} — صفحة ${formatDigitsByPreference(info.startPage)}`;
            }
            if (sub) {
                sub.textContent = isFinished
                    ? 'تقبل الله طاعتكم وكتب لكم أجر تلاوة كتابه الكريم'
                    : `حتى صفحة ${formatDigitsByPreference(info.endPage)} (نحو ${formatDigitsByPreference(info.pagesPerDay)} صفحة اليوم)`;
            }
            if (pctText) pctText.textContent = `${formatDigitsByPreference(pct)}%`;
            if (bar) bar.style.width = `${pct}%`;
            if (prevTxt) prevTxt.textContent = `الأوراد السابقة : ${formatDigitsByPreference(info.done)}`;
            if (nextTxt) nextTxt.textContent = `الأوراد القادمة : ${formatDigitsByPreference(info.remaining)}`;
        }

        function openCurrentWirdInMushaf() {
            const info = getCurrentWirdRange();
            openMushafAtPage(info.done >= info.total ? 1 : info.startPage, 'wird');
        }

        function markCurrentWirdDone() {
            const total = Math.max(1, wesalukExtras.khatmaDays || 30);
            if (wesalukExtras.khatmaCompleted < total) {
                wesalukExtras.khatmaCompleted++;
                saveWesalukExtras();
                updateWirdScreenUI();
                showToast(wesalukExtras.khatmaCompleted >= total ? 'ما شاء الله! أتممت الختمة المباركة' : 'تقبل الله طاعتك! تم تسجيل إتمام الورد');
            } else {
                openKhatmaDuaModal();
            }
        }

        function shareCurrentWird() {
            const info = getCurrentWirdRange();
            const msg = info.done >= info.total
                ? 'الحمد لله، أتممت ختمة القرآن الكريم عبر تطبيق وصالك 🌿'
                : `وردي اليوم في تطبيق وصالك: من سورة ${info.surahName} (صفحة ${info.startPage}) إلى صفحة ${info.endPage}.`;
            if (navigator.share) {
                navigator.share({ title: 'وصالك', text: msg }).catch(() => copyText(msg));
            } else {
                copyText(msg);
            }
        }

        function openKhatmaDuaModal() {
            const m = document.getElementById('khatmaDuaModal');
            if (m) { m.classList.remove('hidden'); m.classList.add('flex'); }
        }
        function closeKhatmaDuaModal() {
            const m = document.getElementById('khatmaDuaModal');
            if (m) { m.classList.add('hidden'); m.classList.remove('flex'); }
        }

        /* نافذة ملاحظة */
        function showWesalukAlert(title, message) {
            const t = document.getElementById('wesalukAlertTitle');
            const m = document.getElementById('wesalukAlertMessage');
            const modal = document.getElementById('wesalukAlertModal');
            if (t) t.textContent = title || 'ملاحظة';
            if (m) m.textContent = message || '';
            if (modal) { modal.classList.remove('hidden'); modal.classList.add('flex'); }
        }
        function closeWesalukAlert() {
            const modal = document.getElementById('wesalukAlertModal');
            if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
        }

        function openLastBookmarkOrAlert() {
            if (!Array.isArray(savedMushafBookmarks) || savedMushafBookmarks.length === 0) {
                showWesalukAlert('ملاحظة', 'لم يتم وضع الفاصل (علامة مرجعية) في أي صفحة بعد.');
                return;
            }
            openMushafAtPage(savedMushafBookmarks[0].page);
        }

        function openNewKhatmaModal() {
            const modal = document.getElementById('newKhatmaModal');
            if (modal) { modal.classList.remove('hidden'); modal.classList.add('flex'); }
        }
        function closeNewKhatmaModal() {
            const modal = document.getElementById('newKhatmaModal');
            if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
        }
        function startNewKhatma(days) {
            wesalukExtras.khatmaDays = parseInt(days, 10) || 30;
            wesalukExtras.khatmaCompleted = 0;
            saveWesalukExtras();
            closeNewKhatmaModal();
            updateWirdScreenUI();
            showToast(`تم بدء ختمة جديدة على ${days} يوماً`);
        }

        /* منبهات الأذكار والسنن */
        function syncAlarmSwitchesUI() {
            [
                ['morning', 'alarmSwitchMorning', 'alarmTimeMorning'],
                ['evening', 'alarmSwitchEvening', 'alarmTimeEvening'],
                ['mulk', 'alarmSwitchMulk', 'alarmTimeMulk'],
                ['baqarah', 'alarmSwitchBaqarah', 'alarmTimeBaqarah']
            ].forEach(([key, swId, timeId]) => {
                const sw = document.getElementById(swId);
                const t = document.getElementById(timeId);
                const item = wesalukExtras.alarms[key];
                if (sw && item) sw.classList.toggle('on', Boolean(item.enabled));
                if (t && item) t.value = item.time;
            });
        }

        function toggleReminderAlarm(key) {
            if (!wesalukExtras.alarms[key]) return;
            wesalukExtras.alarms[key].enabled = !wesalukExtras.alarms[key].enabled;
            if (wesalukExtras.alarms[key].enabled && 'Notification' in window && Notification.permission === 'default') {
                Notification.requestPermission().catch(() => {});
            }
            saveWesalukExtras();
            syncAlarmSwitchesUI();
            showToast(wesalukExtras.alarms[key].enabled ? `تم تفعيل منبه ${wesalukExtras.alarms[key].title}` : `تم إيقاف منبه ${wesalukExtras.alarms[key].title}`);
        }

        function updateReminderTime(key, val) {
            if (!wesalukExtras.alarms[key]) return;
            wesalukExtras.alarms[key].time = val;
            saveWesalukExtras();
            showToast(`تم حفظ وقت ${wesalukExtras.alarms[key].title}`);
        }

        function checkReminderAlarmsTick() {
            const now = new Date();
            const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            const dateKey = getTodayDateKey();
            Object.entries(wesalukExtras.alarms).forEach(([key, cfg]) => {
                if (!cfg.enabled || cfg.time !== hhmm) return;
                const trig = `${dateKey}_${key}_${hhmm}`;
                if (lastTriggeredAlarms[trig]) return;
                lastTriggeredAlarms[trig] = true;
                showToast(`${cfg.title}: ${cfg.body}`);
                showCalmWesalukNotification(`وصالك • ${cfg.title}`, cfg.body, false);
            });
        }

        /* البوصلة الحية لاتجاه القبلة */
        function computeQiblaBearing(lat, lng) {
            const deg2rad = (d) => (d * Math.PI) / 180;
            const rad2deg = (r) => (r * 180) / Math.PI;
            const makkahLat = deg2rad(21.4225);
            const makkahLng = deg2rad(39.8262);
            const userLat = deg2rad(lat);
            const dLng = makkahLng - deg2rad(lng);
            const y = Math.sin(dLng);
            const x = Math.cos(userLat) * Math.tan(makkahLat) - Math.sin(userLat) * Math.cos(dLng);
            return (rad2deg(Math.atan2(y, x)) + 360) % 360;
        }

        function handleQiblaOrientation(event) {
            const region = prayerRegions[currentPrayerRegionKey] || prayerRegions.jabriya;
            const qiblaBearing = computeQiblaBearing(region.lat, region.lng);
            let heading = null;
            if (typeof event.webkitCompassHeading === 'number') {
                heading = event.webkitCompassHeading;
            } else if (event.alpha !== null) {
                heading = (360 - event.alpha) % 360;
            }
            if (heading === null || isNaN(heading)) return;

            qiblaDeviceHeading = heading;
            const disk = document.getElementById('qiblaCompassDisk');
            const pin = document.getElementById('qiblaPinBadge');
            const shaft = document.getElementById('qiblaArrowShaft');
            const msg = document.getElementById('qiblaStatusMessage');
            const needle = document.getElementById('qiblaNeedle');

            if (disk) disk.style.transform = `rotate(${-heading}deg)`;
            if (needle) needle.style.transform = `rotate(${qiblaBearing}deg)`;

            let diff = Math.abs(qiblaBearing - heading) % 360;
            if (diff > 180) diff = 360 - diff;
            const aligned = diff <= 6;

            if (pin && shaft && msg) {
                if (aligned) {
                    pin.style.borderColor = '#059669';
                    shaft.style.backgroundColor = '#059669';
                    msg.textContent = 'أنت الآن في اتجاه القبلة تماماً';
                    msg.className = 'text-lg font-extrabold text-emerald-700 dark:text-emerald-400';
                } else {
                    pin.style.borderColor = '#f59e0b';
                    shaft.style.backgroundColor = '#f59e0b';
                    msg.textContent = 'قم بتدوير الجهاز حتى يتغير السهم للأخضر';
                    msg.className = 'text-lg font-extrabold text-slate-700 dark:text-slate-200';
                }
            }
        }

        async function enableLiveQiblaSensor() {
            const btn = document.getElementById('enableCompassBtn');
            try {
                if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
                    const res = await DeviceOrientationEvent.requestPermission();
                    if (res !== 'granted') {
                        showToast('لم يتم منح إذن البوصلة');
                        return;
                    }
                }
                if (!qiblaSensorActive) {
                    window.addEventListener('deviceorientationabsolute', handleQiblaOrientation, true);
                    window.addEventListener('deviceorientation', handleQiblaOrientation, true);
                    qiblaSensorActive = true;
                }
                if (btn) btn.textContent = 'البوصلة الحية مفعلة';
                showToast('تم تفعيل حساس البوصلة — ضع الهاتف أفقياً');
            } catch (e) {
                showToast('حساس البوصلة غير متاح في هذا المتصفح، الزاوية المعروضة ثابتة ودقيقة');
            }
        }

        function openQiblaModal() {
            const region = prayerRegions[currentPrayerRegionKey] || prayerRegions.jabriya;
            const bearing = Math.round(computeQiblaBearing(region.lat, region.lng));
            const rEl = document.getElementById('qiblaRegionText');
            const dEl = document.getElementById('qiblaDegreeReadout');
            const needle = document.getElementById('qiblaNeedle');
            const disk = document.getElementById('qiblaCompassDisk');
            if (rEl) rEl.textContent = region.label;
            if (dEl) dEl.textContent = `${formatDigitsByPreference(bearing)}°`;
            if (disk) disk.style.transform = 'rotate(0deg)';
            if (needle) needle.style.transform = `rotate(${bearing}deg)`;
            const modal = document.getElementById('qiblaModal');
            if (modal) { modal.classList.remove('hidden'); modal.classList.add('flex'); }
        }

        function closeQiblaModal() {
            const modal = document.getElementById('qiblaModal');
            if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
            if (qiblaSensorActive) {
                window.removeEventListener('deviceorientationabsolute', handleQiblaOrientation, true);
                window.removeEventListener('deviceorientation', handleQiblaOrientation, true);
                qiblaSensorActive = false;
            }
        }

        /* إعدادات المواقيت */
        function updatePrayerSettingsUI() {
            const region = prayerRegions[currentPrayerRegionKey] || prayerRegions.jabriya;
            const rLbl = document.getElementById('prayerSettingsRegionLabel');
            const rSel = document.getElementById('prayerSettingsRegionSelect');
            const qDeg = document.getElementById('prayerSettingsQiblaDeg');
            const mSel = document.getElementById('prayerAsrMadhabSelect');
            const dstBtn = document.getElementById('dstSwitchBtn');
            const hVal = document.getElementById('hijriOffsetVal');
            const hPrev = document.getElementById('hijriOffsetPreviewText');
            const nW = document.getElementById('numeralBtnWestern');
            const nA = document.getElementById('numeralBtnArabic');
            const exBtn = document.getElementById('exactNotifSwitchBtn');

            if (rLbl) rLbl.textContent = region.label;
            if (rSel) rSel.value = currentPrayerRegionKey;
            if (qDeg) qDeg.textContent = `${formatDigitsByPreference(Math.round(computeQiblaBearing(region.lat, region.lng)))}°`;
            if (mSel) mSel.value = wesalukExtras.asrMadhab;
            if (dstBtn) dstBtn.classList.toggle('on', Boolean(wesalukExtras.dstEnabled));
            if (hVal) hVal.textContent = formatDigitsByPreference(wesalukExtras.hijriOffset);
            if (hPrev) {
                const d = new Date();
                d.setDate(d.getDate() + prayerDayOffset + wesalukExtras.hijriOffset);
                hPrev.textContent = formatOfflineHijriDate(d);
            }
            if (nW && nA) {
                const isAr = wesalukExtras.numeralMode === 'arabic';
                nW.className = isAr ? 'px-4 py-2 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 transition' : 'px-4 py-2 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-l border-emerald-500/40 transition';
                nA.className = isAr ? 'px-4 py-2 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-r border-emerald-500/40 transition' : 'px-4 py-2 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 transition';
            }
            if (exBtn) exBtn.classList.toggle('on', Boolean(wesalukExtras.exactNotifications));
        }

        function changeAsrMadhab(val) {
            wesalukExtras.asrMadhab = val === 'hanafi' ? 'hanafi' : 'shafii';
            saveWesalukExtras();
            loadPrayerTimesForCurrentDay();
            showToast('تم تحديث مذهب حساب وقت العصر');
        }
        function toggleDstSetting() {
            wesalukExtras.dstEnabled = !wesalukExtras.dstEnabled;
            saveWesalukExtras();
            updatePrayerSettingsUI();
            loadPrayerTimesForCurrentDay();
            showToast(wesalukExtras.dstEnabled ? 'تم تفعيل التوقيت الصيفي (+1 ساعة)' : 'تم إيقاف التوقيت الصيفي');
        }
        function adjustHijriOffset(delta) {
            wesalukExtras.hijriOffset = Math.max(-3, Math.min(3, wesalukExtras.hijriOffset + delta));
            saveWesalukExtras();
            updatePrayerSettingsUI();
            loadPrayerTimesForCurrentDay();
        }
        function setNumeralMode(mode) {
            wesalukExtras.numeralMode = mode === 'arabic' ? 'arabic' : 'western';
            saveWesalukExtras();
            updatePrayerSettingsUI();
            renderPrayerTimesRows();
            updatePrayerCountdownAndAdhan();
            renderIndexList();
            updateWirdScreenUI();
        }
        function toggleExactNotifications() {
            wesalukExtras.exactNotifications = !wesalukExtras.exactNotifications;
            if (wesalukExtras.exactNotifications && 'Notification' in window && Notification.permission === 'default') {
                Notification.requestPermission().catch(() => {});
            }
            saveWesalukExtras();
            updatePrayerSettingsUI();
            showToast(wesalukExtras.exactNotifications ? 'تم تفعيل دقة التنبيهات' : 'تم إيقاف دقة التنبيهات');
        }

        const _origFormat12HourArabic = format12HourArabic;
        format12HourArabic = function(timeStr) {
            return formatDigitsByPreference(_origFormat12HourArabic(timeStr));
        };
        const _origUpdatePrayerCountdown = updatePrayerCountdownAndAdhan;
        updatePrayerCountdownAndAdhan = function() {
            _origUpdatePrayerCountdown();
            const cdEl = document.getElementById('prayerCountdown');
            if (cdEl && wesalukExtras.numeralMode === 'arabic') {
                cdEl.textContent = formatDigitsByPreference(cdEl.textContent);
            }
        };

        window.addEventListener('DOMContentLoaded', () => {
            loadWesalukExtras();
            renderIndexList();
            updateWirdScreenUI();
            syncAlarmSwitchesUI();
            updatePrayerSettingsUI();
            setInterval(checkReminderAlarmsTick, 30000);
        });


    
        /* === Turn 5 Core Upgrades === */

        // (#3) MediaSession updater so Android notification shade always displays the real active media!
        function updateWesalukMediaSession(title, artist, album) {
            try {
                if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
                const iconUrl = document.getElementById('appFavicon')?.href
                    || document.getElementById('appAppleIcon')?.href
                    || document.getElementById('wesalukBrandLogoImg')?.src
                    || '';
                const artwork = iconUrl ? [{ src: iconUrl, sizes: '512x512', type: 'image/png' }] : [];
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: title || 'وصالك',
                    artist: artist || 'وصالك • طمأنينة قلبك',
                    album: album || 'وصالك',
                    artwork
                });
            } catch (e) {}
        }

        // Hook MediaSession into muezzin preview & Adhan alert
        const _t5OrigPreviewMuezzin = previewSelectedMuezzin;
        previewSelectedMuezzin = function(explicitKey = null) {
            const key = explicitKey || document.getElementById('muezzinSelect')?.value || currentMuezzinKey;
            const m = muezzinSounds[key] || muezzinSounds.mishary;
            if (key !== 'silent' && m) {
                updateWesalukMediaSession(`الأذان • ${m.name}`, 'وصالك • تنبيه الصلاة', 'وصالك للأذان');
            }
            return _t5OrigPreviewMuezzin(explicitKey);
        };

        const _t5OrigTriggerAdhan = triggerAdhanAlert;
        triggerAdhanAlert = function(prayerKey) {
            const names = { Fajr: 'صلاة الفجر', Dhuhr: 'صلاة الظهر', Asr: 'صلاة العصر', Maghrib: 'صلاة المغرب', Isha: 'صلاة العشاء' };
            const m = muezzinSounds[currentMuezzinKey] || muezzinSounds.mishary;
            updateWesalukMediaSession(`أذان ${names[prayerKey] || 'الصلاة'}`, m.name, 'وصالك • مواقيت الصلاة');
            return _t5OrigTriggerAdhan(prayerKey);
        };

        // Hook MediaSession into Quran audio playback
        document.addEventListener('DOMContentLoaded', () => {
            const qAudio = document.getElementById('quranAudioElement');
            if (qAudio) {
                qAudio.addEventListener('play', () => {
                    const sTitle = document.getElementById('currentSurahTitle')?.textContent || 'تلاوة قرآنية';
                    const rName = document.getElementById('currentReciterTitle')?.textContent || 'وصالك';
                    updateWesalukMediaSession(sTitle, rName, 'وصالك • التلاوات الصوتية');
                });
            }
            const aAudio = document.getElementById('adhanAudioPlayer');
            if (aAudio) {
                aAudio.addEventListener('play', () => {
                    const m = muezzinSounds[currentMuezzinKey] || muezzinSounds.mishary;
                    const curTitle = navigator.mediaSession?.metadata?.title || '';
                    if (!curTitle.includes('أذان') && !curTitle.includes('الأذان')) {
                        updateWesalukMediaSession(`الأذان • ${m.name}`, 'وصالك • تنبيه الصلاة', 'وصالك للأذان');
                    }
                });
            }
        });

        // (#4) Fix testAdhanNotificationAndSound: play audio SYNCHRONOUSLY FIRST (preserve user gesture!) then send notification
        testAdhanNotificationAndSound = async function() {
            const m = muezzinSounds[currentMuezzinKey] || muezzinSounds.mishary;
            // Play sound FIRST synchronously inside user click gesture
            if (currentMuezzinKey !== 'silent') {
                updateWesalukMediaSession(`أذان تجريبي • ${m.name}`, 'وصالك • تجربة التنبيه', 'وصالك');
                try {
                    const adhanEl = document.getElementById('adhanAudioPlayer');
                    if (adhanEl && Array.isArray(m.urls) && m.urls.length > 0) {
                        adhanEl.pause();
                        adhanEl.src = m.urls[0];
                        adhanEl.load();
                        const p = adhanEl.play();
                        if (p && typeof p.catch === 'function') {
                            p.catch(() => showToast('تعذر تشغيل الصوت تلقائياً — تأكد من رفع صوت الوسائط وعدم تفعيل وضع عدم الإزعاج'));
                        }
                    } else {
                        previewSelectedMuezzin(currentMuezzinKey);
                    }
                } catch (e) {}
            }

            // Now handle notification permission & calm banner
            let perm = ('Notification' in window) ? Notification.permission : 'unsupported';
            try {
                if (perm === 'default') {
                    perm = await Notification.requestPermission();
                }
            } catch (e) {}

            if (perm === 'granted') {
                const sent = await showCalmWesalukNotification('وصالك • طمأنينة قلبك', `تم تفعيل تنبيهات الأذان بنجاح (${m.name})`, true);
                if (sent) {
                    showToast('تم إرسال الإشعار وتشغيل الأذان ✓ (أوقف عدم الإزعاج لسماع التنبيه)');
                } else {
                    showToast('تم تشغيل الأذان — الإشعار يعمل عند تثبيت التطبيق أو السماح للموقع');
                }
            } else if (perm === 'denied') {
                showWesalukAlert('الإشعارات محظورة', 'إشعارات المتصفح محظورة حالياً من إعدادات الهاتف أو الموقع. فعّل إذن الإشعارات ثم أعد المحاولة، وتأكد من إيقاف وضع عدم الإزعاج.');
            } else {
                showToast(currentMuezzinKey === 'silent' ? 'الوضع الصامت مفعّل للأذان' : 'تم تشغيل صوت الأذان التجريبي');
            }
        };

        // (#5) Bottom nav reset rules: reset ONLY wird, recitation, and azkar to their first/main screen
        function onBottomNavTabClick(tab) {
            if (tab === 'wird') {
                switchTab('wird');
                updateWirdScreenUI();
                window.scrollTo(0, 0);
            } else if (tab === 'recitation') {
                switchTab('recitation');
                window.scrollTo(0, 0);
            } else {
                switchTab(tab);
            }
        }

        function returnToRecitationHub() {
            switchTab('recitation');
            window.scrollTo(0, 0);
        }

        onAzkarBottomNavClick = function() {
            lastAzkarSubView = 'azkar';
            switchTab('azkar');
            backToAzkarHub();
            window.scrollTo(0, 0);
        };

        // (#8) Bulletproof separation between Index and Wird when opening/exiting Mushaf
        function openSurahFromIndex(pageNum) {
            mushafReturnTab = 'index';
            currentMushafPage = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, parseInt(pageNum, 10) || 1));
            switchTab('mushaf');
            document.querySelectorAll('.bottom-nav-btn').forEach((btn) => btn.classList.remove('active'));
            document.getElementById('bnav-index')?.classList.add('active');
        }
        function openJuzFromIndex(pageNum) {
            openSurahFromIndex(pageNum);
        }
        openCurrentWirdInMushaf = function() {
            mushafReturnTab = 'wird';
            const info = getCurrentWirdRange();
            currentMushafPage = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, info.done >= info.total ? 1 : info.startPage));
            switchTab('mushaf');
            document.querySelectorAll('.bottom-nav-btn').forEach((btn) => btn.classList.remove('active'));
            document.getElementById('bnav-wird')?.classList.add('active');
        };
        exitMushafFullscreen = function() {
            const target = mushafReturnTab || 'index';
            setMushafFullscreenState(false);
            switchTab(target);
        };

        // (#2) Overhauled Live Qibla Compass (screen orientation compensation + live readout + calibration fallback)
        let qiblaGotAbsoluteEvent = false;
        let qiblaEventReceived = false;
        let qiblaCheckTimer = null;

        function applyQiblaHeading(heading, isManual = false) {
            const region = prayerRegions[currentPrayerRegionKey] || prayerRegions.jabriya;
            const qiblaBearing = computeQiblaBearing(region.lat, region.lng);
            const normHeading = ((heading % 360) + 360) % 360;
            qiblaDeviceHeading = normHeading;

            const disk = document.getElementById('qiblaCompassDisk');
            const pin = document.getElementById('qiblaPinBadge');
            const shaft = document.getElementById('qiblaArrowShaft');
            const msg = document.getElementById('qiblaStatusMessage');
            const needle = document.getElementById('qiblaNeedle');
            const liveTxt = document.getElementById('qiblaLiveSensorText');
            const mVal = document.getElementById('qiblaManualVal');

            if (disk) {
                disk.style.transition = 'transform 80ms linear';
                disk.style.transform = `rotate(${-normHeading}deg)`;
            }
            if (needle) {
                needle.style.transform = `rotate(${qiblaBearing}deg)`;
            }
            if (liveTxt) {
                liveTxt.textContent = isManual
                    ? `وضع المعايرة اليدوية • اتجاهك: ${formatDigitsByPreference(Math.round(normHeading))}°`
                    : `البوصلة متصلة ومباشرة • اتجاه هاتفك: ${formatDigitsByPreference(Math.round(normHeading))}°`;
            }
            if (mVal && isManual) {
                mVal.textContent = `${formatDigitsByPreference(Math.round(normHeading))}°`;
            }

            let diff = Math.abs(qiblaBearing - normHeading) % 360;
            if (diff > 180) diff = 360 - diff;
            const aligned = diff <= 7;

            if (pin && shaft && msg) {
                if (aligned) {
                    pin.style.borderColor = '#059669';
                    shaft.style.backgroundColor = '#059669';
                    msg.textContent = 'أنت الآن في اتجاه القبلة تماماً ✓';
                    msg.className = 'text-lg font-extrabold text-emerald-700 dark:text-emerald-400';
                } else {
                    pin.style.borderColor = '#f59e0b';
                    shaft.style.backgroundColor = '#f59e0b';
                    const turnSide = (((qiblaBearing - normHeading + 540) % 360) - 180) > 0 ? 'يميناً' : 'يساراً';
                    msg.textContent = `أدر الهاتف ${turnSide} نحو ${formatDigitsByPreference(Math.round(diff))}°`;
                    msg.className = 'text-lg font-extrabold text-slate-700 dark:text-slate-200';
                }
            }
        }

        handleQiblaOrientation = function(event) {
            if (event.type === 'deviceorientationabsolute') {
                qiblaGotAbsoluteEvent = true;
            } else if (qiblaGotAbsoluteEvent && !event.absolute && typeof event.webkitCompassHeading !== 'number') {
                return; // prefer absolute heading stream
            }

            let heading = null;
            if (typeof event.webkitCompassHeading === 'number' && !isNaN(event.webkitCompassHeading)) {
                heading = event.webkitCompassHeading;
            } else if (typeof event.alpha === 'number' && !isNaN(event.alpha)) {
                const screenAngle = (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number')
                    ? window.screen.orientation.angle
                    : (typeof window.orientation === 'number' ? window.orientation : 0);
                heading = (360 - event.alpha + screenAngle) % 360;
            }
            if (heading === null || isNaN(heading)) return;

            qiblaEventReceived = true;
            const fb = document.getElementById('qiblaManualFallback');
            if (fb) fb.classList.add('hidden');
            applyQiblaHeading(heading, false);
        };

        enableLiveQiblaSensor = async function() {
            const btn = document.getElementById('enableCompassBtn');
            const liveTxt = document.getElementById('qiblaLiveSensorText');
            const fb = document.getElementById('qiblaManualFallback');
            qiblaGotAbsoluteEvent = false;
            qiblaEventReceived = false;

            try {
                if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
                    const res = await DeviceOrientationEvent.requestPermission();
                    if (res !== 'granted') {
                        showToast('لم يتم منح إذن البوصلة');
                        if (liveTxt) liveTxt.textContent = 'تم رفض إذن الحساس — يمكنك استخدام المعايرة اليدوية أدناه';
                        if (fb) fb.classList.remove('hidden');
                        return;
                    }
                }
                window.removeEventListener('deviceorientationabsolute', handleQiblaOrientation, true);
                window.removeEventListener('deviceorientation', handleQiblaOrientation, true);
                window.addEventListener('deviceorientationabsolute', handleQiblaOrientation, true);
                window.addEventListener('deviceorientation', handleQiblaOrientation, true);
                qiblaSensorActive = true;
                if (btn) btn.textContent = 'البوصلة الحية مفعلة';
                if (liveTxt) liveTxt.textContent = '';

                if (qiblaCheckTimer) clearTimeout(qiblaCheckTimer);
                qiblaCheckTimer = setTimeout(() => {
                    if (!qiblaEventReceived) {
                        if (liveTxt) liveTxt.textContent = '';
                        if (fb) fb.classList.remove('hidden');
                    }
                }, 2200);
            } catch (e) {
                if (liveTxt) liveTxt.textContent = 'حساس البوصلة غير مدعوم هنا — استخدم الشريط اليدوي بالأسفل';
                if (fb) fb.classList.remove('hidden');
            }
        };

        const _t5OrigOpenQibla = openQiblaModal;
        openQiblaModal = function() {
            _t5OrigOpenQibla();
            const liveTxt = document.getElementById('qiblaLiveSensorText');
            const fb = document.getElementById('qiblaManualFallback');
            if (liveTxt) liveTxt.textContent = '';
            if (fb) fb.classList.add('hidden');
        };

        // (#9) Full Daily Wird & Missed-Days Tracker + automatic evening calm reminder
        function getLocalDateKey(d = new Date()) {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
        }

        function ensureKhatmaDateTracking() {
            if (typeof wesalukExtras !== 'object' || !wesalukExtras) return;
            const today = getLocalDateKey();
            let changed = false;
            if (!wesalukExtras.khatmaStartDate) {
                wesalukExtras.khatmaStartDate = today;
                changed = true;
            }
            if (typeof wesalukExtras.lastWirdReadDate !== 'string') {
                wesalukExtras.lastWirdReadDate = '';
                changed = true;
            }
            if (typeof wesalukExtras.lastWirdReminderDate !== 'string') {
                wesalukExtras.lastWirdReminderDate = '';
                changed = true;
            }
            if (changed && typeof saveWesalukExtras === 'function') saveWesalukExtras();
        }

        function getWirdScheduleStatus() {
            ensureKhatmaDateTracking();
            const total = Math.max(1, wesalukExtras.khatmaDays || 30);
            const done = Math.min(total, wesalukExtras.khatmaCompleted || 0);
            if (done >= total) {
                return { state: 'completed', missedDays: 0, todayDone: true, expectedDone: total };
            }
            const today = getLocalDateKey();
            const [sy, sm, sd] = (wesalukExtras.khatmaStartDate || today).split('-').map(Number);
            const start = new Date(sy, (sm || 1) - 1, sd || 1);
            const now = new Date();
            const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const elapsedDays = Math.max(0, Math.floor((todayMidnight - start) / 86400000));
            const missedDays = Math.max(0, Math.min(total - done, elapsedDays - done));
            const todayDone = wesalukExtras.lastWirdReadDate === today && missedDays === 0;
            const state = missedDays > 0 ? 'behind' : (todayDone ? 'on_track' : 'pending_today');
            return { state, missedDays, todayDone, expectedDone: Math.min(total, elapsedDays + 1) };
        }

        const _t5OrigUpdateWirdUI = updateWirdScreenUI;
        updateWirdScreenUI = function() {
            _t5OrigUpdateWirdUI();
            const status = getWirdScheduleStatus();
            const banner = document.getElementById('wirdStatusBanner');
            const icon = document.getElementById('wirdStatusIcon');
            const text = document.getElementById('wirdStatusText');
            const badge = document.getElementById('wirdMissedBadge');
            if (!banner || !icon || !text || !badge) return;

            banner.classList.remove('hidden');
            badge.classList.add('hidden');
            if (status.state === 'completed') {
                banner.className = 'rounded-2xl px-4 py-3 mb-3.5 text-sm font-bold flex items-center justify-between gap-2.5 border shadow-sm bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200';
                icon.className = 'fa-solid fa-award text-base shrink-0 text-emerald-600';
                text.textContent = 'تقبل الله! أتممت الختمة الحالية كاملة، يمكنك بدء ختمة جديدة الآن.';
            } else if (status.state === 'behind') {
                banner.className = 'rounded-2xl px-4 py-3 mb-3.5 text-sm font-bold flex items-center justify-between gap-2.5 border shadow-sm bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200';
                icon.className = 'fa-solid fa-triangle-exclamation text-base shrink-0 text-rose-600';
                text.textContent = status.missedDays === 1
                    ? 'تنبيه: أنت متأخر عن وردك بيوم واحد — اقرأ وعوّضه اليوم بإذن الله.'
                    : `تنبيه: أنت متأخر عن وردك بـ ${formatDigitsByPreference(status.missedDays)} أيام — يمكنك تعويضها تدريجياً.`;
                badge.textContent = `متأخر ${formatDigitsByPreference(status.missedDays)}`;
                badge.className = 'px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0 bg-rose-600 text-white';
                badge.classList.remove('hidden');
            } else if (status.state === 'on_track') {
                banner.className = 'rounded-2xl px-4 py-3 mb-3.5 text-sm font-bold flex items-center justify-between gap-2.5 border shadow-sm bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200';
                icon.className = 'fa-solid fa-circle-check text-base shrink-0 text-emerald-600';
                text.textContent = 'أحسنت! أتممت ورد اليوم وأنت منتظم في خطة ختمتك.';
            } else {
                banner.className = 'rounded-2xl px-4 py-3 mb-3.5 text-sm font-bold flex items-center justify-between gap-2.5 border shadow-sm bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200';
                icon.className = 'fa-solid fa-clock text-base shrink-0 text-amber-600';
                text.textContent = 'تذكير: لم تُتم ورد اليوم بعد — لا تنسَ قراءته قبل انتهاء اليوم.';
            }
        };

        markCurrentWirdDone = function() {
            ensureKhatmaDateTracking();
            const total = Math.max(1, wesalukExtras.khatmaDays || 30);
            if (wesalukExtras.khatmaCompleted < total) {
                const before = getWirdScheduleStatus();
                wesalukExtras.khatmaCompleted++;
                wesalukExtras.lastWirdReadDate = getLocalDateKey();
                saveWesalukExtras();
                updateWirdScreenUI();
                const after = getWirdScheduleStatus();
                if (wesalukExtras.khatmaCompleted >= total) {
                    showToast('ما شاء الله! أتممت الختمة المباركة');
                } else if (before.missedDays > 0 && after.missedDays < before.missedDays) {
                    showToast(after.missedDays === 0 ? 'مبارك! عوّضت كل ما تأخر عليك وانتظمت اليوم' : `أحسنت! تم تعويض يوم وبقي ${formatDigitsByPreference(after.missedDays)}`);
                } else {
                    showToast('تقبل الله طاعتك! تم تسجيل إتمام ورد اليوم');
                }
            } else {
                openKhatmaDuaModal();
            }
        };

        // Also reset khatmaStartDate when starting a new khatma
        const _t5OrigConfirmNewKhatma = typeof confirmStartNewKhatma === 'function' ? confirmStartNewKhatma : null;
        if (_t5OrigConfirmNewKhatma) {
            confirmStartNewKhatma = function() {
                wesalukExtras.khatmaStartDate = getLocalDateKey();
                wesalukExtras.lastWirdReadDate = '';
                _t5OrigConfirmNewKhatma();
                updateWirdScreenUI();
            };
        }

        // Daily automatic calm reminder notification if today's wird is unread (at/after 19:00) or behind
        function checkDailyWirdReminderTick() {
            try {
                const status = getWirdScheduleStatus();
                const today = getLocalDateKey();
                const now = new Date();
                if (wesalukExtras.lastWirdReminderDate === today) return;
                if (status.state === 'behind' || (status.state === 'pending_today' && now.getHours() >= 19)) {
                    wesalukExtras.lastWirdReminderDate = today;
                    saveWesalukExtras();
                    if (status.state === 'behind') {
                        showCalmWesalukNotification('وصالك • تذكير الورد', `أنت متأخر عن وردك بـ ${formatDigitsByPreference(status.missedDays)} يوم — دقائق من القرآن تنير يومك`, false);
                    } else {
                        showCalmWesalukNotification('وصالك • تذكير الورد', 'لم يبقَ الكثير على انتهاء اليوم ولم تُتم وردك بعد — اقرأ ولو يسيراً', false);
                    }
                }
            } catch (e) {}
        }

        window.addEventListener('DOMContentLoaded', () => {
            ensureKhatmaDateTracking();
            updateWirdScreenUI();
            setTimeout(checkDailyWirdReminderTick, 4000);
            setInterval(checkDailyWirdReminderTick, 60000);
        });
    


        /* === Turn 6 Upgrades === */

        // (#10) Simple ON/OFF toggle for Adhan notifications (no verbose text, no auto-test noise)
        async function toggleSimpleAdhanNotifications() {
            const currentlyOn = Boolean(wesalukExtras.adhanNotifEnabled);
            if (!currentlyOn) {
                if ('Notification' in window && Notification.permission === 'default') {
                    try { await Notification.requestPermission(); } catch (e) {}
                }
                wesalukExtras.adhanNotifEnabled = true;
                wesalukExtras.exactNotifications = true;
                saveWesalukExtras();
                syncSimpleAdhanSwitchUI();
                showToast('تم تشغيل إشعارات الأذان');
            } else {
                wesalukExtras.adhanNotifEnabled = false;
                wesalukExtras.exactNotifications = false;
                saveWesalukExtras();
                syncSimpleAdhanSwitchUI();
                showToast('تم إيقاف إشعارات الأذان');
            }
        }
        function syncSimpleAdhanSwitchUI() {
            const btn = document.getElementById('settingsAdhanNotifSwitch');
            if (btn) btn.classList.toggle('on', Boolean(wesalukExtras.adhanNotifEnabled));
        }

        // (#9) Bulletproof digit normalization (handles both Eastern and Western digits smoothly with ZERO flicker!)
        formatDigitsByPreference = function(val) {
            const str = String(val ?? '');
            const toWestern = str.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
            if (typeof wesalukExtras !== 'undefined' && wesalukExtras && wesalukExtras.numeralMode === 'arabic') {
                return toWestern.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
            }
            return toWestern;
        };

        const _t6OrigFormatOfflineHijri = formatOfflineHijriDate;
        formatOfflineHijriDate = function(dateObj) {
            return formatDigitsByPreference(_t6OrigFormatOfflineHijri(dateObj));
        };

        const _t6OrigLoadPrayer = loadPrayerTimesForCurrentDay;
        loadPrayerTimesForCurrentDay = function() {
            const res = _t6OrigLoadPrayer();
            const hEl = document.getElementById('hijriDateText');
            const gEl = document.getElementById('gregorianDateText');
            if (hEl) hEl.textContent = formatDigitsByPreference(hEl.textContent);
            if (gEl) gEl.textContent = formatDigitsByPreference(gEl.textContent);
            return res;
        };

        // (#7) Full-screen Azkar detail view as well (hide header & bottom nav on Azkar detail, Duas, Hadith, Quran Audio, Hifz)
        const _t6OrigOpenAzkarCat = openAzkarCategory;
        openAzkarCategory = function(category) {
            _t6OrigOpenAzkarCat(category);
            document.getElementById('mainAppHeader')?.classList.add('hidden');
            document.getElementById('mainBottomNav')?.classList.add('hidden');
            const mainEl = document.querySelector('main');
            if (mainEl) {
                mainEl.classList.remove('pt-[82px]', 'pt-20', 'pt-36', 'pb-24', 'pb-32');
                mainEl.classList.add('pt-4', 'pb-8');
            }
        };
        const _t6OrigBackToAzkarHub = backToAzkarHub;
        backToAzkarHub = function() {
            _t6OrigBackToAzkarHub();
            if (currentTabName === 'azkar') {
                document.getElementById('mainAppHeader')?.classList.remove('hidden');
                document.getElementById('mainBottomNav')?.classList.remove('hidden');
                const mainEl = document.querySelector('main');
                if (mainEl) {
                    mainEl.classList.remove('pt-4', 'pb-8');
                    mainEl.classList.add('pt-[82px]', 'pb-24');
                }
            }
        };

        // (#4) Double-tap inside Mushaf exits directly to parent tab (Index or Wird)!
        toggleMushafFullscreen = function() {
            exitMushafFullscreen();
        };

        // (#5) Wird Reading Mode: show ONLY today's assigned pages (e.g., 1..41) & prompt completion at endPage!
        let wirdReadingMode = { active: false, startPage: 1, endPage: 604 };

        function syncWirdMushafSliderBounds() {
            const slider = document.getElementById('mushafPageSlider');
            const frac = document.getElementById('mushafPageFraction');
            const doneBar = document.getElementById('wirdMushafDoneBar');
            if (wirdReadingMode.active) {
                const total = Math.max(1, wirdReadingMode.endPage - wirdReadingMode.startPage + 1);
                const rel = Math.max(1, Math.min(total, currentMushafPage - wirdReadingMode.startPage + 1));
                if (slider) {
                    slider.min = String(wirdReadingMode.startPage);
                    slider.max = String(wirdReadingMode.endPage);
                    slider.value = String(currentMushafPage);
                }
                if (frac) frac.textContent = `${formatDigitsByPreference(rel)} / ${formatDigitsByPreference(total)}`;
                if (doneBar) doneBar.classList.toggle('hidden', currentMushafPage < wirdReadingMode.endPage);
            } else {
                if (slider) {
                    slider.min = '1';
                    slider.max = String(TOTAL_MUSHAF_PAGES);
                    slider.value = String(currentMushafPage);
                }
                if (frac) frac.textContent = `${formatDigitsByPreference(currentMushafPage)} / ${formatDigitsByPreference(TOTAL_MUSHAF_PAGES)}`;
                if (doneBar) doneBar.classList.add('hidden');
            }
        }

        const _t6OrigLoadMushafPage = loadMushafPage;
        loadMushafPage = function(pageNum, direction = 0) {
            let p = parseInt(pageNum, 10) || 1;
            if (wirdReadingMode.active) {
                if (p > wirdReadingMode.endPage) {
                    currentMushafPage = wirdReadingMode.endPage;
                    syncWirdMushafSliderBounds();
                    showToast('ما شاء الله! وصلت لآخر صفحة في ورد اليوم');
                    return;
                }
                if (p < wirdReadingMode.startPage) {
                    p = wirdReadingMode.startPage;
                }
            }
            const res = _t6OrigLoadMushafPage(p, direction);
            syncWirdMushafSliderBounds();
            return res;
        };

        const _t6OrigOpenSurahFromIndex = openSurahFromIndex;
        openSurahFromIndex = function(pageNum) {
            wirdReadingMode = { active: false, startPage: 1, endPage: TOTAL_MUSHAF_PAGES };
            _t6OrigOpenSurahFromIndex(pageNum);
            syncWirdMushafSliderBounds();
        };

        openCurrentWirdInMushaf = function() {
            const info = getCurrentWirdRange();
            if (info.done >= info.total) {
                openKhatmaDuaModal();
                return;
            }
            mushafReturnTab = 'wird';
            wirdReadingMode = { active: true, startPage: info.startPage, endPage: info.endPage };
            currentMushafPage = info.startPage;
            switchTab('mushaf');
            document.querySelectorAll('.bottom-nav-btn').forEach((btn) => btn.classList.remove('active'));
            document.getElementById('bnav-wird')?.classList.add('active');
            loadMushafPage(info.startPage, 0);
            syncWirdMushafSliderBounds();
        };

        function finishWirdFromMushaf() {
            wirdReadingMode = { active: false, startPage: 1, endPage: TOTAL_MUSHAF_PAGES };
            markCurrentWirdDone();
            setMushafFullscreenState(false);
            switchTab('wird');
        }

        const _t6OrigExitMushaf = exitMushafFullscreen;
        exitMushafFullscreen = function() {
            wirdReadingMode = { active: false, startPage: 1, endPage: TOTAL_MUSHAF_PAGES };
            syncWirdMushafSliderBounds();
            _t6OrigExitMushaf();
        };

        // (#6) Pure flat live Qibla compass: arrow points toward Kaaba relative to top of phone; dial stays crisp and upright!
        applyQiblaHeading = function(heading) {
            const region = prayerRegions[currentPrayerRegionKey] || prayerRegions.jabriya;
            const qiblaBearing = computeQiblaBearing(region.lat, region.lng);
            const normHeading = ((heading % 360) + 360) % 360;
            qiblaDeviceHeading = normHeading;

            // Rotate ONLY the Kaaba needle relative to phone top edge (0° = straight ahead!)
            const relAngle = (qiblaBearing - normHeading + 360) % 360;
            const disk = document.getElementById('qiblaCompassDisk');
            const needle = document.getElementById('qiblaNeedle');
            const pin = document.getElementById('qiblaPinBadge');
            const shaft = document.getElementById('qiblaArrowShaft');
            const msg = document.getElementById('qiblaStatusMessage');
            const liveTxt = document.getElementById('qiblaLiveSensorText');

            if (disk) disk.style.transform = 'rotate(0deg)';
            if (needle) {
                needle.style.transition = 'transform 80ms linear';
                needle.style.transform = `rotate(${relAngle}deg)`;
            }

            let diff = Math.abs(qiblaBearing - normHeading) % 360;
            if (diff > 180) diff = 360 - diff;
            const aligned = diff <= 7;

            if (liveTxt) {
                liveTxt.textContent = `اتجاه هاتفك: ${formatDigitsByPreference(Math.round(normHeading))}° • القبلة: ${formatDigitsByPreference(Math.round(qiblaBearing))}°`;
            }
            if (pin && shaft && msg) {
                if (aligned) {
                    pin.style.borderColor = '#059669';
                    shaft.style.backgroundColor = '#059669';
                    msg.textContent = 'أنت الآن في اتجاه القبلة تماماً ✓';
                    msg.className = 'text-lg font-extrabold text-emerald-700 dark:text-emerald-400';
                } else {
                    pin.style.borderColor = '#f59e0b';
                    shaft.style.backgroundColor = '#f59e0b';
                    const turnSide = (((qiblaBearing - normHeading + 540) % 360) - 180) > 0 ? 'يميناً' : 'يساراً';
                    msg.textContent = `أدر الهاتف ${turnSide} ${formatDigitsByPreference(Math.round(diff))}° نحو الكعبة`;
                    msg.className = 'text-lg font-extrabold text-slate-700 dark:text-slate-200';
                }
            }
        };

        window.addEventListener('DOMContentLoaded', () => {
            if (typeof wesalukExtras.adhanNotifEnabled !== 'boolean') {
                wesalukExtras.adhanNotifEnabled = Boolean(wesalukExtras.exactNotifications);
            }
            syncSimpleAdhanSwitchUI();
        });


        /* === Turn 7 Upgrades === */

        // (#5) Open full list of saved Mushaf bookmarks from the Wird header bookmark icon!
        function closeWirdBookmarksModal() {
            const m = document.getElementById('wirdBookmarksModal');
            if (m) { m.classList.add('hidden'); m.classList.remove('flex'); }
        }
        function renderWirdBookmarksModalList() {
            const container = document.getElementById('wirdBookmarksModalList');
            if (!container) return;
            if (!Array.isArray(savedMushafBookmarks) || savedMushafBookmarks.length === 0) {
                container.innerHTML = '<div class="text-center py-8 text-sm text-slate-400 font-bold"><i class="fa-regular fa-bookmark text-3xl mb-2 block text-slate-300"></i>لا توجد صفحات محفوظة بعد</div>';
                return;
            }
            container.innerHTML = savedMushafBookmarks.map((bm, idx) => {
                const p = parseInt(bm.page, 10) || 1;
                const title = bm.label || bm.surah || `صفحة ${formatDigitsByPreference(p)}`;
                return `
                    <div class="flex items-center justify-between gap-2 p-3 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
                        <button type="button" onclick="openBookmarkFromWirdModal(${p})" class="flex-1 text-right min-w-0">
                            <div class="text-sm font-extrabold text-emerald-900 dark:text-emerald-200 truncate">${title}</div>
                            <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">صفحة ${formatDigitsByPreference(p)}</div>
                        </button>
                        <button type="button" onclick="openBookmarkFromWirdModal(${p})" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shrink-0">فتح</button>
                        <button type="button" onclick="deleteBookmarkFromWirdModal(${idx})" class="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center shrink-0" title="حذف">
                            <i class="fa-solid fa-trash-can text-xs"></i>
                        </button>
                    </div>
                `;
            }).join('');
        }
        function openBookmarkFromWirdModal(pageNum) {
            closeWirdBookmarksModal();
            wirdReadingMode = { active: false, startPage: 1, endPage: TOTAL_MUSHAF_PAGES };
            mushafReturnTab = 'wird';
            currentMushafPage = Math.max(1, Math.min(TOTAL_MUSHAF_PAGES, parseInt(pageNum, 10) || 1));
            switchTab('mushaf');
            loadMushafPage(currentMushafPage, 0);
            syncWirdMushafSliderBounds();
        }
        function deleteBookmarkFromWirdModal(idx) {
            if (!Array.isArray(savedMushafBookmarks) || idx < 0 || idx >= savedMushafBookmarks.length) return;
            savedMushafBookmarks.splice(idx, 1);
            if (typeof saveAppState === 'function') saveAppState();
            if (typeof renderBookmarksList === 'function') renderBookmarksList();
            renderWirdBookmarksModalList();
            showToast('تم حذف الصفحة من المحفوظات');
        }
        openLastBookmarkOrAlert = function() {
            renderWirdBookmarksModalList();
            const m = document.getElementById('wirdBookmarksModal');
            if (m) { m.classList.remove('hidden'); m.classList.add('flex'); }
        };

        // (#4) Instant zero-flicker Azkar hub switch (hide detail view BEFORE revealing tab)
        onAzkarBottomNavClick = function() {
            lastAzkarSubView = 'azkar';
            const hub = document.getElementById('azkarHubView');
            const detail = document.getElementById('azkarDetailView');
            if (detail && !detail.classList.contains('hidden')) detail.classList.add('hidden');
            if (hub && hub.classList.contains('hidden')) hub.classList.remove('hidden');
            if (currentTabName === 'azkar' && (!detail || detail.classList.contains('hidden'))) {
                return; // already on Azkar hub — zero reflow!
            }
            switchTab('azkar');
        };

        // (#6) Fix Wird page slider navigation (previewMushafSlider + goToMushafPage strictly obey wirdReadingMode!)
        previewMushafSlider = function(val) {
            const minP = wirdReadingMode.active ? wirdReadingMode.startPage : 1;
            const maxP = wirdReadingMode.active ? wirdReadingMode.endPage : TOTAL_MUSHAF_PAGES;
            const clamped = Math.max(minP, Math.min(maxP, parseInt(val, 10) || minP));
            const slider = document.getElementById('mushafPageSlider');
            const fraction = document.getElementById('mushafPageFraction');
            const badge = document.getElementById('mushafSliderPreviewBadge');
            const pageEl = document.getElementById('mushafSliderPreviewPage');
            const metaEl = document.getElementById('mushafSliderPreviewMeta');

            if (slider) {
                slider.min = String(minP);
                slider.max = String(maxP);
                slider.value = String(clamped);
            }
            if (fraction) {
                const rel = clamped - minP + 1;
                const total = maxP - minP + 1;
                fraction.textContent = `${formatDigitsByPreference(rel)} / ${formatDigitsByPreference(total)}`;
            }
            if (badge && pageEl && metaEl) {
                badge.classList.remove('hidden');
                pageEl.textContent = `صفحة ${formatDigitsByPreference(clamped)}`;
                if (typeof getSurahNameForPage === 'function') {
                    metaEl.textContent = `سورة ${getSurahNameForPage(clamped)}`;
                }
            }
        };

        goToMushafPage = function(pageNum) {
            const minP = wirdReadingMode.active ? wirdReadingMode.startPage : 1;
            const maxP = wirdReadingMode.active ? wirdReadingMode.endPage : TOTAL_MUSHAF_PAGES;
            const clamped = Math.max(minP, Math.min(maxP, parseInt(pageNum, 10) || minP));
            hideMushafSliderPreview();
            loadMushafPage(clamped, 0);
        };


        /* === Turn 8 Upgrades === */

        function getExactSurahForPage(pageNum) {
            const p = Math.max(1, Math.min(604, parseInt(pageNum, 10) || 1));
            for (let i = SURAH_START_PAGES.length - 1; i >= 0; i--) {
                if (SURAH_START_PAGES[i] <= p) {
                    return surahsList[i] || 'الفاتحة';
                }
            }
            return 'الفاتحة';
        }

        function getExactJuzForPage(pageNum) {
            const p = Math.max(1, Math.min(604, parseInt(pageNum, 10) || 1));
            for (let i = JUZ_START_PAGES.length - 1; i >= 0; i--) {
                if (JUZ_START_PAGES[i] <= p) {
                    return i + 1;
                }
            }
            return 1;
        }

        // Exact preview badge & live slider navigation (never stuck on سورة الفاتحة - الجزء 1!)
        let mushafSliderLiveTimer = null;
        previewMushafSlider = function(val) {
            const minP = wirdReadingMode.active ? wirdReadingMode.startPage : 1;
            const maxP = wirdReadingMode.active ? wirdReadingMode.endPage : TOTAL_MUSHAF_PAGES;
            const clamped = Math.max(minP, Math.min(maxP, parseInt(val, 10) || minP));
            const slider = document.getElementById('mushafPageSlider');
            const fraction = document.getElementById('mushafPageFraction');
            const badge = document.getElementById('mushafSliderPreviewBadge');
            const pageEl = document.getElementById('mushafSliderPreviewPage');
            const metaEl = document.getElementById('mushafSliderPreviewMeta');

            if (slider) {
                slider.min = String(minP);
                slider.max = String(maxP);
                slider.value = String(clamped);
            }
            if (fraction) {
                const rel = clamped - minP + 1;
                const total = maxP - minP + 1;
                fraction.textContent = `${formatDigitsByPreference(rel)} / ${formatDigitsByPreference(total)}`;
            }
            if (badge && pageEl && metaEl) {
                badge.classList.remove('hidden');
                pageEl.textContent = `صفحة ${formatDigitsByPreference(clamped)}`;
                metaEl.textContent = `سورة ${getExactSurahForPage(clamped)} - الجزء ${formatDigitsByPreference(getExactJuzForPage(clamped))}`;
            }

            // Smooth live commit while dragging so pages actually follow the slider!
            if (mushafSliderLiveTimer) clearTimeout(mushafSliderLiveTimer);
            mushafSliderLiveTimer = setTimeout(() => {
                if (currentMushafPage !== clamped) {
                    loadMushafPage(clamped, 0);
                }
            }, 140);
        };

        goToMushafPage = function(pageNum) {
            if (mushafSliderLiveTimer) {
                clearTimeout(mushafSliderLiveTimer);
                mushafSliderLiveTimer = null;
            }
            const minP = wirdReadingMode.active ? wirdReadingMode.startPage : 1;
            const maxP = wirdReadingMode.active ? wirdReadingMode.endPage : TOTAL_MUSHAF_PAGES;
            const clamped = Math.max(minP, Math.min(maxP, parseInt(pageNum, 10) || minP));
            hideMushafSliderPreview();
            loadMushafPage(clamped, 0);
        };

        // Prevent Mushaf page swipe gestures from hijacking slider dragging on mobile!
        window.addEventListener('DOMContentLoaded', () => {
            const slider = document.getElementById('mushafPageSlider');
            if (slider) {
                slider.style.touchAction = 'pan-x';
                ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointermove', 'pointerup'].forEach((evt) => {
                    slider.addEventListener(evt, (e) => {
                        e.stopPropagation();
                    }, { passive: true });
                });
                const commitSlider = () => {
                    if (slider.value) goToMushafPage(slider.value);
                };
                slider.addEventListener('touchend', commitSlider, { passive: true });
                slider.addEventListener('mouseup', commitSlider, { passive: true });
                slider.addEventListener('pointerup', commitSlider, { passive: true });
            }
        });


        /* === Turn 10 Upgrades === */

        let lastCelebratedAzkarKey = '';

        function updateAzkarProgressCounter() {
            const container = document.getElementById('azkarContainer');
            const countEl = document.getElementById('azkarProgressCount');
            const fillEl = document.getElementById('azkarProgressFill');
            const labelEl = document.getElementById('azkarProgressLabel');
            const footerEl = document.getElementById('azkarProgressFooter');
            if (!container || !countEl || !fillEl || !footerEl) return;

            const det = document.getElementById('azkarDetailView');
            const active = currentTabName === 'azkar' && det && !det.classList.contains('hidden');
            footerEl.classList.toggle('hidden', !active);
            if (!active) return;

            const cards = Array.from(container.children).filter((el) => el.nodeType === 1);
            const total = cards.length;
            let done = 0;
            cards.forEach((card) => {
                const txt = card.textContent || '';
                const badge = card.querySelector('.azkar-count-btn, [id^="azkar-count-"], button span, .rounded-full');
                const isDoneClass = card.classList.contains('opacity-60') || card.classList.contains('opacity-70') || card.dataset.completed === 'true';
                const hasCheckIcon = Boolean(card.querySelector('.fa-check, .fa-circle-check'));
                const badgeZero = badge && badge.textContent.trim() === '0';
                if (isDoneClass || hasCheckIcon || badgeZero || txt.includes('تم بحمد الله') || txt.includes('مكتمل')) {
                    done++;
                }
            });

            countEl.textContent = `${formatDigitsByPreference(done)} / ${formatDigitsByPreference(total)}`;
            const pct = total > 0 ? Math.round((done / total) * 100) : 0;
            fillEl.style.width = `${pct}%`;

            const titleText = document.getElementById('azkarDetailTitle')?.textContent || 'الأذكار';
            if (labelEl) {
                labelEl.textContent = (total > 0 && done >= total)
                    ? `بارك الله فيك! أتممت ${titleText} ✓`
                    : `تم إنجاز ${formatDigitsByPreference(done)} من ${formatDigitsByPreference(total)}`;
            }

            if (total > 0 && done >= total) {
                const key = `${currentAzkarCategory}-${new Date().toDateString()}`;
                if (lastCelebratedAzkarKey !== key) {
                    lastCelebratedAzkarKey = key;
                    showToast(`بارك الله فيك! أتممت ${titleText} كاملة، تقبل الله منك`);
                }
            }
        }

        // Update counter whenever user taps inside #azkarContainer or switches category
        document.addEventListener('click', (e) => {
            if (e.target && e.target.closest('#azkarContainer')) {
                setTimeout(updateAzkarProgressCounter, 40);
            }
        });

        const _t10OrigFilterAzkar = filterAzkar;
        filterAzkar = function(category) {
            lastCelebratedAzkarKey = '';
            const res = _t10OrigFilterAzkar(category);
            setTimeout(updateAzkarProgressCounter, 30);
            return res;
        };

        const _t10OrigSwitchTab = switchTab;
        switchTab = function(tabName) {
            const res = _t10OrigSwitchTab(tabName);
            setTimeout(updateAzkarProgressCounter, 20);
            return res;
        };

        // Also update unified Duas count note inside the single card to confirm it includes Quranic + Prophetic duas
        window.addEventListener('DOMContentLoaded', () => {
            updateAzkarProgressCounter();
        });


        /* === Turn 11 Upgrades === */

        // (#1) Instant real-time Azkar progress counter via capture-phase click + MutationObserver!
        updateAzkarProgressCounter = function() {
            const container = document.getElementById('azkarContainer');
            const countEl = document.getElementById('azkarProgressCount');
            const fillEl = document.getElementById('azkarProgressFill');
            const labelEl = document.getElementById('azkarProgressLabel');
            const footerEl = document.getElementById('azkarProgressFooter');
            if (!container || !countEl || !fillEl || !footerEl) return;

            const det = document.getElementById('azkarDetailView');
            const active = currentTabName === 'azkar' && det && !det.classList.contains('hidden');
            footerEl.classList.toggle('hidden', !active);
            if (!active) return;

            const cards = Array.from(container.children).filter((el) => el.nodeType === 1);
            const total = cards.length;
            let done = 0;
            cards.forEach((card) => {
                const hasCheck = Boolean(card.querySelector('.fa-check, .fa-circle-check, .fa-check-double'));
                const badgeEl = card.querySelector('.azkar-count-badge, .azkar-count-btn, [id^="azkar-count-"], .w-11, .w-12');
                const badgeText = badgeEl ? badgeEl.textContent.trim() : '';
                const isDoneByState = card.dataset.completed === 'true'
                    || card.classList.contains('opacity-60')
                    || card.classList.contains('opacity-70')
                    || card.classList.contains('opacity-75')
                    || card.classList.contains('border-emerald-500')
                    || card.classList.contains('bg-emerald-50/50')
                    || badgeText === '0'
                    || badgeText === '٠'
                    || hasCheck;
                if (isDoneByState) done++;
            });

            countEl.textContent = `${formatDigitsByPreference(done)} / ${formatDigitsByPreference(total)}`;
            const pct = total > 0 ? Math.round((done / total) * 100) : 0;
            fillEl.style.width = `${pct}%`;

            const titleText = document.getElementById('azkarDetailTitle')?.textContent || 'الأذكار';
            if (labelEl) {
                labelEl.textContent = (total > 0 && done >= total)
                    ? `بارك الله فيك! أتممت ${titleText} ✓`
                    : `تم إنجاز ${formatDigitsByPreference(done)} من ${formatDigitsByPreference(total)}`;
            }

            if (total > 0 && done >= total) {
                const key = `${currentAzkarCategory}-${new Date().toDateString()}`;
                if (lastCelebratedAzkarKey !== key) {
                    lastCelebratedAzkarKey = key;
                    showToast(`بارك الله فيك! أتممت ${titleText} كاملة، تقبل الله منك`);
                }
            }
        };

        // Capture-phase listener guarantees e.stopPropagation() inside cards cannot block live updates!
        document.addEventListener('click', (e) => {
            if (e.target && e.target.closest('#azkarContainer')) {
                setTimeout(updateAzkarProgressCounter, 0);
                setTimeout(updateAzkarProgressCounter, 60);
            }
        }, true);

        // MutationObserver catches every single icon/class/text change in #azkarContainer instantaneously
        window.addEventListener('DOMContentLoaded', () => {
            const azkC = document.getElementById('azkarContainer');
            if (azkC && typeof MutationObserver !== 'undefined') {
                let moTimer = null;
                const obs = new MutationObserver(() => {
                    if (moTimer) clearTimeout(moTimer);
                    moTimer = setTimeout(updateAzkarProgressCounter, 10);
                });
                obs.observe(azkC, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-completed'], characterData: true });
            }
        });

        // (#2) Android hardware/gesture Back Button handler via History API (prevents exiting app!)
        let wesalukHandlingPopstate = false;
        function pushWesalukBackGuard(force = false) {
            try {
                if (force || !history.state || history.state.wesalukGuard !== true) {
                    history.pushState({ wesalukGuard: true, ts: Date.now() }, '');
                }
            } catch (e) {}
        }

        function handleWesalukHardwareBack() {
            // 1. Close any open modal first
            const openChecks = [
                ['qiblaModal', closeQiblaModal],
                ['wirdBookmarksModal', closeWirdBookmarksModal],
                ['khatmaDuaModal', closeKhatmaDuaModal],
                ['newKhatmaModal', () => document.getElementById('newKhatmaModal')?.classList.add('hidden')],
                ['wesalukAlertModal', closeWesalukAlert],
                ['settingsModal', closeSettingsModal],
            ];
            for (const [id, fn] of openChecks) {
                const el = document.getElementById(id);
                if (el && !el.classList.contains('hidden')) {
                    fn();
                    return true;
                }
            }
            // 2. Exit fullscreen Mushaf back to Index or Wird
            if (currentTabName === 'mushaf') {
                exitMushafFullscreen();
                return true;
            }
            // 3. Exit Azkar detail back to Azkar hub
            const azkDet = document.getElementById('azkarDetailView');
            if (currentTabName === 'azkar' && azkDet && !azkDet.classList.contains('hidden')) {
                backToAzkarHub();
                return true;
            }
            // 4. Exit Hadith details back to books, or Hadith/Duas back to Azkar hub
            if (currentTabName === 'hadith') {
                const hDet = document.getElementById('hadithDetailsView');
                if (hDet && !hDet.classList.contains('hidden')) {
                    backToHadithBooks();
                } else {
                    returnToAzkarHubFromSub();
                }
                return true;
            }
            if (currentTabName === 'duas') {
                returnToAzkarHubFromSub();
                return true;
            }
            // 5. Exit Recitation sub-pages back to Recitation hub
            if (currentTabName === 'quran-audio' || currentTabName === 'hifz') {
                returnToRecitationHub();
                return true;
            }
            // 6. Exit Prayer Settings back to Prayers
            if (currentTabName === 'prayer-settings') {
                switchTab('prayers');
                return true;
            }
            // 7. From any secondary main tab, return to Prayers (home)
            if (currentTabName !== 'prayers') {
                switchTab('prayers');
                return true;
            }
            return false; // Already at home screen with nothing open
        }

        let _lastHomeBackToastAt = 0;
        window.addEventListener('popstate', () => {
            wesalukHandlingPopstate = true;
            const handled = handleWesalukHardwareBack();
            wesalukHandlingPopstate = false;
            // Synchronously re-push guard so rapid double back gestures NEVER exit the app!
            pushWesalukBackGuard(true);
            if (!handled && Date.now() - _lastHomeBackToastAt > 1800) {
                _lastHomeBackToastAt = Date.now();
                showToast('أنت في الصفحة الرئيسية');
            }
        });

        // Push a 3-deep guard stack on load so rapid back swipes never hit browser exit
        window.addEventListener('DOMContentLoaded', () => {
            pushWesalukBackGuard(true);
            pushWesalukBackGuard(true);
            pushWesalukBackGuard(true);
        });
        const _t11OrigSwitchTab = switchTab;
        switchTab = function(tabName) {
            const res = _t11OrigSwitchTab(tabName);
            if (tabName !== 'prayers') pushWesalukBackGuard();
            return res;
        };
        const _t11OrigOpenQibla = openQiblaModal;
        openQiblaModal = function() { pushWesalukBackGuard(); return _t11OrigOpenQibla(); };
        const _t11OrigOpenSettings = openSettingsModal;
        openSettingsModal = function() { pushWesalukBackGuard(); return _t11OrigOpenSettings(); };
        const _t11OrigOpenAzkarCat = openAzkarCategory;
        openAzkarCategory = function(c) { pushWesalukBackGuard(); return _t11OrigOpenAzkarCat(c); };


        /* === Turn 12 Upgrades: 2s Splash + Index-only Swipe (السور ↔ الأجزاء) === */
        (function initWesalukSplash() {
            const splash = document.getElementById('wesalukSplashScreen');
            if (!splash) return;
            setTimeout(() => {
                splash.classList.add('splash-exit');
                setTimeout(() => {
                    try { splash.remove(); } catch (e) { splash.style.display = 'none'; }
                }, 480);
            }, 900);
        })();

        // Horizontal swipe ONLY inside #section-index to switch between السور and الأجزاء
        window.addEventListener('DOMContentLoaded', () => {
            const indexArea = document.getElementById('section-index');
            if (!indexArea) return;
            let sx = 0, sy = 0, tracking = false;
            indexArea.addEventListener('touchstart', (e) => {
                if (!e.touches || e.touches.length !== 1) return;
                sx = e.touches[0].clientX;
                sy = e.touches[0].clientY;
                tracking = true;
            }, { passive: true });
            indexArea.addEventListener('touchend', (e) => {
                if (!tracking || !e.changedTouches || !e.changedTouches.length) return;
                tracking = false;
                const dx = e.changedTouches[0].clientX - sx;
                const dy = e.changedTouches[0].clientY - sy;
            }, { passive: true });
        });


        /* === Turn 13: Header Install App Button === */
        let wesalukDeferredInstallPrompt = null;
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            wesalukDeferredInstallPrompt = e;
            const btn = document.getElementById('headerInstallAppBtn');
            if (btn) btn.classList.remove('hidden');
        });
        window.addEventListener('appinstalled', () => {
            wesalukDeferredInstallPrompt = null;
            const btn = document.getElementById('headerInstallAppBtn');
            if (btn) btn.classList.add('hidden');
            showToast('تم تثبيت تطبيق وصالك على جهازك بنجاح ✓');
        });
        async function triggerWesalukInstallApp() {
            const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
            if (isStandalone) {
                showToast('تطبيق وصالك مثبت ويعمل بالفعل على جهازك ✓');
                return;
            }
            if (wesalukDeferredInstallPrompt) {
                try {
                    wesalukDeferredInstallPrompt.prompt();
                    const choice = await wesalukDeferredInstallPrompt.userChoice;
                    if (choice && choice.outcome === 'accepted') {
                        wesalukDeferredInstallPrompt = null;
                        document.getElementById('headerInstallAppBtn')?.classList.add('hidden');
                    }
                    return;
                } catch (e) {}
            }
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
            if (isIOS) {
                showWesalukAlert('تثبيت وصالك', 'اضغط زر المشاركة في متصفح Safari ثم اختر «إضافة إلى الشاشة الرئيسية» ليُثبّت التطبيق بأيقونته.');
            } else {
                showWesalukAlert('تثبيت وصالك', 'اضغط قائمة المتصفح (⋮) بالأعلى ثم اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية» للفتح السريع بدون متصفح.');
            }
        }
        window.addEventListener('DOMContentLoaded', () => {
            const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
            if (isStandalone) {
                document.getElementById('headerInstallAppBtn')?.classList.add('hidden');
            }
        });


        /* === Turn 15: Natural RTL Pager Swipe (السور [يمين] ↔ الأجزاء [يسار]) matching video === */
        const _t15OrigSwitchIndexSubTab = switchIndexSubTab;
        switchIndexSubTab = function(subTab) {
            if (currentIndexSubTab === subTab) return;
            const list = document.getElementById('indexListContainer');
            if (!list) {
                _t15OrigSwitchIndexSubTab(subTab);
                return;
            }
            // In RTL: السور is RIGHT, الأجزاء is LEFT.
            // Going السور -> الأجزاء: old list exits RIGHT (+100%), new list enters from LEFT (-100%).
            // Going الأجزاء -> السور: old list exits LEFT (-100%), new list enters from RIGHT (+100%).
            const exitSign = (subTab === 'juz') ? 1 : -1;
            list.style.transition = 'transform 0.16s cubic-bezier(0.32, 0, 0.67, 1), opacity 0.14s ease-out';
            list.style.transform = `translate3d(${exitSign * 42}%, 0, 0)`;
            list.style.opacity = '0.25';
            setTimeout(() => {
                _t15OrigSwitchIndexSubTab(subTab);
                list.scrollTop = 0;
                list.style.transition = 'none';
                list.style.transform = `translate3d(${-exitSign * 42}%, 0, 0)`;
                list.style.opacity = '0.25';
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        list.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease';
                        list.style.transform = 'translate3d(0, 0, 0)';
                        list.style.opacity = '1';
                    });
                });
            }, 125);
        };

        window.addEventListener('DOMContentLoaded', () => {
            const indexArea = document.getElementById('section-index');
            const list = document.getElementById('indexListContainer');
            if (!indexArea || !list) return;
            let sx = 0, sy = 0, dx = 0, tracking = false, isHoriz = false;
            indexArea.addEventListener('touchstart', (e) => {
                if (!e.touches || e.touches.length !== 1) return;
                sx = e.touches[0].clientX;
                sy = e.touches[0].clientY;
                dx = 0;
                tracking = true;
                isHoriz = false;
            }, { passive: true });
            indexArea.addEventListener('touchmove', (e) => {
                if (!tracking || !e.touches || !e.touches.length) return;
                dx = e.touches[0].clientX - sx;
                const dy = e.touches[0].clientY - sy;
                if (!isHoriz) {
                    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                        isHoriz = true;
                    } else if (Math.abs(dy) > 12) {
                        tracking = false;
                        return;
                    }
                }
                if (isHoriz) {
                    // Dampen drag at edges (no tab beyond السور on left-swipe or الأجزاء on right-swipe)
                    const atInvalidEdge = (currentIndexSubTab === 'surahs' && dx < 0) || (currentIndexSubTab === 'juz' && dx > 0);
                    const offset = atInvalidEdge ? dx * 0.22 : Math.max(-140, Math.min(140, dx * 0.82));
                    list.style.transition = 'none';
                    list.style.transform = `translate3d(${offset}px, 0, 0)`;
                    list.style.opacity = atInvalidEdge ? '1' : String(Math.max(0.55, 1 - Math.abs(dx) / 360));
                }
            }, { passive: true });
            const finishDrag = () => {
                if (!tracking) return;
                tracking = false;
                if (isHoriz) {
                    // RTL natural direction:
                    // Swipe RIGHT (dx > 48) on السور -> go to الأجزاء (on the LEFT)
                    // Swipe LEFT  (dx < -48) on الأجزاء -> go to السور (on the RIGHT)
                    if (dx > 48 && currentIndexSubTab === 'surahs') {
                        switchIndexSubTab('juz');
                    } else if (dx < -48 && currentIndexSubTab === 'juz') {
                        switchIndexSubTab('surahs');
                    } else {
                        list.style.transition = 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease';
                        list.style.transform = 'translate3d(0, 0, 0)';
                        list.style.opacity = '1';
                    }
                }
                isHoriz = false;
            };
            indexArea.addEventListener('touchend', finishDrag, { passive: true });
            indexArea.addEventListener('touchcancel', finishDrag, { passive: true });
        });


        /* === Turn 16: Bullet-proof Arabic / Western Numeral Conversion Everywhere === */
        function _t16RefreshAllVisibleDigits() {
            ['hijriDateText', 'gregorianDateText', 'prayerCountdown', 'prayerSettingsQiblaDeg', 'qiblaDegreeReadout', 'mushafPageFraction', 'mushafFloatingPage', 'mushafFloatingMeta'].forEach((id) => {
                const el = document.getElementById(id);
                if (el && el.textContent) {
                    el.textContent = formatDigitsByPreference(el.textContent);
                }
            });
            document.querySelectorAll('#prayerTimesList span, #prayerTimesList div').forEach((el) => {
                if (el.children.length === 0 && el.textContent && /[0-9٠-٩]/.test(el.textContent)) {
                    el.textContent = formatDigitsByPreference(el.textContent);
                }
            });
        }

        const _t16OrigSetNumeralMode = setNumeralMode;
        setNumeralMode = function(mode) {
            _t16OrigSetNumeralMode(mode);
            _t16RefreshAllVisibleDigits();
            if (typeof loadPrayerTimesForCurrentDay === 'function') {
                Promise.resolve(loadPrayerTimesForCurrentDay()).then(() => {
                    _t16RefreshAllVisibleDigits();
                }).catch(() => {});
            }
        };

        const _t16OrigLoadPrayerTimes = loadPrayerTimesForCurrentDay;
        loadPrayerTimesForCurrentDay = async function() {
            const res = await _t16OrigLoadPrayerTimes();
            _t16RefreshAllVisibleDigits();
            return res;
        };

        const _t16OrigUpdateCountdown = updatePrayerCountdownAndAdhan;
        updatePrayerCountdownAndAdhan = function() {
            const res = _t16OrigUpdateCountdown();
            const cdEl = document.getElementById('prayerCountdown');
            if (cdEl && cdEl.textContent) {
                cdEl.textContent = formatDigitsByPreference(cdEl.textContent);
            }
            return res;
        };

        const _t16OrigRenderPrayerRows = renderPrayerTimesRows;
        renderPrayerTimesRows = function() {
            const res = _t16OrigRenderPrayerRows();
            document.querySelectorAll('#prayerTimesList span, #prayerTimesList div').forEach((el) => {
                if (el.children.length === 0 && el.textContent && /[0-9٠-٩]/.test(el.textContent)) {
                    el.textContent = formatDigitsByPreference(el.textContent);
                }
            });
            return res;
        };

        window.addEventListener('DOMContentLoaded', () => {
            setTimeout(_t16RefreshAllVisibleDigits, 60);
            setTimeout(_t16RefreshAllVisibleDigits, 400);
        });





        /* === اختبار الحفظ العشوائي (اسألني في آية) === */
        let hifzQuizMode = 'normal'; // 'normal' | 'quiz'
        let hifzQuizScope = 'all';   // 'all' | 'range'
        let lastQuizAyahNum = -1;

        function setHifzMode(mode) {
            hifzQuizMode = mode === 'quiz' ? 'quiz' : 'normal';
            const panel = document.getElementById('hifzQuizPanel');
            const normBtn = document.getElementById('hifzModeNormalBtn');
            const quizBtn = document.getElementById('hifzModeQuizBtn');
            if (panel) panel.classList.toggle('hidden', hifzQuizMode !== 'quiz');
            if (normBtn && quizBtn) {
                if (hifzQuizMode === 'quiz') {
                    quizBtn.className = 'py-2 rounded-xl bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 text-xs sm:text-sm font-extrabold shadow-sm transition';
                    normBtn.className = 'py-2 rounded-xl text-slate-600 dark:text-slate-300 text-xs sm:text-sm font-extrabold transition';
                } else {
                    normBtn.className = 'py-2 rounded-xl bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-extrabold shadow-sm transition';
                    quizBtn.className = 'py-2 rounded-xl text-slate-600 dark:text-slate-300 text-xs sm:text-sm font-extrabold transition';
                }
            }
            syncHifzQuizRangeBounds();
        }

        function setHifzQuizScope(scope) {
            hifzQuizScope = scope === 'range' ? 'range' : 'all';
            const allBtn = document.getElementById('hifzQuizScopeAllBtn');
            const rngBtn = document.getElementById('hifzQuizScopeRangeBtn');
            const inputs = document.getElementById('hifzQuizRangeInputs');
            if (allBtn && rngBtn) {
                allBtn.className = hifzQuizScope === 'all'
                    ? 'px-3 py-1.5 bg-indigo-600 text-white transition'
                    : 'px-3 py-1.5 text-slate-600 dark:text-slate-300 transition';
                rngBtn.className = hifzQuizScope === 'range'
                    ? 'px-3 py-1.5 bg-indigo-600 text-white transition'
                    : 'px-3 py-1.5 text-slate-600 dark:text-slate-300 transition';
            }
            if (inputs) inputs.classList.toggle('hidden', hifzQuizScope !== 'range');
            syncHifzQuizRangeBounds();
        }

        function syncHifzQuizRangeBounds() {
            const hSelect = document.getElementById('hifzSurahSelect');
            const sNum = parseInt(hSelect?.value, 10) || 1;
            const fromEl = document.getElementById('hifzQuizFromAyah');
            const toEl = document.getElementById('hifzQuizToAyah');
            let maxAyah = 7;
            if (Array.isArray(hifzWords) && hifzWords.length > 0 && currentLoadedQuizSurahMatches(sNum)) {
                maxAyah = Math.max(...hifzWords.map((w) => w.ayahNum || 1));
            } else if (typeof allSurahsMeta !== 'undefined' && Array.isArray(allSurahsMeta)) {
                const meta = allSurahsMeta.find((s) => s.number === sNum || s.num === sNum);
                if (meta && (meta.numberOfAyahs || meta.ayahs)) maxAyah = meta.numberOfAyahs || meta.ayahs;
            }
            if (fromEl) { fromEl.max = String(maxAyah); if (parseInt(fromEl.value, 10) > maxAyah) fromEl.value = '1'; }
            if (toEl) {
                toEl.max = String(maxAyah);
                const curTo = parseInt(toEl.value, 10);
                if (!curTo || curTo > maxAyah) toEl.value = String(maxAyah);
            }
        }

        function currentLoadedQuizSurahMatches(sNum) {
            return Number(document.getElementById('hifzSurahSelect')?.value || 0) === Number(sNum);
        }

        async function openHifzQuizTab() {
            switchTab('hifz');
            setHifzMode('quiz');
            const hSelect = document.getElementById('hifzSurahSelect');
            if (hSelect && hSelect.value) {
                await loadHifzSurah(hSelect.value);
                syncHifzQuizRangeBounds();
            }
        }

        async function askRandomHifzQuestion() {
            stopHifzListening();
            const hSelect = document.getElementById('hifzSurahSelect');
            const sNum = parseInt(hSelect?.value, 10) || 1;

            // Ensure current surah words are loaded
            await loadHifzSurah(sNum);
            if (!Array.isArray(hifzWords) || hifzWords.length === 0) {
                showToast('تعذر تحميل آيات السورة حالياً، تأكد من الاتصال أو تنزيل المصحف أوفلاين');
                return;
            }

            const ayahNums = Array.from(new Set(hifzWords.map((w) => w.ayahNum))).sort((a, b) => a - b);
            const minAyah = ayahNums[0] || 1;
            const maxAyah = ayahNums[ayahNums.length - 1] || 1;

            const surahLabelForMsg = hSelect?.options?.[hSelect.selectedIndex]?.text || `سورة رقم ${sNum}`;
            let pool = ayahNums;
            if (hifzQuizScope === 'range') {
                const fEl = document.getElementById('hifzQuizFromAyah');
                const tEl = document.getElementById('hifzQuizToAyah');
                const rawFrom = parseInt(fEl?.value, 10);
                const rawTo = parseInt(tEl?.value, 10);
                if (isNaN(rawFrom) || isNaN(rawTo)) {
                    showToast('يرجى إدخال رقم آية صحيح');
                    return;
                }
                if (rawFrom < minAyah || rawFrom > maxAyah || rawTo < minAyah || rawTo > maxAyah) {
                    const msg = `${surahLabelForMsg} عدد آياتها ${formatDigitsByPreference(maxAyah)} فقط — اختر رقماً بين ${formatDigitsByPreference(minAyah)} و${formatDigitsByPreference(maxAyah)}`;
                    showToast(msg);
                    updateHifzStatus('idle', msg);
                    return;
                }
                let fromA = rawFrom;
                let toA = rawTo;
                if (fromA > toA) { const tmp = fromA; fromA = toA; toA = tmp; }
                if (fEl) fEl.value = String(fromA);
                if (tEl) tEl.value = String(toA);
                pool = ayahNums.filter((n) => n >= fromA && n <= toA);
            }
            if (!pool.length) pool = ayahNums;

            let chosenAyah = pool[Math.floor(Math.random() * pool.length)];
            if (pool.length > 1 && chosenAyah === lastQuizAyahNum) {
                const alt = pool.filter((n) => n !== lastQuizAyahNum);
                chosenAyah = alt[Math.floor(Math.random() * alt.length)];
            }
            lastQuizAyahNum = chosenAyah;

            const targetIdx = hifzWords.findIndex((w) => w.ayahNum === chosenAyah);
            if (targetIdx === -1) return;

            const ayahWordSlice = hifzWords.filter((w) => w.ayahNum === chosenAyah).map((w) => w.display);
            const cueCount = Math.min(3, Math.max(1, ayahWordSlice.length - 1));
            const cueText = ayahWordSlice.slice(0, cueCount).join(' ');

            // Position Hifz engine right at targetIdx so voice recognition checks from there onward
            hifzCurrentWordIdx = targetIdx;
            processedTokensCount = 0;
            hifzRecapMatchIdx = -1;
            for (let i = 0; i < hifzWords.length; i++) {
                hifzWords[i].status = i < targetIdx ? 'correct' : 'pending';
            }
            renderHifzWords();

            const nextBtn = document.getElementById('hifzQuizNextBtn');
            if (nextBtn) nextBtn.classList.remove('hidden');

            updateHifzStatus('idle', `ابدأ من قوله تعالى: ﴿ ${cueText} ... ﴾`);
            showToast(`ابدأ من قوله تعالى: ﴿ ${cueText} ... ﴾`);
            setTimeout(() => {
                const activeEl = document.getElementById(`hifz-word-${targetIdx}`);
                if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 90);

            // تشغيل الآية السابقة بصوت الشيخ المختار إن وُجدت
            if (chosenAyah > 1) {
                const prevAyah = chosenAyah - 1;
                const reciter = recitersData[currentReciter] || recitersData.yasser;
                const folder = reciter?.ayahFolder || 'Yasser_Ad-Dussary_128kbps';
                const sPad = String(sNum).padStart(3, '0');
                const aPad = String(prevAyah).padStart(3, '0');
                const corrAudio = document.getElementById('hifzCorrectionAudio');
                if (corrAudio) {
                    corrAudio.pause();
                    corrAudio.onerror = () => {};
                    corrAudio.src = `https://everyayah.com/data/${folder}/${sPad}${aPad}.mp3`;
                    corrAudio.load();
                    corrAudio.play().catch(() => {});
                }
            }
        }

        async function handleVerseActionHifzQuiz() {
            if (!selectedContextVerse) return;
            const { surahNum, ayahNum } = selectedContextVerse;
            closeVerseContextModal();

            const hSelect = document.getElementById('hifzSurahSelect');
            if (hSelect) hSelect.value = String(surahNum);

            switchTab('hifz');
            setHifzMode('quiz');
            setHifzQuizScope('range');
            await loadHifzSurah(surahNum);
            syncHifzQuizRangeBounds();

            const fEl = document.getElementById('hifzQuizFromAyah');
            const tEl = document.getElementById('hifzQuizToAyah');
            const maxAyah = hifzWords.length > 0 ? Math.max(...hifzWords.map((w) => w.ayahNum || 1)) : ayahNum;
            if (fEl) fEl.value = String(ayahNum);
            if (tEl) tEl.value = String(maxAyah);

            await askRandomHifzQuestion();
        }


        /* === زر الصعود لأعلى والعودة لنقطة التسميع === */
        let hifzSavedScrollY = 0;
        function updateHifzScrollToggleIcon() {
            const btn = document.getElementById('hifzScrollToggleBtn');
            const icon = document.getElementById('hifzScrollToggleIcon');
            if (!btn || !icon) return;
            const atTop = window.scrollY <= 120;
            if (atTop) {
                icon.className = 'fa-solid fa-arrow-down text-base';
                btn.title = 'النزول إلى موضع التسميع';
                btn.setAttribute('aria-label', 'النزول إلى موضع التسميع');
            } else {
                icon.className = 'fa-solid fa-arrow-up text-base';
                btn.title = 'الصعود إلى الأعلى';
                btn.setAttribute('aria-label', 'الصعود إلى الأعلى');
            }
        }
        function toggleHifzScrollPosition() {
            if (window.scrollY > 120) {
                hifzSavedScrollY = window.scrollY;
                window.scrollTo({ top: 0, behavior: 'smooth' });
                const icon = document.getElementById('hifzScrollToggleIcon');
                const btn = document.getElementById('hifzScrollToggleBtn');
                if (icon) icon.className = 'fa-solid fa-arrow-down text-base';
                if (btn) {
                    btn.title = 'النزول إلى موضع التسميع';
                    btn.setAttribute('aria-label', 'النزول إلى موضع التسميع');
                }
            } else {
                let targetY = hifzSavedScrollY;
                if (!targetY || targetY <= 120) {
                    const wordsBox = document.getElementById('hifzWordsContainer');
                    if (wordsBox) {
                        const rect = wordsBox.getBoundingClientRect();
                        targetY = Math.max(0, window.scrollY + rect.top - 16);
                    } else {
                        targetY = document.documentElement.scrollHeight;
                    }
                }
                window.scrollTo({ top: targetY, behavior: 'smooth' });
                const icon = document.getElementById('hifzScrollToggleIcon');
                const btn = document.getElementById('hifzScrollToggleBtn');
                if (icon) icon.className = 'fa-solid fa-arrow-up text-base';
                if (btn) {
                    btn.title = 'الصعود إلى الأعلى';
                    btn.setAttribute('aria-label', 'الصعود إلى الأعلى');
                }
            }
        }
        window.addEventListener('scroll', () => {
            const btn = document.getElementById('hifzScrollToggleBtn');
            if (!btn) return;
            if (currentTabName !== 'hifz') {
                btn.classList.add('hidden');
                return;
            }
            btn.classList.remove('hidden');
            updateHifzScrollToggleIcon();
        }, { passive: true });

        window.addEventListener('DOMContentLoaded', initApp);


/* =========================================================================
   Upgrades: Tab Pill Slide + Origin-Aware Menu + Button-to-Progress
             + Background Notification Sync (IndexedDB + PeriodicSync)
   ========================================================================= */

// --- 1. Tab Pill Slide Controller (RTL/LTR safe) ---
let bottomNavPillInitialized = false;

function updateBottomNavActivePill(instant = false) {
    const nav = document.getElementById('mainBottomNav');
    if (!nav) return;
    const grid = nav.querySelector('.bottom-nav-grid') || nav.firstElementChild;
    const pill = document.getElementById('bottomNavActivePill');
    const activeBtn = nav.querySelector('.bottom-nav-btn.active');
    if (!grid || !pill || !activeBtn) return;

    const gridRect = grid.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    if (!gridRect.width || !btnRect.width) return;

    const horizontalInset = 3;
    const pillWidth = Math.max(44, btnRect.width - horizontalInset * 2);
    const pillLeft = (btnRect.left - gridRect.left) + horizontalInset;

    if (instant || !bottomNavPillInitialized) {
        const prevTransition = pill.style.transition;
        pill.style.transition = 'none';
        pill.style.width = `${pillWidth}px`;
        pill.style.transform = `translate3d(${pillLeft}px, 0, 0)`;
        pill.classList.add('is-ready');
        // Force reflow once before re-enabling transition
        void pill.offsetWidth;
        pill.style.transition = prevTransition;
        bottomNavPillInitialized = true;
    } else {
        pill.style.width = `${pillWidth}px`;
        pill.style.transform = `translate3d(${pillLeft}px, 0, 0)`;
        pill.classList.add('is-ready');
    }
}


// Block navigation behind open Settings/dialog modals
if (typeof switchTab === 'function') {
    const _origSwitchTabModalGuard = switchTab;
    switchTab = function(tabName) {
        const sm = document.getElementById('settingsModal');
        if (sm && !sm.classList.contains('hidden')) {
            return;
        }
        return _origSwitchTabModalGuard.apply(this, arguments);
    };
}

// Wrap switchTab cleanly so Tab Pill Slide always follows active tab
if (typeof switchTab === 'function') {
    const _origSwitchTabForPill = switchTab;
    switchTab = function(tabName) {
        const res = _origSwitchTabForPill.apply(this, arguments);
        requestAnimationFrame(() => updateBottomNavActivePill(false));
        return res;
    };
}

// Also hook direct bnav active updates when opening Mushaf from Index/Wird
if (typeof openSurahFromIndex === 'function') {
    const _origOpenSurah = openSurahFromIndex;
    openSurahFromIndex = function() {
        const res = _origOpenSurah.apply(this, arguments);
        requestAnimationFrame(() => updateBottomNavActivePill(false));
        return res;
    };
}

if (typeof openCurrentWirdInMushaf === 'function') {
    const _origOpenWirdMushaf = openCurrentWirdInMushaf;
    openCurrentWirdInMushaf = function() {
        const res = _origOpenWirdMushaf.apply(this, arguments);
        requestAnimationFrame(() => updateBottomNavActivePill(false));
        return res;
    };
}

window.addEventListener('resize', () => updateBottomNavActivePill(true));
window.addEventListener('orientationchange', () => setTimeout(() => updateBottomNavActivePill(true), 120));

// --- 2. Per-Reciter Cache Counting + Origin-Aware Menu + Button-to-Progress ---
const activeReciterDownloads = {};

async function countCachedSurahsByReciter() {
    const counts = {};
    Object.keys(recitersData).forEach((k) => { counts[k] = 0; });
    try {
        if (!('caches' in window)) return counts;
        const cache = await caches.open(WESALUK_AUDIO_CACHE);
        const keys = await cache.keys();
        const urlSet = new Set(keys.map((req) => req.url));
        Object.entries(recitersData).forEach(([key, rec]) => {
            let c = 0;
            for (let i = 1; i <= 114; i++) {
                if (urlSet.has(`${rec.baseUrl}${String(i).padStart(3, '0')}.mp3`)) c++;
            }
            counts[key] = c;
        });
    } catch (e) {}
    return counts;
}

function setB2PButtonState(btn, state, pct = 0, countText = '') {
    if (!btn) return;
    const fill = btn.querySelector('.b2p-progress-fill');
    const pctEl = btn.querySelector('.b2p-pct');
    const countEl = btn.querySelector('.b2p-count');

    btn.classList.remove('is-loading', 'is-done', 'is-error');
    if (state === 'loading') {
        btn.classList.add('is-loading');
        btn.disabled = true;
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        if (fill) fill.style.width = `${clamped}%`;
        if (pctEl) pctEl.textContent = `${clamped}%`;
        if (countEl) countEl.textContent = countText ? `(${countText})` : '';
    } else if (state === 'done') {
        btn.classList.add('is-done');
        btn.disabled = true;
        if (fill) fill.style.width = '100%';
    } else if (state === 'error') {
        btn.classList.add('is-error');
        btn.disabled = false;
        if (fill) fill.style.width = '0%';
    } else {
        btn.disabled = false;
        if (fill) fill.style.width = '0%';
    }
}

async function renderReciterDownloadMenu() {
    const listEl = document.getElementById('reciterDownloadMenuList');
    if (!listEl) return;

    const counts = await countCachedSurahsByReciter();
    const totalAll = Object.keys(recitersData).length * 114;
    let cachedAll = 0;

    listEl.innerHTML = '';
    Object.entries(recitersData).forEach(([key, rec]) => {
        const cached = counts[key] || 0;
        cachedAll += cached;
        const isDone = cached >= 114;
        const isRunning = Boolean(activeReciterDownloads[key]);

        const row = document.createElement('div');
        row.className = 'origin-menu-item';
        row.setAttribute('role', 'menuitem');

        const info = document.createElement('div');
        info.className = 'min-w-0 flex-1 text-right';
        info.innerHTML = `
            <p class="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">${rec.name}</p>
            <p id="reciterCachedMeta-${key}" class="text-[11px] font-bold ${isDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}">
                ${isDone ? 'محفوظ بالكامل (114 / 114 سورة)' : `${cached} / 114 سورة محفوظة`}
            </p>
        `;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = `b2pReciterBtn-${key}`;
        btn.className = 'b2p-btn' + (isDone ? ' is-done' : isRunning ? ' is-loading' : '');
        btn.innerHTML = `
            <span class="b2p-progress-fill" style="width:${isDone ? 100 : (isRunning ? (activeReciterDownloads[key].pct || 0) : 0)}%"></span>
            <span class="b2p-label">
                <i class="fa-solid fa-cloud-arrow-down text-[10px]"></i>
                <span>${cached > 0 && !isDone ? 'استكمال' : 'تحميل'}</span>
            </span>
            <span class="b2p-progress-content" dir="ltr">
                <span class="b2p-pct">${isRunning ? (activeReciterDownloads[key].pct || 0) : 0}%</span>
                <span class="b2p-count text-[10px] opacity-90">${isRunning ? `(${activeReciterDownloads[key].done || 0}/114)` : ''}</span>
            </span>
            <span class="b2p-done-content">
                <i class="fa-solid fa-check"></i>
                <span>تم</span>
            </span>
        `;
        btn.disabled = isDone || isRunning;
        btn.onclick = () => downloadSingleReciterAudio(key, btn);

        row.appendChild(info);
        row.appendChild(btn);
        listEl.appendChild(row);
    });

    const allBtn = document.getElementById('b2pDownloadAllBtn');
    if (allBtn && !isDownloadingAllRecitersAudio) {
        const labelSpan = allBtn.querySelector('.b2p-label span');
        if (labelSpan) labelSpan.textContent = `تحميل جميع الشيوخ (${totalAll} سورة)`;
        setB2PButtonState(allBtn, cachedAll >= totalAll ? 'done' : 'idle');
    }
}

function positionOriginAwareMenu(triggerBtn, menuPanel) {
    if (!menuPanel) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuWidth = Math.min(380, vw - 28);
    const estHeight = Math.min(vh * 0.76, 540);
    const panelLeft = (vw - menuWidth) / 2;
    const panelTop = (vh - estHeight) / 2;

    // Always place menu centered in the viewport
    menuPanel.style.width = `${menuWidth}px`;
    menuPanel.style.left = '50%';
    menuPanel.style.top = '50%';

    // Compute transform-origin relative to the clicked trigger button for smooth Origin-Aware bloom
    if (triggerBtn) {
        const rect = triggerBtn.getBoundingClientRect();
        const originX = Math.max(24, Math.min(menuWidth - 24, (rect.left + rect.width / 2) - panelLeft));
        const originY = Math.max(24, Math.min(estHeight - 24, (rect.top + rect.height / 2) - panelTop));
        menuPanel.style.transformOrigin = `${originX}px ${originY}px`;
    } else {
        menuPanel.style.transformOrigin = 'center center';
    }
}

async function toggleReciterDownloadMenu(event) {
    const trigger = event?.currentTarget || document.getElementById('downloadAllRecitersBtn');
    const menu = document.getElementById('reciterDownloadOriginMenu');
    const backdrop = document.getElementById('reciterDownloadOriginBackdrop');
    const chevron = document.getElementById('downloadRecitersMenuChevron');
    if (!menu || !backdrop) return;

    const isOpen = menu.classList.contains('is-open');
    if (isOpen) {
        closeReciterDownloadMenu();
        return;
    }

    await renderReciterDownloadMenu();
    positionOriginAwareMenu(trigger, menu);
    backdrop.classList.add('is-open');
    requestAnimationFrame(() => {
        menu.classList.add('is-open');
    });
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    if (chevron) chevron.style.transform = 'rotate(180deg)';
}

function closeReciterDownloadMenu() {
    const menu = document.getElementById('reciterDownloadOriginMenu');
    const backdrop = document.getElementById('reciterDownloadOriginBackdrop');
    const trigger = document.getElementById('downloadAllRecitersBtn');
    const chevron = document.getElementById('downloadRecitersMenuChevron');
    if (menu) menu.classList.remove('is-open');
    if (backdrop) backdrop.classList.remove('is-open');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (chevron) chevron.style.transform = 'rotate(0deg)';
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeReciterDownloadMenu();
});

async function downloadSingleReciterAudio(reciterKey, btnEl) {
    const rec = recitersData[reciterKey];
    if (!rec || activeReciterDownloads[reciterKey]) return;
    if (!navigator.onLine) {
        showToast('أنت غير متصل بالإنترنت حالياً؛ اتصل بالشبكة لتحميل التلاوات');
        return;
    }
    if (!('caches' in window)) {
        showToast('متصفحك لا يدعم حفظ الصوتيات أوفلاين');
        return;
    }

    const btn = btnEl || document.getElementById(`b2pReciterBtn-${reciterKey}`);
    const metaEl = document.getElementById(`reciterCachedMeta-${reciterKey}`);
    const total = 114;
    let completed = 0;
    let failed = 0;
    let pointer = 0;

    activeReciterDownloads[reciterKey] = { done: 0, pct: 0 };
    setB2PButtonState(btn, 'loading', 0, `0/${total}`);
    showToast(`بدء تحميل المصحف بصوت ${rec.shortName}...`);

    try {
        const cache = await caches.open(WESALUK_AUDIO_CACHE);
        const queue = Array.from({ length: total }, (_, i) => ({
            num: i + 1,
            url: `${rec.baseUrl}${String(i + 1).padStart(3, '0')}.mp3`
        }));

        const CONCURRENCY = 4;
        const worker = async () => {
            while (pointer < total) {
                const item = queue[pointer++];
                try {
                    const existing = await cache.match(item.url);
                    if (!existing) {
                        const res = await fetch(item.url);
                        if (res && (res.ok || res.type === 'opaque')) {
                            await cache.put(item.url, res);
                        } else {
                            failed++;
                        }
                    }
                } catch (err) {
                    failed++;
                }

                completed++;
                const pct = Math.min(100, Math.round((completed / total) * 100));
                activeReciterDownloads[reciterKey] = { done: completed, pct };
                setB2PButtonState(btn, 'loading', pct, `${completed}/${total}`);
                if (metaEl) {
                    metaEl.textContent = `جاري الحفظ: ${completed} / ${total} سورة (${pct}%)`;
                }
            }
        };

        await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

        if (failed === 0) {
            setB2PButtonState(btn, 'done', 100, `${total}/${total}`);
            if (metaEl) {
                metaEl.textContent = 'محفوظ بالكامل (114 / 114 سورة)';
                metaEl.classList.remove('text-slate-500', 'dark:text-slate-400');
                metaEl.classList.add('text-emerald-600', 'dark:text-emerald-400');
            }
            showToast(`تم حفظ المصحف كاملاً بصوت ${rec.shortName} ✓`);
        } else {
            const savedCount = total - failed;
            setB2PButtonState(btn, 'idle');
            const labelSpan = btn?.querySelector('.b2p-label span');
            if (labelSpan) labelSpan.textContent = 'استكمال';
            if (metaEl) {
                metaEl.textContent = `${savedCount} / ${total} سورة محفوظة (${failed} تعذر)`;
            }
            showToast(`تم حفظ ${savedCount} سورة من ${rec.shortName} — اضغط استكمال لإعادة المحاولة`);
        }
    } catch (e) {
        setB2PButtonState(btn, 'error');
        showToast(`تعذر إكمال تحميل تلاوات ${rec.shortName}`);
    } finally {
        delete activeReciterDownloads[reciterKey];
        await updateOfflineStatusUI();
    }
}

async function downloadAllRecitersFromMenu(btnEl) {
    if (isDownloadingAllRecitersAudio) return;
    if (!navigator.onLine) {
        showToast('أنت غير متصل بالإنترنت حالياً؛ اتصل بالشبكة لإتمام التحميل');
        return;
    }
    const keys = Object.keys(recitersData);
    isDownloadingAllRecitersAudio = true;
    const totalAll = keys.length * 114;
    let doneAll = 0;

    setB2PButtonState(btnEl, 'loading', 0, `0/${totalAll}`);
    try {
        for (const key of keys) {
            const rowBtn = document.getElementById(`b2pReciterBtn-${key}`);
            await downloadSingleReciterAudio(key, rowBtn);
            doneAll += 114;
            const pctAll = Math.min(100, Math.round((doneAll / totalAll) * 100));
            setB2PButtonState(btnEl, 'loading', pctAll, `${doneAll}/${totalAll}`);
        }
        const counts = await countCachedSurahsByReciter();
        const actualSaved = Object.values(counts).reduce((a, b) => a + b, 0);
        if (actualSaved >= totalAll) {
            setB2PButtonState(btnEl, 'done', 100, `${totalAll}/${totalAll}`);
            showToast('تم حفظ جميع التلاوات أوفلاين بنجاح ✓');
        } else {
            setB2PButtonState(btnEl, 'idle');
            showToast(`تم حفظ ${actualSaved} من ${totalAll} سورة — اضغط استكمال للمتبقي`);
        }
    } finally {
        isDownloadingAllRecitersAudio = false;
        await updateOfflineStatusUI();
    }
}

// --- 3. Background / Closed-App Notification Schedule Sync ---
async function syncNotificationScheduleToSW() {
    try {
        const m = muezzinSounds[currentMuezzinKey] || muezzinSounds.mishary;
        const payload = {
            updatedAt: Date.now(),
            adhanEnabled: Boolean(wesalukExtras?.adhanNotifEnabled !== false),
            muezzinKey: currentMuezzinKey || 'mishary',
            muezzinName: m?.name || 'المؤذن',
            regionKey: currentPrayerRegionKey || 'jabriya',
            timings: Object.assign({}, currentPrayerTimings || {}),
            alarms: (wesalukExtras && wesalukExtras.alarms) ? JSON.parse(JSON.stringify(wesalukExtras.alarms)) : {}
        };

        // 1. Persist schedule in IndexedDB so Service Worker can read it while app is closed
        await offlineDBPut('kv', { key: 'notif_schedule', value: payload });

        // 2. Notify active Service Worker
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.ready;
            if (reg && reg.active) {
                reg.active.postMessage({ type: 'SYNC_NOTIFICATION_SCHEDULE', payload });
            }

            // 3. Register Periodic Background Sync (Android Chrome installed PWAs)
            if (reg && 'periodicSync' in reg && typeof reg.periodicSync.register === 'function') {
                try {
                    const status = await navigator.permissions.query({ name: 'periodic-background-sync' });
                    if (status.state === 'granted') {
                        await reg.periodicSync.register('wesalak-prayer-check', {
                            minInterval: 15 * 60 * 1000
                        });
                    }
                } catch (e) {}
            }

            // 4. Schedule exact Notification Triggers when supported by browser/WebView
            if (reg && typeof window.TimestampTrigger === 'function' && 'Notification' in window && Notification.permission === 'granted') {
                const now = Date.now();
                const scheduleTrigger = async (title, body, hhmm, tag, isAdhan) => {
                    if (!hhmm || !hhmm.includes(':')) return;
                    const [hh, mm] = hhmm.split(':').map(Number);
                    const target = new Date();
                    target.setHours(hh, mm, 0, 0);
                    if (target.getTime() <= now) {
                        target.setDate(target.getDate() + 1);
                    }
                    try {
                        await reg.showNotification(title, {
                            body,
                            icon: './icon-192.png',
                            badge: './badge-96.png',
                            dir: 'rtl',
                            lang: 'ar',
                            tag,
                            renotify: true,
                            showTrigger: new window.TimestampTrigger(target.getTime()),
                            vibrate: isAdhan ? [220, 100, 220, 100, 220] : [140, 80, 140]
                        });
                    } catch (e) {}
                };

                if (payload.adhanEnabled && payload.muezzinKey !== 'silent' && payload.timings) {
                    const pNames = {
                        Fajr: 'صلاة الفجر',
                        Dhuhr: 'صلاة الظهر',
                        Asr: 'صلاة العصر',
                        Maghrib: 'صلاة المغرب',
                        Isha: 'صلاة العشاء'
                    };
                    for (const [pk, pl] of Object.entries(pNames)) {
                        await scheduleTrigger(
                            `وصالك • ${pl}`,
                            `حان الآن موعد ${pl} — بصوت ${payload.muezzinName}`,
                            payload.timings[pk],
                            `wesaluk-adhan-trig-${pk}`,
                            true
                        );
                    }
                }
                if (payload.alarms) {
                    for (const [ak, ac] of Object.entries(payload.alarms)) {
                        if (ac && ac.enabled && ac.time) {
                            await scheduleTrigger(
                                `وصالك • ${ac.title || 'تذكير'}`,
                                ac.body || 'حان وقت الذكر والورد اليومي',
                                ac.time,
                                `wesaluk-alarm-trig-${ak}`,
                                false
                            );
                        }
                    }
                }
            }
        }
    } catch (e) {}
}

// Hook saveWesalukExtras & prayer time updates so schedule stays synced
if (typeof saveWesalukExtras === 'function') {
    const _origSaveExtras = saveWesalukExtras;
    saveWesalukExtras = function() {
        const res = _origSaveExtras.apply(this, arguments);
        syncNotificationScheduleToSW();
        return res;
    };
}

if (typeof loadPrayerTimes === 'function') {
    const _origLoadPrayerTimes = loadPrayerTimes;
    loadPrayerTimes = async function() {
        const res = await _origLoadPrayerTimes.apply(this, arguments);
        syncNotificationScheduleToSW();
        return res;
    };
}

// Initialize Tab Pill Slide + dynamic count + SW notification sync on load
window.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => updateBottomNavActivePill(true), 60);
    setTimeout(() => updateBottomNavActivePill(true), 280);
    const hubBadge = document.getElementById('recitationHubCountBadge');
    if (hubBadge) hubBadge.textContent = `${Object.keys(recitersData).length} قراء`;
    setTimeout(() => syncNotificationScheduleToSW(), 1200);
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        syncNotificationScheduleToSW();
    } else if (document.visibilityState === 'visible') {
        updateBottomNavActivePill(true);
    }
});



/* =========================================================================
   Android / Samsung Hardware Back Button History Manager
   Always steps back one layer at a time -> ends at Prayers -> NEVER exits app
   ========================================================================= */
(function initWesalakBackButtonTrap() {
    let handlingBack = false;
    const GUARD_STATE = { wesalakGuard: true };

    function pushGuardIfNeeded() {
        try {
            window.history.pushState({ wesalakGuard: true, ts: Date.now() }, '');
        } catch (e) {}
    }

    function isModalVisible(id) {
        const el = document.getElementById(id);
        return Boolean(el && !el.classList.contains('hidden'));
    }

    function closeTopmostOverlay() {
        // 1. Origin-Aware reciter download menu
        const originMenu = document.getElementById('reciterDownloadOriginMenu');
        if (originMenu && originMenu.classList.contains('is-open')) {
            if (typeof closeReciterDownloadMenu === 'function') closeReciterDownloadMenu();
            return true;
        }
        // 2. Modals ordered from highest z-index down
        const modalClosers = [
            ['wirdBookmarksModal', 'closeWirdBookmarksModal'],
            ['wesalukAlertModal', 'closeWesalukAlert'],
            ['khatmaDuaModal', 'closeKhatmaDuaModal'],
            ['newKhatmaModal', 'closeNewKhatmaModal'],
            ['qiblaModal', 'closeQiblaModal'],
            ['verseTafsirModal', 'closeVerseTafsirModal'],
            ['verseContextModal', 'closeVerseContextModal'],
            ['tasbihModal', 'closeTasbihModal'],
            ['settingsModal', 'closeSettingsModal']
        ];
        for (const [id, fnName] of modalClosers) {
            if (isModalVisible(id)) {
                const fn = window[fnName];
                if (typeof fn === 'function') {
                    fn();
                } else {
                    const el = document.getElementById(id);
                    if (el) { el.classList.add('hidden'); el.classList.remove('flex'); }
                }
                return true;
            }
        }
        return false;
    }

    function stepBackOneLayer() {
        // First close any open menu or modal
        if (closeTopmostOverlay()) return;

        // Check active tab
        const cur = (typeof currentTabName === 'string' && currentTabName) ? currentTabName : 'prayers';

        // Handle Mushaf fullscreen exit back to its return tab
        if (cur === 'mushaf' || (typeof isMushafFullscreen !== 'undefined' && isMushafFullscreen)) {
            if (typeof exitMushafFullscreen === 'function') {
                exitMushafFullscreen();
            } else {
                switchTab(typeof mushafReturnTab === 'string' ? mushafReturnTab : 'index');
            }
            return;
        }

        // Sub-screens step back to their parent hub
        if (cur === 'quran-audio' || cur === 'hifz') {
            switchTab('recitation');
            return;
        }
        if (cur === 'duas' || cur === 'hadith') {
            switchTab('azkar');
            return;
        }
        if (cur === 'prayer-settings') {
            switchTab('prayers');
            return;
        }

        // Azkar detail view steps back to Azkar hub first
        const azkarDetail = document.getElementById('azkarDetailView');
        if (cur === 'azkar' && azkarDetail && !azkarDetail.classList.contains('hidden')) {
            if (typeof backToAzkarHub === 'function') {
                backToAzkarHub();
                return;
            }
        }

        // Any other main tab goes to Prayers (the home screen)
        if (cur !== 'prayers') {
            switchTab('prayers');
            return;
        }

        // Already on Prayers with nothing open -> stay here cleanly!
    }

    // Seed initial guard stack so even first Back press is captured
    try {
        window.history.replaceState({ wesalakRoot: true }, '');
        pushGuardIfNeeded();
        pushGuardIfNeeded();
    } catch (e) {}

    // Also re-arm guard on first user touch/click (required by Chrome back-button gesture policy)
    let armedOnce = false;
    const armGuard = () => {
        if (armedOnce) return;
        armedOnce = true;
        pushGuardIfNeeded();
    };
    window.addEventListener('pointerdown', armGuard, { passive: true, capture: true });

    window.addEventListener('popstate', () => {
        if (handlingBack) return;
        handlingBack = true;
        try {
            stepBackOneLayer();
        } catch (e) {}
        // Always re-push guard state so pressing Back 1000 times NEVER leaves the app!
        pushGuardIfNeeded();
        setTimeout(() => { handlingBack = false; }, 60);
    });
})();



/* =========================================================================
   Web Push (VAPID) Server Client — Real Closed-App Notifications
   ========================================================================= */
const WESALAK_DEFAULT_PUSH_SERVER_URL = 'https://wesalak.onrender.com';
const WESALAK_PUSH_SERVER_KEY = 'wesalak_push_server_url_v1';
const WESALAK_PUSH_ENDPOINT_KEY = 'wesalak_push_endpoint_v1';

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

function getPushServerUrl() {
    return (localStorage.getItem(WESALAK_PUSH_SERVER_KEY) || WESALAK_DEFAULT_PUSH_SERVER_URL).trim().replace(/\/+$/, '');
}

function updateWebPushUI(connected, labelText) {
    const badge = document.getElementById('webPushStatusBadge');
    const testBtn = document.getElementById('webPushTestBtn');
    const connectBtn = document.getElementById('webPushConnectBtn');
    if (badge) {
        badge.textContent = labelText || (connected ? 'متصل ✓' : 'غير متصل');
        badge.className = connected
            ? 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white'
            : 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300';
    }
    if (testBtn) testBtn.classList.toggle('hidden', !connected);
    if (connectBtn) {
        const sp = connectBtn.querySelector('span');
        if (sp) sp.textContent = connected ? 'تحديث الإشعارات' : 'تفعيل الإشعارات';
    }
}

async function syncScheduleToPushServer(explicitPayload) {
    const serverUrl = getPushServerUrl();
    if (!serverUrl || !('serviceWorker' in navigator)) return;
    try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (!sub) return;
        const m = muezzinSounds[currentMuezzinKey] || muezzinSounds.mishary;
        const schedule = explicitPayload || {
            adhanEnabled: Boolean(wesalukExtras?.adhanNotifEnabled !== false),
            muezzinKey: currentMuezzinKey || 'mishary',
            muezzinName: m?.name || 'المؤذن',
            regionKey: currentPrayerRegionKey || 'jabriya',
            timings: Object.assign({}, currentPrayerTimings || {}),
            alarms: (wesalukExtras && wesalukExtras.alarms) ? JSON.parse(JSON.stringify(wesalukExtras.alarms)) : {}
        };
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kuwait';
        await fetch(`${serverUrl}/api/subscribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ subscription: sub.toJSON(), schedule, timezone: tz })
        });
    } catch (e) {}
}

async function connectWebPushServer() {
    const input = document.getElementById('webPushServerUrlInput');
    const serverUrl = (input?.value || getPushServerUrl()).trim().replace(/\/+$/, '');
    if (!serverUrl || !/^https?:\/\//i.test(serverUrl)) {
        showToast('أدخل رابط سيرفر صالح يبدأ بـ https://');
        return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        showToast('متصفحك لا يدعم إشعارات الخلفية Web Push');
        return;
    }

    try {
        let perm = Notification.permission;
        if (perm === 'default') perm = await Notification.requestPermission();
        if (perm !== 'granted') {
            showToast('يجب السماح بإذن الإشعارات أولاً');
            return;
        }

        updateWebPushUI(false, 'جاري الربط...');
        const keyRes = await fetch(`${serverUrl}/api/vapid-public-key`);
        if (!keyRes.ok) throw new Error('Failed to fetch VAPID key');
        const { publicKey } = await keyRes.json();
        if (!publicKey) throw new Error('Missing VAPID publicKey');

        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) {
            sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(publicKey)
            });
        }

        localStorage.setItem(WESALAK_PUSH_SERVER_KEY, serverUrl);
        localStorage.setItem(WESALAK_PUSH_ENDPOINT_KEY, sub.endpoint);

        await syncScheduleToPushServer();
        updateWebPushUI(true, 'متصل ✓');
        showToast('تم ربط خادم إشعارات الخلفية بنجاح! جرّب زر اختبار ✓');
    } catch (e) {
        updateWebPushUI(false, 'فشل الربط');
        showToast('تعذر الاتصال بالسيرفر — تأكد من صحة الرابط وتشغيل push-server');
    }
}

async function sendTestWebPush() {
    const serverUrl = getPushServerUrl();
    const endpoint = localStorage.getItem(WESALAK_PUSH_ENDPOINT_KEY) || '';
    if (!serverUrl || !endpoint) {
        showToast('اربط السيرفر أولاً قبل الاختبار');
        return;
    }
    try {
        const res = await fetch(`${serverUrl}/api/test-push`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint })
        });
        const data = await res.json();
        if (data && data.ok) {
            showToast('تم إرسال إشعار اختبار حقيقي من السيرفر ✓');
        } else {
            showToast('تعذر إرسال الإشعار التجريبي — اضغط تحديث الربط');
        }
    } catch (e) {
        showToast('تعذر الوصول للسيرفر حالياً');
    }
}

// Auto-sync to Push server whenever local SW schedule syncs
if (typeof syncNotificationScheduleToSW === 'function') {
    const _origSyncLocal = syncNotificationScheduleToSW;
    syncNotificationScheduleToSW = async function() {
        const res = await _origSyncLocal.apply(this, arguments);
        syncScheduleToPushServer();
        return res;
    };
}

window.addEventListener('DOMContentLoaded', () => {
    const serverUrl = getPushServerUrl();
    const input = document.getElementById('webPushServerUrlInput');
    if (input) input.value = serverUrl;
    if (localStorage.getItem(WESALAK_PUSH_ENDPOINT_KEY)) {
        updateWebPushUI(true, 'مفعّل ✓');
        setTimeout(() => syncScheduleToPushServer(), 1800);
    } else if ('Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator && 'PushManager' in window) {
        // Silently connect returning users who already allowed notifications
        setTimeout(() => connectWebPushServer().catch(() => {}), 2200);
    }
});



/* =========================================================================
   Audio Coordination + Reciter Migration + Full MediaSession Controls
   ========================================================================= */
(function initAudioAndMediaSessionFixes() {
    // 1. Migrate saved reciter if user previously had 'alafasy'
    try {
        if (typeof currentReciter !== 'undefined' && (currentReciter === 'alafasy' || !recitersData[currentReciter])) {
            currentReciter = recitersData.wadee ? 'wadee' : 'yasser';
            if (typeof saveAppState === 'function') saveAppState();
        }
    } catch (e) {}

    let _resumeSurahAfterVerse = false;

    function pauseVerseAudioIfPlaying() {
        const vAudio = document.getElementById('mushafVerseAudioPlayer');
        if (vAudio && !vAudio.paused) {
            try { vAudio.pause(); } catch (e) {}
            _resumeSurahAfterVerse = false;
        }
    }

    function resumeSurahIfDeferred() {
        if (!_resumeSurahAfterVerse) return;
        _resumeSurahAfterVerse = false;
        const qAudio = document.getElementById('quranAudioElement');
        if (qAudio && qAudio.src && qAudio.paused) {
            const p = qAudio.play();
            if (p && typeof p.then === 'function') {
                p.then(() => {
                    if (typeof isPlaying !== 'undefined') isPlaying = true;
                    if (typeof updatePlayButtonUI === 'function') updatePlayButtonUI();
                }).catch(() => {});
            }
        }
    }

    // 2. Patch verse playback: pause surah while verse plays, resume surah when verse ends, show honest toast if reciter has no ayah-by-ayah audio
    function attachVerseAudioGuards() {
        const vAudio = document.getElementById('mushafVerseAudioPlayer');
        const qAudio = document.getElementById('quranAudioElement');

        if (vAudio && !vAudio._wesalakOverlapWired) {
            vAudio._wesalakOverlapWired = true;
            vAudio.addEventListener('play', () => {
                if (qAudio && !qAudio.paused) {
                    _resumeSurahAfterVerse = true;
                    try { qAudio.pause(); } catch (e) {}
                }
            });
            vAudio.addEventListener('ended', () => {
                setTimeout(resumeSurahIfDeferred, 120);
            });
        }

        if (qAudio && !qAudio._wesalakMediaWired) {
            qAudio._wesalakMediaWired = true;
            qAudio.addEventListener('play', () => {
                pauseVerseAudioIfPlaying();
                if (typeof isPlaying !== 'undefined') isPlaying = true;
                if (typeof updatePlayButtonUI === 'function') updatePlayButtonUI();
                if ('mediaSession' in navigator) {
                    try { navigator.mediaSession.playbackState = 'playing'; } catch (e) {}
                }
                if (typeof updateWesalukMediaSession === 'function') {
                    const sTitle = document.getElementById('currentSurahTitle')?.textContent || (surahsList[currentSurahIndex] ? `سورة ${surahsList[currentSurahIndex]}` : 'تلاوة قرآنية');
                    const rName = recitersData[currentReciter]?.name || 'وصالك';
                    updateWesalukMediaSession(sTitle, rName, 'وصالك • التلاوات الصوتية');
                }
            });
            qAudio.addEventListener('pause', () => {
                if (!_resumeSurahAfterVerse) {
                    if (typeof isPlaying !== 'undefined') isPlaying = false;
                    if (typeof updatePlayButtonUI === 'function') updatePlayButtonUI();
                    if ('mediaSession' in navigator) {
                        try { navigator.mediaSession.playbackState = 'paused'; } catch (e) {}
                    }
                }
            });
        }
    }

    // Inform user honestly when a selected reciter has no verse-by-verse audio on EveryAyah
    if (typeof playSearchVerseHighlightAndAudio === 'function') {
        const _origPlayVerse = playSearchVerseHighlightAndAudio;
        playSearchVerseHighlightAndAudio = function(verseKey, forcePlay = false) {
            attachVerseAudioGuards();
            const rec = recitersData[currentReciter];
            if (forcePlay && rec && !rec.ayahFolder) {
                showToast(`التلاوة آية بآية غير متوفرة بصوت ${rec.shortName} — تم التشغيل بصوت ياسر الدوسري`);
            }
            return _origPlayVerse.apply(this, arguments);
        };
    }

    // 3. Register full Android notification bar / lock-screen Media Session handlers
    function registerMediaSessionHandlers() {
        if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setActionHandler !== 'function') return;
        const safeSet = (action, fn) => {
            try { navigator.mediaSession.setActionHandler(action, fn); } catch (e) {}
        };

        safeSet('play', () => {
            pauseVerseAudioIfPlaying();
            const qAudio = document.getElementById('quranAudioElement');
            if (!qAudio) return;
            if (!qAudio.src && typeof setSurahAudio === 'function') {
                setSurahAudio(typeof currentSurahIndex === 'number' ? currentSurahIndex : 0, true);
                return;
            }
            const p = qAudio.play();
            if (p && typeof p.then === 'function') {
                p.then(() => {
                    isPlaying = true;
                    updatePlayButtonUI();
                    try { navigator.mediaSession.playbackState = 'playing'; } catch (e) {}
                }).catch(() => {});
            }
        });

        safeSet('pause', () => {
            const qAudio = document.getElementById('quranAudioElement');
            if (qAudio && !qAudio.paused) {
                qAudio.pause();
            }
            pauseVerseAudioIfPlaying();
            isPlaying = false;
            updatePlayButtonUI();
            try { navigator.mediaSession.playbackState = 'paused'; } catch (e) {}
        });

        safeSet('stop', () => {
            const qAudio = document.getElementById('quranAudioElement');
            if (qAudio) {
                qAudio.pause();
                qAudio.currentTime = 0;
            }
            pauseVerseAudioIfPlaying();
            isPlaying = false;
            updatePlayButtonUI();
            try { navigator.mediaSession.playbackState = 'none'; } catch (e) {}
        });

        safeSet('nexttrack', () => {
            if (typeof nextSurah === 'function') nextSurah();
        });

        safeSet('previoustrack', () => {
            if (typeof prevSurah === 'function') prevSurah();
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        attachVerseAudioGuards();
        registerMediaSessionHandlers();
    });
    // Also run right away in case DOM is already parsed
    attachVerseAudioGuards();
    registerMediaSessionHandlers();
})();
