/* PWA frontend: service worker + Push, NFC, GPS.
   All API calls are relative -> the backend serves this app on the same origin. */

const $ = (id) => document.getElementById(id);
const setBadge = (el, text, cls) => {
  el.textContent = text;
  el.className = 'badge ' + cls;
};

// VAPID public key (base64url) -> Uint8Array for pushManager.subscribe.
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

// --------------------------------------------------------------------------
// Service worker registration
// --------------------------------------------------------------------------
let swRegistration = null;

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    $('swStatus').textContent = 'tidak didukung';
    return;
  }
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    $('swStatus').textContent = 'aktif';
  } catch (err) {
    $('swStatus').textContent = 'gagal: ' + err.message;
  }
}

// --------------------------------------------------------------------------
// Install prompt (beforeinstallprompt)
// --------------------------------------------------------------------------
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $('installBtn').hidden = false;
});
$('installBtn').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('installBtn').hidden = true;
});

// --------------------------------------------------------------------------
// PUSH
// --------------------------------------------------------------------------
async function refreshPushStatus() {
  const el = $('pushStatus');
  if (!('PushManager' in window) || !('Notification' in window)) {
    setBadge(el, 'tidak didukung', 'err');
    $('enablePushBtn').disabled = true;
    return;
  }
  if (!swRegistration) return;
  const sub = await swRegistration.pushManager.getSubscription();
  if (sub) setBadge(el, 'subscribed', 'ok');
  else if (Notification.permission === 'denied') setBadge(el, 'ditolak', 'err');
  else setBadge(el, 'belum subscribe', 'warn');
}

async function enablePush() {
  $('pushHint').textContent = '';
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      $('pushHint').textContent = 'Izin notifikasi ditolak.';
      await refreshPushStatus();
      return;
    }
    const { publicKey } = await fetch('/vapidPublicKey').then((r) => r.json());
    const sub = await swRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
    await fetch('/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sub),
    });
    await refreshPushStatus();
  } catch (err) {
    $('pushHint').textContent = 'Error: ' + err.message;
  }
}

async function sendTestPush() {
  $('pushHint').textContent = 'Mengirim…';
  try {
    const res = await fetch('/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test Push 🎉', body: 'Halo dari backend!' }),
    }).then((r) => r.json());
    $('pushHint').textContent = `Terkirim ke ${res.sent} subscriber.`;
  } catch (err) {
    $('pushHint').textContent = 'Error: ' + err.message;
  }
}

$('enablePushBtn').addEventListener('click', enablePush);
$('sendTestBtn').addEventListener('click', sendTestPush);

// --------------------------------------------------------------------------
// NFC (Web NFC -- Chrome Android over HTTPS only)
// --------------------------------------------------------------------------
const nfcSupported = 'NDEFReader' in window;

function initNfc() {
  const el = $('nfcStatus');
  if (!nfcSupported) {
    setBadge(el, 'tidak didukung', 'err');
    $('readNfcBtn').disabled = true;
    $('writeNfcBtn').disabled = true;
    return;
  }
  setBadge(el, 'siap', 'ok');
}

function showNfc(text) {
  const out = $('nfcOutput');
  out.hidden = false;
  out.textContent = text;
}

// DataView/ArrayBuffer -> "AB CD 12" hex string.
function toHex(dataView) {
  if (!dataView) return '';
  const bytes = new Uint8Array(dataView.buffer || dataView);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
}

// Extract every field Web NFC exposes for one NDEF record.
function parseRecord(record) {
  const data = record.data; // DataView (may be undefined for empty records)
  const hex = toHex(data);
  const byteLength = data ? data.byteLength : 0;

  let decoded = null;
  try {
    if (record.recordType === 'text') {
      decoded = new TextDecoder(record.encoding || 'utf-8').decode(data);
    } else if (record.recordType === 'url' || record.recordType === 'absolute-url') {
      decoded = new TextDecoder().decode(data);
    } else if (record.recordType === 'mime' && /^text\//.test(record.mediaType || '')) {
      decoded = new TextDecoder().decode(data);
    }
  } catch {
    decoded = null;
  }

  return {
    recordType: record.recordType, // text | url | mime | smart-poster | empty | unknown | external...
    mediaType: record.mediaType || null, // e.g. "application/json" for mime records
    id: record.id || null,
    encoding: record.encoding || null, // text records: utf-8 / utf-16
    lang: record.lang || null, // text records: "en", "id"...
    byteLength,
    value: decoded, // human-readable value if we could decode it
    hex, // raw payload bytes
  };
}

