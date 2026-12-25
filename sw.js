const STATIC_CACHE = 'wesalak-assets-v33';
const AUDIO_CACHE_PREFIX = 'wesaluk-audio';
const CORE_FILES = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-192-maskable.png',
  './icon-512-maskable.png',
  './apple-touch-icon.png',
  './wesalak-logo.png',
  './badge-96.png'
];

const IDB_NAME = 'wesaluk_offline_vault_v1';
const IDB_KV_STORE = 'kv';
const NOTIF_SCHEDULE_KEY = 'notif_schedule';
const NOTIF_FIRED_KEY = 'notif_fired_map';

function openVaultDB() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains('pages')) {
          db.createObjectStore('pages', { keyPath: 'page' });
        }
        if (!db.objectStoreNames.contains(IDB_KV_STORE)) {
          db.createObjectStore(IDB_KV_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = (ev) => resolve(ev.target.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

async function idbGet(key) {
  const db = await openVaultDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_KV_STORE, 'readonly');
      const req = tx.objectStore(IDB_KV_STORE).get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

async function idbSet(key, value) {
  const db = await openVaultDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_KV_STORE, 'readwrite');
      tx.objectStore(IDB_KV_STORE).put({ key, value });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (e) {
      resolve(false);
    }
  });
}

function getDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function parseMinutes(hhmm) {
  if (typeof hhmm !== 'string' || !hhmm.includes(':')) return null;
  const parts = hhmm.split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

async function showWesalakSWNotification(title, body, tag, isAdhan) {
  return self.registration.showNotification(title, {
    body,
    icon: './icon-192.png',
    badge: './badge-96.png',
    dir: 'rtl',
    lang: 'ar',
    tag: tag || (isAdhan ? 'wesaluk-adhan' : 'wesaluk-reminder'),
    renotify: true,
    requireInteraction: Boolean(isAdhan),
    vibrate: isAdhan ? [220, 100, 220, 100, 220] : [140, 80, 140],
    data: { url: './index.html', isAdhan: Boolean(isAdhan) }
  });
}

async function checkAndFireScheduledNotifications() {
  const schedule = await idbGet(NOTIF_SCHEDULE_KEY);
  if (!schedule) return;

  const now = new Date();
  const dateKey = getDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const firedMap = (await idbGet(NOTIF_FIRED_KEY)) || {};
  let changed = false;

  // Clean old date keys so the map stays tiny
  Object.keys(firedMap).forEach((k) => {
    if (!k.startsWith(dateKey)) {
      delete firedMap[k];
      changed = true;
    }
  });

  // Check prayer times (allow a 12-minute window for OS-batched PeriodicSync wakes)
  if (schedule.adhanEnabled && schedule.muezzinKey !== 'silent' && schedule.timings) {
    const prayerNames = {
      Fajr: 'صلاة الفجر',
      Dhuhr: 'صلاة الظهر',
      Asr: 'صلاة العصر',
      Maghrib: 'صلاة المغرب',
      Isha: 'صلاة العشاء'
    };
    const mName = schedule.muezzinName || 'المؤذن';
    for (const [pKey, pLabel] of Object.entries(prayerNames)) {
      const pTime = schedule.timings[pKey];
      const targetMin = parseMinutes(pTime);
      if (targetMin === null) continue;
      const delta = nowMinutes - targetMin;
      const firedKey = `${dateKey}_prayer_${pKey}`;
      if (delta >= 0 && delta <= 12 && !firedMap[firedKey]) {
        firedMap[firedKey] = true;
        changed = true;
        await showWesalakSWNotification(
          `وصالك • ${pLabel}`,
          `حان الآن موعد ${pLabel} — بصوت ${mName}`,
          `wesaluk-adhan-${pKey}`,
          true
        );
      }
    }
  }

  // Check custom reminder alarms
  if (schedule.alarms && typeof schedule.alarms === 'object') {
    for (const [alarmKey, cfg] of Object.entries(schedule.alarms)) {
      if (!cfg || !cfg.enabled || !cfg.time) continue;
      const targetMin = parseMinutes(cfg.time);
      if (targetMin === null) continue;
      const delta = nowMinutes - targetMin;
      const firedKey = `${dateKey}_alarm_${alarmKey}`;
      if (delta >= 0 && delta <= 12 && !firedMap[firedKey]) {
        firedMap[firedKey] = true;
        changed = true;
        await showWesalakSWNotification(
          `وصالك • ${cfg.title || 'تذكير'}`,
          cfg.body || 'حان وقت الذكر والورد اليومي',
          `wesaluk-alarm-${alarmKey}`,
          false
        );
      }
    }
  }

  if (changed) {
    await idbSet(NOTIF_FIRED_KEY, firedMap);
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(STATIC_CACHE)
      .then((c) => c.addAll(CORE_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== STATIC_CACHE && !k.startsWith(AUDIO_CACHE_PREFIX))
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
      .then(() => checkAndFireScheduledNotifications().catch(() => {}))
  );
});

self.addEventListener('message', (e) => {
  const msg = e.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'SYNC_NOTIFICATION_SCHEDULE' && msg.payload) {
    e.waitUntil(
      idbSet(NOTIF_SCHEDULE_KEY, msg.payload)
        .then(() => checkAndFireScheduledNotifications())
        .catch(() => {})
    );
  } else if (msg.type === 'CHECK_NOTIFICATIONS_NOW') {
    e.waitUntil(checkAndFireScheduledNotifications().catch(() => {}));
  }
});

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'wesalak-prayer-check') {
    e.waitUntil(checkAndFireScheduledNotifications().catch(() => {}));
  }
});

self.addEventListener('sync', (e) => {
  if (e.tag === 'wesalak-prayer-sync') {
    e.waitUntil(checkAndFireScheduledNotifications().catch(() => {}));
  }
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) return c.focus();
      }
      return clients.openWindow('./index.html');
    })
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const isCoreShell = e.request.mode === 'navigate'
    || url.pathname.endsWith('/index.html')
    || url.pathname.endsWith('/app.js')
    || url.pathname.endsWith('/style.css')
    || url.pathname.endsWith('/manifest.webmanifest')
    || url.pathname.endsWith('/badge-96.png');

  if (isCoreShell) {
    e.respondWith(
      fetch(e.request)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(e.request, copy));
          }
          return resp;
        })
        .catch(() => caches.match(e.request))
    );
    return;
  }

  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});

self.addEventListener('push', (e) => {
  let data = { title: 'وصالك', body: 'تذكير من تطبيق وصالك', isAdhan: false };
  try {
    if (e.data) data = Object.assign(data, e.data.json());
  } catch (err) {
    if (e.data) data.body = e.data.text();
  }
  e.waitUntil(
    showWesalakSWNotification(data.title, data.body, data.tag, Boolean(data.isAdhan))
  );
});
