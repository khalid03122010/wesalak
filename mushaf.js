/* محرك المصحف الشريف، البحث، الضغط المطول، التفسير، والمحفوظات */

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
    if (typeof syncHeaderSpacer === 'function') syncHeaderSpacer();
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