function renderNfc(serial, records) {
  const lines = [];
  lines.push('UID / Serial : ' + (serial || '(tidak tersedia)'));
  lines.push('Jumlah record: ' + records.length);

  // A tag with no real NDEF payload (single empty record, or none) is almost
  // always a non-NDEF card (e-money, transit, access, bank). Web NFC can only
  // expose its UID — the content needs a native Android app.
  const hasData = records.some((r) => r.recordType !== 'empty' && r.byteLength > 0);
  if (!hasData) {
    lines.push('');
    lines.push('⚠️  Kartu ini tidak punya data NDEF.');
    lines.push('   Kemungkinan kartu e-money / transit / akses / bank.');
    lines.push('   Web NFC hanya bisa membaca UID di atas; isi kartu');
    lines.push('   (saldo, dll.) hanya terbaca lewat aplikasi native Android.');
  }

  records.forEach((r, i) => {
    lines.push('');
    lines.push(`── Record #${i + 1} ──`);
    lines.push('  recordType : ' + r.recordType);
    if (r.mediaType) lines.push('  mediaType  : ' + r.mediaType);
    if (r.id) lines.push('  id         : ' + r.id);
    if (r.encoding) lines.push('  encoding   : ' + r.encoding);
    if (r.lang) lines.push('  lang       : ' + r.lang);
    lines.push('  size       : ' + r.byteLength + ' byte');
    if (r.value !== null) lines.push('  value      : ' + r.value);
    lines.push('  raw (hex)  : ' + (r.hex || '(kosong)'));
  });
  showNfc(lines.join('\n'));
}

async function readNfc() {
  try {
    const reader = new NDEFReader();
    await reader.scan();
    setBadge($('nfcStatus'), 'menunggu tag…', 'warn');
    showNfc('Dekatkan tag NFC ke perangkat…');

    reader.onreadingerror = () => {
      showNfc('Gagal membaca tag (tag tidak terbaca / bukan NDEF).');
      setBadge($('nfcStatus'), 'error', 'err');
    };
    reader.onreading = (event) => {
      const records = [...event.message.records].map(parseRecord);
      renderNfc(event.serialNumber, records);
      setBadge($('nfcStatus'), 'terbaca', 'ok');

      fetch('/nfc/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serialNumber: event.serialNumber, records }),
      });
    };
  } catch (err) {
    showNfc('Error: ' + err.message);
    setBadge($('nfcStatus'), 'error', 'err');
  }
}

async function writeNfc() {
  const text = $('nfcWriteInput').value.trim();
  if (!text) {
    showNfc('Isi teks atau URL dulu.');
    return;
  }
  try {
    const reader = new NDEFReader();
    const isUrl = /^https?:\/\//i.test(text);
    await reader.write({
      records: [isUrl ? { recordType: 'url', data: text } : { recordType: 'text', data: text }],
    });
    showNfc('Berhasil menulis ke tag: ' + text);
    setBadge($('nfcStatus'), 'tertulis', 'ok');
  } catch (err) {
    showNfc('Error: ' + err.message);
    setBadge($('nfcStatus'), 'error', 'err');
  }
}

$('readNfcBtn').addEventListener('click', readNfc);
$('writeNfcBtn').addEventListener('click', writeNfc);

// --------------------------------------------------------------------------
// GPS (Geolocation)
// --------------------------------------------------------------------------
const gpsSupported = 'geolocation' in navigator;
let watchId = null;

function initGps() {
  setBadge($('gpsStatus'), gpsSupported ? 'siap' : 'tidak didukung', gpsSupported ? 'ok' : 'err');
  if (!gpsSupported) {
    $('getLocationBtn').disabled = true;
    $('watchBtn').disabled = true;
  }
}

function showPosition(pos) {
  const { latitude, longitude, accuracy } = pos.coords;
  $('gpsOutput').hidden = false;
  $('lat').textContent = latitude.toFixed(6);
  $('lng').textContent = longitude.toFixed(6);
  $('acc').textContent = Math.round(accuracy);
  const link = $('mapsLink');
  link.href = `https://www.google.com/maps?q=${latitude},${longitude}`;
  link.hidden = false;

  fetch('/location', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat: latitude, lng: longitude, accuracy }),
  });
}

function gpsError(err) {
  const map = {
    1: 'Izin lokasi ditolak.',
    2: 'Lokasi tidak tersedia.',
    3: 'Timeout mengambil lokasi.',
  };
  setBadge($('gpsStatus'), 'error', 'err');
  $('gpsOutput').hidden = false;
  $('lat').textContent = map[err.code] || err.message;
}

const GPS_OPTS = { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 };

function getLocation() {
  setBadge($('gpsStatus'), 'mengambil…', 'warn');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      showPosition(pos);
      setBadge($('gpsStatus'), 'terambil', 'ok');
    },
    gpsError,
    GPS_OPTS
  );
}

function toggleWatch() {
  const btn = $('watchBtn');
  if (watchId === null) {
    watchId = navigator.geolocation.watchPosition(showPosition, gpsError, GPS_OPTS);
    btn.textContent = 'Stop Tracking';
    setBadge($('gpsStatus'), 'tracking…', 'warn');
  } else {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
    btn.textContent = 'Mulai Tracking';
    setBadge($('gpsStatus'), 'berhenti', 'ok');
  }
}

$('getLocationBtn').addEventListener('click', getLocation);
$('watchBtn').addEventListener('click', toggleWatch);

// --------------------------------------------------------------------------
// Boot
// --------------------------------------------------------------------------
(async function init() {
  await registerServiceWorker();
  await refreshPushStatus();
  initNfc();
  initGps();
})();
