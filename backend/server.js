/**
 * PWA Push/NFC/GPS backend
 * --------------------------------------------------------------------------
 * Express server that:
 *   - serves the PWA frontend (single origin -> no CORS issues for the app)
 *   - exposes the Web Push / NFC / Geolocation API contract
 *
 * Persistence is intentionally simple (JSON files in ./data). Each store is
 * loaded on boot and written back on every change. To upgrade to a real
 * database, replace the load()/save() helpers and the in-memory arrays with
 * your DB driver of choice (e.g. Postgres, MongoDB, Redis).
 * --------------------------------------------------------------------------
 */

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const express = require('express');
const cors = require('cors');
const webpush = require('web-push');

const PORT = process.env.PORT || 3000;
const USE_HTTPS = String(process.env.USE_HTTPS).toLowerCase() === 'true';

// --------------------------------------------------------------------------
// VAPID keys
// Generate a persistent pair with:  npm run vapid   (web-push generate-vapid-keys)
// then copy them into backend/.env. If none are configured we generate an
// ephemeral pair so the server still boots -- but every restart invalidates
// existing subscriptions, so this is for first-run convenience only.
// --------------------------------------------------------------------------
let VAPID_PUBLIC = process.env.VAPID_PUBLIC_KEY;
let VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY;

if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
  const keys = webpush.generateVAPIDKeys();
  VAPID_PUBLIC = keys.publicKey;
  VAPID_PRIVATE = keys.privateKey;
  console.warn(
    '\n[VAPID] No keys in .env -- generated an EPHEMERAL pair.\n' +
      '        Subscriptions will break on restart. To persist, add to backend/.env:\n' +
      `        VAPID_PUBLIC_KEY=${VAPID_PUBLIC}\n` +
      `        VAPID_PRIVATE_KEY=${VAPID_PRIVATE}\n`
  );
}

const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@example.com';
webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

// --------------------------------------------------------------------------
// Tiny JSON-file persistence layer (swap out for a DB later)
// --------------------------------------------------------------------------
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

function load(name, fallback) {
  const file = path.join(DATA_DIR, name);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function save(name, value) {
  fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(value, null, 2));
}

let subscriptions = load('subscriptions.json', []); // array of PushSubscription
let locations = load('locations.json', []); // array of {lat,lng,accuracy,timestamp}
let nfcScans = load('nfc.json', []); // array of {records,timestamp}

// --------------------------------------------------------------------------
// App
// --------------------------------------------------------------------------
const app = express();
app.use(cors());
app.use(express.json());

