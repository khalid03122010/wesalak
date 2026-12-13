/* المحفّظ الذكي للتسميع الصوتي وتصحيح التلاوة */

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
