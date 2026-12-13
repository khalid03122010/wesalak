/* Service Worker الرسمي لتطبيق وصالك — التخزين أوفلاين وإشعارات شريط الإشعارات */

const STATIC_CACHE = 'wesalak-assets-v3';
const AUDIO_CACHE = 'wesaluk-audio-v1';

const APP_SHELL_URLS = [
  './',
  './manifest.webmanifest',
  './style.css',
  './logo.svg',
  './icon-192.png',
  './icon-512.png',
  './tailwind-config.js',
  './data.js',
  './offline-pwa.js',
  './notifications.js',
  './prayers.js',
  './mushaf.js',
  './hifz.js',
  './audio.js',
  './azkar-hadith.js',
  './app.js'
];

const EXTERNAL_CORE_URLS = [
  'https://cdn.tailwindcss.com',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400&family=Tajawal:wght@300;400;500;700;800&display=swap'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL_URLS.map((url) =>
          fetch(url).then((res) => {
            if (res && res.ok && !res.redirected) return cache.put(url, res);
          }).catch(() => {})
        )
      );
      await Promise.allSettled(
        EXTERNAL_CORE_URLS.map((url) =>
          fetch(url, { mode: 'no-cors' }).then((res) => cache.put(url, res)).catch(() => {})
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== STATIC_CACHE && k !== AUDIO_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = req.url;

  /* 1. طلبات التنقل (فتح الصفحة الرئيسية أو التطبيق المثبت) — Network-first مع حماية من أخطاء التوجيه */
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(async (netRes) => {
        if (netRes && netRes.ok && !netRes.redirected) {
          const cache = await caches.open(STATIC_CACHE);
          cache.put('./', netRes.clone()).catch(() => {});
        }
        return netRes;
      }).catch(async () => {
        const cache = await caches.open(STATIC_CACHE);
        return (
          (await cache.match('./')) ||
          (await cache.match('./index.html')) ||
          new Response('التطبيق غير متصل بالإنترنت حالياً', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          })
        );
      })
    );
    return;
  }

  /* 2. الملفات الصوتية (القرآن والأذان) */
  if (
    url.endsWith('.mp3') ||
    url.includes('mp3quran.net') ||
    url.includes('everyayah.com') ||
    url.includes('adhan')
  ) {
    event.respondWith(
      caches.open(AUDIO_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const netRes = await fetch(req);
          if (netRes && (netRes.status === 200 || netRes.type === 'opaque')) {
            cache.put(req, netRes.clone()).catch(() => {});
          }
          return netRes;
        } catch (err) {
          return cached || new Response('', { status: 503 });
        }
      })
    );
    return;
  }

  /* 3. بقية الملفات الثابتة (CSS / JS / Icons) */
  event.respondWith(
    caches.open(STATIC_CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      const fetchPromise = fetch(req).then((netRes) => {
        if (netRes && (netRes.status === 200 || netRes.type === 'opaque') && !netRes.redirected) {
          cache.put(req, netRes.clone()).catch(() => {});
        }
        return netRes;
      }).catch(() => null);

      if (cached) {
        event.waitUntil(fetchPromise);
        return cached;
      }
      const netRes = await fetchPromise;
      return netRes || new Response('', { status: 503 });
    })
  );
});

/* استقبال أوامر إرسال الإشعارات من التطبيق لعرضها في شريط الإشعارات */
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'WESALUK_SHOW_NOTIFICATION') return;

  const { title, options } = data.payload || {};
  if (!title) return;

  event.waitUntil(
    self.registration.showNotification(title, {
      icon: './icon-192.png',
      badge: './icon-192.png',
      dir: 'rtl',
      lang: 'ar',
      vibrate: [200, 100, 200],
      ...options
    })
  );
});

/* عند الضغط على الإشعار في شريط الإشعارات: فتح التطبيق وتوجيهه للقسم المطلوب */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = event.notification.data || {};
  const targetTab = notifData.tab || 'prayers';
  const targetAction = notifData.action || '';
  const targetAzkar = notifData.azkar || '';
  const targetPrayer = notifData.prayer || '';

  const params = new URLSearchParams();
  params.set('tab', targetTab);
  if (targetAction) params.set('action', targetAction);
  if (targetAzkar) params.set('azkar', targetAzkar);
  if (targetPrayer) params.set('prayer', targetPrayer);
  const targetUrl = `./?${params.toString()}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'WESALUK_NOTIFICATION_ACTION',
            payload: notifData
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
