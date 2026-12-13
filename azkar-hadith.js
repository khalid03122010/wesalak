/* أذكار الصباح والمساء، الأدعية، موسوعة الحديث النبوي، والسبحة الإلكترونية */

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
