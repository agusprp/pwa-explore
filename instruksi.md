Build a simple Progressive Web App (PWA) with a backend that supports web push notifications, NFC reading/writing, and GPS geolocation. Requirements:

## Frontend (PWA)
- Single-page app (HTML/CSS/JS, vanilla atau framework ringan)
- `manifest.json` lengkap (name, short_name, icons 192px & 512px, start_url, display: standalone, theme_color, background_color)
- Service worker (`sw.js`) yang menangani:
  - `install` & `activate` event (caching app shell untuk offline)
  - `push` event → tampilkan notifikasi via `self.registration.showNotification()`
  - `notificationclick` event → buka/fokus ke window app
- Installable (tampilkan prompt `beforeinstallprompt`)
- Indikator status untuk tiap fitur (notifikasi, NFC, GPS)

### Fitur Push Notification
- Tombol "Aktifkan Notifikasi": minta izin (`Notification.requestPermission()`), subscribe via `pushManager.subscribe()` dengan VAPID public key, kirim subscription ke backend
- Tampilkan status subscribed / belum

### Fitur NFC (Web NFC API)
- Cek dukungan browser (`'NDEFReader' in window`) — Web NFC hanya jalan di Chrome Android via HTTPS
- Tombol "Baca NFC": gunakan `NDEFReader.scan()`, tampilkan data tag (text/URL records) di UI, dan kirim hasil baca ke backend (`POST /nfc/scan`)
- Tombol "Tulis NFC": gunakan `NDEFReader.write()` untuk menulis text/URL ke tag
- Handle error & fallback message kalau tidak didukung

### Fitur GPS Location (Geolocation API)
- Tombol "Ambil Lokasi": gunakan `navigator.geolocation.getCurrentPosition()` (dengan `enableHighAccuracy: true`)
- Tampilkan latitude, longitude, accuracy di UI
- Opsi tracking real-time via `watchPosition()` (tombol start/stop)
- Kirim koordinat ke backend (`POST /location`)
- Tampilkan link ke Google Maps dari koordinat
- Handle permission denied & error (timeout, unavailable)

## Backend
- Node.js + Express
- Library `web-push` untuk push notification
- Generate & gunakan VAPID keys (jelaskan: `web-push generate-vapid-keys`)
- Endpoint:
  - `GET /vapidPublicKey` → kirim public key ke frontend
  - `POST /subscribe` → simpan subscription (in-memory atau file JSON, beri komentar untuk upgrade ke DB)
  - `POST /send` → kirim push ke semua subscriber (terima `title` & `body`)
  - `POST /nfc/scan` → terima & simpan data hasil baca NFC (sertakan timestamp)
  - `POST /location` → terima & simpan koordinat GPS (lat, lng, accuracy, timestamp), opsional kirim push notif balik sebagai konfirmasi
  - `GET /location/history` → tampilkan riwayat lokasi tersimpan
- Handle subscription expired/invalid (410 → hapus dari list)
- CORS enabled

## Tambahan
- File `.env` untuk VAPID keys & port
- `README.md` dengan: langkah setup, generate VAPID keys, run server, cara test tiap fitur (push, NFC, GPS), dan catatan kompatibilitas browser
- Struktur folder rapi (`/public` untuk frontend, `server.js` untuk backend)
- Komentar pada kode bagian penting
- **Catatan penting kompatibilitas:**
  - Semua fitur butuh HTTPS (atau localhost untuk testing) — sertakan opsi menjalankan server dengan HTTPS self-signed untuk test NFC/GPS di perangkat
  - Web NFC: hanya Chrome di Android
  - Geolocation: semua browser modern, butuh izin user
  - Push: semua browser modern kecuali iOS Safari versi lama

Pastikan kode lengkap, bisa langsung dijalankan, dan beri instruksi testing end-to-end untuk ketiga fitur.
baut folder masing2 yang rapi.
fontend, backend, user guide, program bisa jalan di docker