// Serve the PWA. Frontend lives one level up from the backend folder.
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');
app.use(
  express.static(FRONTEND_DIR, {
    setHeaders(res, filePath) {
      // The service worker must not be cached, or updates won't ship.
      if (filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

// --- Push ------------------------------------------------------------------

// Frontend fetches this to call pushManager.subscribe({ applicationServerKey })
app.get('/vapidPublicKey', (_req, res) => {
  res.json({ publicKey: VAPID_PUBLIC });
});

// Store a browser push subscription (de-duplicated by endpoint).
app.post('/subscribe', (req, res) => {
  const sub = req.body;
  if (!sub || !sub.endpoint) {
    return res.status(400).json({ error: 'invalid subscription' });
  }
  if (!subscriptions.some((s) => s.endpoint === sub.endpoint)) {
    subscriptions.push(sub);
    save('subscriptions.json', subscriptions);
  }
  res.status(201).json({ ok: true, count: subscriptions.length });
});

// Send a push to every subscriber. Body: { title, body, url? }
app.post('/send', async (req, res) => {
  const title = req.body.title || 'Notifikasi';
  const body = req.body.body || '';
  const payload = JSON.stringify({ title, body, url: req.body.url || '/' });

  const results = await Promise.allSettled(
    subscriptions.map((sub) => webpush.sendNotification(sub, payload))
  );

  // Drop subscriptions the push service reports as gone (404/410).
  const before = subscriptions.length;
  subscriptions = subscriptions.filter((sub, i) => {
    const r = results[i];
    if (r.status === 'rejected') {
      const code = r.reason && r.reason.statusCode;
      if (code === 404 || code === 410) return false;
    }
    return true;
  });
  if (subscriptions.length !== before) save('subscriptions.json', subscriptions);

  const sent = results.filter((r) => r.status === 'fulfilled').length;
  res.json({ ok: true, sent, removed: before - subscriptions.length, total: subscriptions.length });
});

// --- NFC -------------------------------------------------------------------

// Store the result of an NFC tag read. Server stamps the time.
app.post('/nfc/scan', (req, res) => {
  const entry = {
    records: req.body.records || req.body, // [{recordType, data}] or raw
    serialNumber: req.body.serialNumber || null,
    timestamp: new Date().toISOString(),
  };
  nfcScans.push(entry);
  save('nfc.json', nfcScans);
  res.status(201).json({ ok: true, entry });
});

app.get('/nfc/history', (_req, res) => res.json(nfcScans));

// --- GPS -------------------------------------------------------------------

// Store a GPS coordinate. Optionally push a confirmation back to subscribers.
app.post('/location', async (req, res) => {
  const { lat, lng, accuracy } = req.body;
  if (typeof lat !== 'number' || typeof lng !== 'number') {
    return res.status(400).json({ error: 'lat and lng (numbers) required' });
  }
  const entry = { lat, lng, accuracy: accuracy ?? null, timestamp: new Date().toISOString() };
  locations.push(entry);
  save('locations.json', locations);

  // Optional confirmation push (fire-and-forget).
  if (subscriptions.length) {
    const payload = JSON.stringify({
      title: 'Lokasi diterima',
      body: `${lat.toFixed(5)}, ${lng.toFixed(5)} (±${entry.accuracy ?? '?'}m)`,
      url: `https://www.google.com/maps?q=${lat},${lng}`,
    });
    Promise.allSettled(subscriptions.map((s) => webpush.sendNotification(s, payload)));
  }

  res.status(201).json({ ok: true, entry });
});

app.get('/location/history', (_req, res) => res.json(locations));

// --------------------------------------------------------------------------
// Start server (HTTP, or HTTPS with a self-signed cert for device testing)
// NFC/GPS/Push all require a secure context: HTTPS, or localhost over HTTP.
// To test on a phone over the LAN you MUST use HTTPS -> set USE_HTTPS=true.
// --------------------------------------------------------------------------
function start() {
  if (!USE_HTTPS) {
    http.createServer(app).listen(PORT, () => {
      console.log(`HTTP  -> http://localhost:${PORT}`);
      console.log('Note: NFC/GPS/Push work on localhost, but a phone on your LAN needs HTTPS.');
    });
    return;
  }

  const certDir = path.join(__dirname, 'certs');
  const keyPath = path.join(certDir, 'key.pem');
  const certPath = path.join(certDir, 'cert.pem');

  if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
    // Generate a self-signed cert so HTTPS works without openssl installed.
    const selfsigned = require('selfsigned');
    const pems = selfsigned.generate([{ name: 'commonName', value: 'localhost' }], {
      days: 365,
      keySize: 2048,
      extensions: [
        {
          name: 'subjectAltName',
          altNames: [
            { type: 2, value: 'localhost' },
            { type: 7, ip: '127.0.0.1' },
          ],
        },
      ],
    });
    fs.mkdirSync(certDir, { recursive: true });
    fs.writeFileSync(keyPath, pems.private);
    fs.writeFileSync(certPath, pems.cert);
    console.log('[HTTPS] Generated self-signed cert in backend/certs/');
  }

  https
    .createServer({ key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }, app)
    .listen(PORT, () => {
      console.log(`HTTPS -> https://localhost:${PORT}`);
      console.log('On a phone: open https://<your-LAN-IP>:' + PORT + ' and accept the cert warning.');
    });
}

start();
