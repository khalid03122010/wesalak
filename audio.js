const audioEl = document.getElementById('quranAudioElement');
const audioProgress = document.getElementById('audioProgress');
const currentTimeDisplay = document.getElementById('currentTimeDisplay');
const durationDisplay = document.getElementById('durationDisplay');

/* مشغل التلاوات الصوتية واختيار القراء والتنزيل أوفلاين */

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
function updateAudioProgressUI() {
    const dur = audioEl.duration;
    const cur = audioEl.currentTime || 0;
    if (currentTimeDisplay) currentTimeDisplay.textContent = formatTime(cur);
    if (dur && isFinite(dur) && dur > 0) {
        if (audioProgress) audioProgress.value = (cur / dur) * 100;
        if (durationDisplay) durationDisplay.textContent = formatTime(dur);
    } else {
        if (audioProgress) audioProgress.value = 0;
        if (durationDisplay) durationDisplay.textContent = '00:00';
    }
}

function updateMediaSessionMetadata(surahName) {
    try {
        if ('mediaSession' in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: `سورة ${surahName}`,
                artist: recitersData[currentReciter]?.name || 'وصالك',
                album: 'المصحف المرتل — وصالك',
                artwork: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }]
            });
            navigator.mediaSession.setActionHandler('play', () => togglePlayPause());
            navigator.mediaSession.setActionHandler('pause', () => togglePlayPause());
            navigator.mediaSession.setActionHandler('previoustrack', () => prevSurah());
            navigator.mediaSession.setActionHandler('nexttrack', () => nextSurah());
        }
    } catch (e) {}
}

function setSurahAudio(index, autoPlay = false) {
    currentSurahIndex = index;
    saveAppState();
    const surahName = surahsList[index];
    document.getElementById('currentSurahTitle').textContent = `سورة ${surahName}`;
    document.getElementById('currentReciterTitle').textContent = recitersData[currentReciter].name;
    const targetUrl = getSurahUrl(index);
    if (audioEl.src !== targetUrl) {
        audioEl.src = targetUrl;
        audioEl.load();
    }
    updateAudioProgressUI();
    updateMediaSessionMetadata(surahName);
    renderAudioSurahs(document.getElementById('surahAudioSearch').value.trim());

    if (autoPlay) {
        audioEl.play().then(() => {
            isPlaying = true;
            updatePlayButtonUI();
        }).catch(() => {
            isPlaying = false;
            updatePlayButtonUI();
            showToast('اضغط زر التشغيل لبدء التلاوة');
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
        setSurahAudio(currentSurahIndex || 0, true);
        return;
    }
    if (audioEl.paused) {
        audioEl.play().then(() => {
            isPlaying = true;
            updatePlayButtonUI();
        }).catch(() => {
            audioEl.load();
            audioEl.play().then(() => {
                isPlaying = true;
                updatePlayButtonUI();
            }).catch(() => {
                isPlaying = false;
                updatePlayButtonUI();
                showToast('تعذر تشغيل التلاوة، تأكد من الاتصال بالإنترنت');
            });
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
        btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 bg-emerald-600 text-white border border-emerald-700 shadow-sm transition';
        btn.style.backgroundColor = '';
        btn.style.color = '';
        btn.style.borderColor = '';
        label.textContent = 'تلقائي: مفعل';
    } else {
        btn.className = 'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 border transition';
        btn.style.backgroundColor = '#F2F3F9';
        btn.style.color = '#324054';
        btn.style.borderColor = '#D8DCE8';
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
audioEl.addEventListener('loadedmetadata', updateAudioProgressUI);
audioEl.addEventListener('durationchange', updateAudioProgressUI);
audioEl.addEventListener('timeupdate', updateAudioProgressUI);
audioEl.addEventListener('play', () => {
    isPlaying = true;
    updatePlayButtonUI();
});
audioEl.addEventListener('pause', () => {
    if (!audioEl.ended) {
        isPlaying = false;
        updatePlayButtonUI();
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
    const dur = audioEl.duration;
    if (dur && isFinite(dur) && dur > 0) {
        audioEl.currentTime = (parseFloat(val) / 100) * dur;
        updateAudioProgressUI();
    }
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
