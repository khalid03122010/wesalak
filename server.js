'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const webpush = require('web-push');
const cron = require('node-cron');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || __dirname;
const KEYS_FILE = path.join(DATA_DIR, 'vapid-keys.json');
const SUBS_FILE = path.join(DATA_DIR, 'subscriptions.json');
const FIRED_FILE = path.join(DATA_DIR, 'fired.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

// Load or auto-generate persistent VAPID keys (override via env vars on Render/Railway)
function loadOrCreateVapidKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY
    };
  }
  if (fs.existsSync(KEYS_FILE)) {
    return JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8'));
  }
  const generated = webpush.generateVAPIDKeys();
  fs.writeFileSync(KEYS_FILE, JSON.stringify(generated, null, 2));
  console.log('[Wesalak Push] Generated new VAPID keys ->', KEYS_FILE);
  return generated;
}

const vapidKeys = loadOrCreateVapidKeys();
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:support@wesalak.app';
webpush.setVapidDetails(VAPID_SUBJECT, vapidKeys.publicKey, vapidKeys.privateKey);

function readJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (e) {
    console.warn('[Wesalak Push] Failed reading', filePath, e.message);
  }
  return fallback;
}

function writeJson(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
  } catch (e) {
    console.error('[Wesalak Push] Failed writing', filePath, e.message);
  }
}

let subscriptions = readJson(SUBS_FILE, {});
let firedMap = readJson(FIRED_FILE, {});

function getLocalClock(timezone) {
  const tz = timezone || 'Asia/Kuwait';
  try {
    const now = new Date();
    const dateFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const timeFmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    return {
      dateKey: dateFmt.format(now),
      hhmm: timeFmt.format(now)
    };
  } catch (e) {
    const now = new Date();
    return {
      dateKey: now.toISOString().slice(0, 10),
      hhmm: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    };
  }
}

async function sendPushToEndpoint(endpoint, record, payloadObj) {
  try {
    await webpush.sendNotification(record.subscription, JSON.stringify(payloadObj), {
      TTL: 600,
      urgency: 'high'
    });
    return { ok: true };
  } catch (err) {
    const status = err && err.statusCode;
    console.warn('[Wesalak Push] Delivery failed', status, endpoint.slice(0, 48));
    // Remove dead/expired browser subscriptions
    if (status === 404 || status === 410) {
      delete subscriptions[endpoint];
      writeJson(SUBS_FILE, subscriptions);
    }
    return { ok: false, status };
  }
}

// Express API
const app = express();
app.use(cors());
app.use(express.json({ limit: '200kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'wesalak-push-server',
    subscribers: Object.keys(subscriptions).length,
    time: new Date().toISOString()
  });
});

app.get('/api/vapid-public-key', (_req, res) => {
  res.json({ publicKey: vapidKeys.publicKey });
});

app.post('/api/subscribe', (req, res) => {
  const { subscription, schedule, timezone } = req.body || {};
  if (!subscription || !subscription.endpoint || !subscription.keys) {
    return res.status(400).json({ ok: false, error: 'Invalid push subscription' });
  }
  const ep = subscription.endpoint;
  subscriptions[ep] = {
    subscription,
    schedule: schedule || {},
    timezone: timezone || 'Asia/Kuwait',
    updatedAt: Date.now()
  };
  writeJson(SUBS_FILE, subscriptions);
  res.json({ ok: true, subscribers: Object.keys(subscriptions).length });
});

app.post('/api/unsubscribe', (req, res) => {
  const { endpoint } = req.body || {};
  if (endpoint && subscriptions[endpoint]) {
    delete subscriptions[endpoint];
    writeJson(SUBS_FILE, subscriptions);
  }
  res.json({ ok: true });
});

app.post('/api/test-push', async (req, res) => {
  const { endpoint } = req.body || {};
  const record = endpoint ? subscriptions[endpoint] : null;
  if (!record) {
    return res.status(404).json({ ok: false, error: 'Subscription not found. Subscribe first.' });
  }
  const result = await sendPushToEndpoint(endpoint, record, {
    title: 'وصالك • اختبار إشعار الخلفية',
    body: 'تم ربط خادم الإشعارات بنجاح! ستصلك تنبيهات الصلاة والأذكار حتى والتطبيق مغلق ✓',
    tag: 'wesaluk-push-test',
    isAdhan: false
  });
  res.json(result);
});

const PRAYER_NAMES_AR = {
  Fajr: 'صلاة الفجر',
  Dhuhr: 'صلاة الظهر',
  Asr: 'صلاة العصر',
  Maghrib: 'صلاة المغرب',
  Isha: 'صلاة العشاء'
};

// Every minute: check all subscribers' exact prayer times & reminder alarms
cron.schedule('* * * * *', async () => {
  const entries = Object.entries(subscriptions);
  if (!entries.length) return;

  let firedChanged = false;

  for (const [endpoint, record] of entries) {
    const sched = record.schedule || {};
    const { dateKey, hhmm } = getLocalClock(record.timezone);

    // 1. Check prayer times
    if (sched.adhanEnabled && sched.muezzinKey !== 'silent' && sched.timings) {
      for (const [pKey, pLabel] of Object.entries(PRAYER_NAMES_AR)) {
        if (sched.timings[pKey] !== hhmm) continue;
        const fKey = `${dateKey}|${endpoint.slice(-20)}|prayer|${pKey}`;
        if (firedMap[fKey]) continue;
        firedMap[fKey] = Date.now();
        firedChanged = true;
        await sendPushToEndpoint(endpoint, record, {
          title: `وصالك • ${pLabel}`,
          body: `حان الآن موعد ${pLabel} — بصوت ${sched.muezzinName || 'المؤذن'}`,
          tag: `wesaluk-adhan-${pKey}`,
          isAdhan: true
        });
      }
    }

    // 2. Check custom reminder alarms
    if (sched.alarms && typeof sched.alarms === 'object') {
      for (const [aKey, cfg] of Object.entries(sched.alarms)) {
        if (!cfg || !cfg.enabled || cfg.time !== hhmm) continue;
        const fKey = `${dateKey}|${endpoint.slice(-20)}|alarm|${aKey}`;
        if (firedMap[fKey]) continue;
        firedMap[fKey] = Date.now();
        firedChanged = true;
        await sendPushToEndpoint(endpoint, record, {
          title: `وصالك • ${cfg.title || 'تذكير'}`,
          body: cfg.body || 'حان وقت الذكر والورد اليومي',
          tag: `wesaluk-alarm-${aKey}`,
          isAdhan: false
        });
      }
    }
  }

  // Prune entries older than 36 hours
  const cutoff = Date.now() - 36 * 60 * 60 * 1000;
  for (const [k, ts] of Object.entries(firedMap)) {
    if (ts < cutoff) {
      delete firedMap[k];
      firedChanged = true;
    }
  }
  if (firedChanged) writeJson(FIRED_FILE, firedMap);
});

app.listen(PORT, () => {
  console.log(`[Wesalak Push] Running on http://localhost:${PORT}`);
  console.log(`[Wesalak Push] Subscribers loaded: ${Object.keys(subscriptions).length}`);
});
