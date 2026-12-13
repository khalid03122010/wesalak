const STATIC_CACHE = 'wesaluk-app-shell-v3';
const AUDIO_CACHE = 'wesaluk-audio-v1';

const APP_SHELL_URLS = [
    './',
    './manifest.json',
    './styles.css',
    './data.js',
    './notifications.js',
    './app.js',
    './icon.svg',
    './icon-192.png',
    './icon-512.png',
    './apple-touch-icon.png'
];

const EXTERNAL_ASSETS = [
    'https://cdn.tailwindcss.com',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400&family=Tajawal:wght@300;400;500;700;800&display=swap'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(STATIC_CACHE).then(async (cache) => {
            await Promise.allSettled(
                APP_SHELL_URLS.map((u) =>
                    fetch(u, { cache: 'reload' })
                        .then((res) => {
                            if (res && res.ok && !res.redirected) {
                                return cache.put(u, res);
                            }
                        })
                        .catch(() => {})
                )
            );
            await Promise.allSettled(
                EXTERNAL_ASSETS.map((u) =>
                    fetch(u, { mode: 'no-cors' })
                        .then((res) => cache.put(u, res))
                        .catch(() => {})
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

    if (
        url.endsWith('.mp3') ||
        url.includes('mp3quran.net') ||
        url.includes('everyayah.com') ||
        url.includes('adhan') ||
        url.includes('islamcan.com')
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

    if (req.mode === 'navigate') {
        event.respondWith(
            caches.open(STATIC_CACHE).then(async (cache) => {
                try {
                    const netRes = await fetch(req);
                    if (netRes && netRes.ok && !netRes.redirected) {
                        cache.put('./', netRes.clone()).catch(() => {});
                        return netRes;
                    }
                } catch (err) {}
                const cachedRoot = (await cache.match('./')) || (await cache.match(req));
                if (cachedRoot && !cachedRoot.redirected) return cachedRoot;
                return fetch('./');
            })
        );
        return;
    }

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

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const data = event.notification.data || { tab: 'prayers' };
    const targetTab = data.tab || 'prayers';
    const azkarCat = data.azkarCategory ? `&azkar=${encodeURIComponent(data.azkarCategory)}` : '';
    const targetUrl = `./?tab=${encodeURIComponent(targetTab)}${azkarCat}`;

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if ('focus' in client) {
                    client.focus();
                    client.postMessage({
                        type: 'WESALUK_NOTIFICATION_CLICK',
                        payload: data
                    });
                    return;
                }
            }
            if (self.clients.openWindow) {
                return self.clients.openWindow(targetUrl);
            }
        })
    );
});
