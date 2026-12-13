/* بيانات تطبيق وصالك: السور، القراء، المناطق، المؤذنين، الأذكار، الأدعية، وكتب الحديث */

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
    luhaidan: { name: "الشيخ محمد اللحيدان", shortName: "محمد اللحيدان", sub: "تلاوة خاشعة بصوت الشيخ محمد اللحيدان (رواية حفص عن عاصم)", baseUrl: "https://server8.mp3quran.net/lhdan/", ayahFolder: "Muhsin_Al_Qasim_192kbps" },
    alafasy: { name: "الشيخ مشاري راشد العفاسي", shortName: "مشاري العفاسي", sub: "المصحف المرتل بصوت الشيخ مشاري العفاسي (رواية حفص عن عاصم)", baseUrl: "https://server8.mp3quran.net/afs/", ayahFolder: "Alafasy_128kbps" },
    maher: { name: "الشيخ ماهر المعيقلي", shortName: "ماهر المعيقلي", sub: "المصحف المرتل بصوت الشيخ ماهر المعيقلي (رواية حفص عن عاصم)", baseUrl: "https://server12.mp3quran.net/maher/", ayahFolder: "MaherAlMuaiqly128kbps" },
    nasser: { name: "الشيخ ناصر القطامي", shortName: "ناصر القطامي", sub: "تلاوات مختارة بصوت الشيخ ناصر القطامي (رواية حفص عن عاصم)", baseUrl: "https://server6.mp3quran.net/qtm/", ayahFolder: "Nasser_Alqatami_128kbps" },
    minshawi: { name: "الشيخ محمد صديق المنشاوي", shortName: "المنشاوي", sub: "المصحف المرتل بصوت الشيخ محمد صديق المنشاوي رحمه الله", baseUrl: "https://server10.mp3quran.net/minsh/", ayahFolder: "Minshawy_Murattal_128kbps" }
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
    { id: 'e4', type: 'evening', text: "اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ.", benefit: "الصلاة على النبي ﷺ سبب لنيل شفاعته ورحمة الله.", count: 10 }
];
const duasData = [
    { category: "دعاء قرآني", text: "رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ", source: "سورة البقرة - 201" },
    { category: "تفريج الهم", text: "اللَّهُمَّ إِنِّي عَبْدُكَ، ابْنُ عَبْدِكَ، ابْنُ أَمَتِكَ، نَاصِيَتِي بِيَدِكَ، مَاضٍ فِيَّ حُكْمُكَ، عَدْلٌ فِيَّ قَضَاؤُكَ...", source: "مسند أحمد" },
    { category: "طلب الهداية", text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ الْهُدَى وَالتُّقَى وَالْعَفَافَ وَالْغِنَى", source: "صحيح مسلم" },
    { category: "حفظ القلب", text: "يَا مُقَلِّبَ الْقُلُوبِ ثَبِّتْ قَلْبِي عَلَى دِينِكَ", source: "سنن الترمذي" }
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
