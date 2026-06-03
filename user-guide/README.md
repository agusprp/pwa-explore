# PWA · Push · NFC · GPS — Panduan

Progressive Web App + backend Express yang mendemokan tiga API browser: **Web Push**, **Web NFC**, dan **Geolocation/GPS**.

## Struktur folder

```
pwa-pushnotif/
├─ frontend/            # PWA (HTML/CSS/JS vanilla)
│  ├─ index.html
│  ├─ manifest.json
│  ├─ sw.js             # service worker (offline + push)
│  ├─ css/style.css
│  ├─ js/app.js
│  └─ icons/            # dibuat oleh "npm run icons"
├─ backend/             # Express + web-push
│  ├─ server.js
│  ├─ generate-icons.js
│  ├─ Dockerfile
│  └─ .env.example
├─ user-guide/          # dokumen ini
└─ docker-compose.yml
```

> Backend menyajikan frontend pada origin yang sama, jadi tidak perlu repot konfigurasi CORS untuk aplikasinya sendiri (CORS tetap diaktifkan untuk akses dari origin lain).

---

## A. Menjalankan secara lokal (tanpa Docker)

Butuh **Node.js 18+**.

```bash
cd backend
cp .env.example .env          # Windows: copy .env.example .env
npm install
npm run vapid                 # 1) generate VAPID keys
```

Salin output `Public Key` & `Private Key` ke `backend/.env`:

```
VAPID_PUBLIC_KEY=BB....
VAPID_PRIVATE_KEY=xx....
```

Lalu buat ikon dan jalankan server:

```bash
npm run icons                 # 2) buat icon-192.png & icon-512.png
npm start                     # 3) jalankan -> http://localhost:3000
```

Buka **http://localhost:3000**. Di `localhost`, ketiga fitur bekerja tanpa HTTPS.

> Jika `.env` kosong, server tetap jalan dengan VAPID sementara (dicetak di log) — tapi subscription hangus tiap restart. Untuk persisten, isi `.env`.

---

## B. Menjalankan dengan Docker

```bash
# (opsional) generate VAPID keys dulu:
docker compose run --rm app npm run vapid
# salin hasilnya ke variabel lingkungan / file .env di root:
#   VAPID_PUBLIC_KEY=...   VAPID_PRIVATE_KEY=...

docker compose up --build     # -> http://localhost:3000
```

Data (subscriptions, lokasi, NFC) disimpan di `backend/data/` lewat volume, jadi bertahan antar restart.

---

## C. Testing di HP (HTTPS self-signed)

NFC dan GPS yang akurat butuh **secure context**. Di `localhost` aman, tapi membuka via IP LAN (mis. `http://192.168.x.x`) **tidak** dianggap secure — harus HTTPS.

1. Aktifkan HTTPS:
   - Lokal: set `USE_HTTPS=true` di `backend/.env`, lalu `npm start`.
   - Docker: ubah `USE_HTTPS: 'true'` di `docker-compose.yml`, lalu `docker compose up --build`.
   - Server otomatis membuat sertifikat self-signed di `backend/certs/` (tanpa perlu openssl).
2. Pastikan HP dan komputer di Wi-Fi yang sama. Cari IP LAN komputer (`ipconfig` / `ifconfig`).
3. Di HP buka `https://<IP-LAN>:3000`, **terima peringatan sertifikat** (Advanced → Proceed).

---

## D. Cara test tiap fitur (end-to-end)

### 🔔 Push Notification
1. Klik **Aktifkan Notifikasi** → izinkan. Badge berubah jadi `subscribed`.
2. Klik **Kirim Test Push** → notifikasi muncul (juga saat tab di-background).
3. Klik notifikasi → window app fokus/terbuka.
4. Manual via API:
   ```bash
   curl -X POST http://localhost:3000/send \
     -H "Content-Type: application/json" \
     -d '{"title":"Halo","body":"Pesan uji"}'
   ```
   Subscription kedaluwarsa (HTTP 410/404) otomatis dihapus dari daftar.

### 📇 NFC — **hanya Chrome di Android, via HTTPS**
- Browser lain menampilkan badge `tidak didukung` (cek `'NDEFReader' in window`).
1. **Baca NFC** → dekatkan tag → record text/URL tampil & dikirim ke `POST /nfc/scan`.
2. Isi kolom teks/URL → **Tulis NFC** → tempelkan tag untuk menulis.
3. Riwayat: `GET /nfc/history`.

### 📍 GPS Location
1. **Ambil Lokasi** → izinkan → lat/lng/akurasi tampil + link Google Maps; koordinat dikirim ke `POST /location` (memicu push konfirmasi bila ada subscriber).
2. **Mulai/Stop Tracking** → `watchPosition()` real-time.
3. Riwayat: `GET /location/history`.
4. Error ditangani: izin ditolak, timeout, tidak tersedia.

### 📲 Install PWA
Buka di Chrome/Edge (HTTPS atau localhost) → tombol **Install App** muncul (`beforeinstallprompt`) atau pakai menu "Install".

---

## E. Kontrak API backend

| Method | Endpoint            | Fungsi                                            |
| ------ | ------------------- | ------------------------------------------------- |
| GET    | `/vapidPublicKey`   | Kirim VAPID public key ke frontend                |
| POST   | `/subscribe`        | Simpan push subscription                          |
| POST   | `/send`             | Kirim push ke semua subscriber `{title, body}`    |
| POST   | `/nfc/scan`         | Simpan hasil baca NFC (+timestamp)                |
| GET    | `/nfc/history`      | Riwayat NFC                                       |
| POST   | `/location`         | Simpan koordinat `{lat,lng,accuracy}` (+timestamp)|
| GET    | `/location/history` | Riwayat lokasi                                    |

Penyimpanan: file JSON di `backend/data/` (lihat komentar di `server.js` untuk upgrade ke database).

---

## F. Kompatibilitas browser

| Fitur        | Dukungan                                                    |
| ------------ | ----------------------------------------------------------- |
| Push         | Semua browser modern (iOS Safari ≥ 16.4 / harus di-install) |
| Web NFC      | **Hanya Chrome Android**, wajib HTTPS                       |
| Geolocation  | Semua browser modern, butuh izin user                       |
| Service Worker / PWA | Semua browser modern, butuh secure context          |

**Catatan utama:** semua fitur butuh HTTPS kecuali di `localhost`. Inilah jebakan tersering — fitur diam-diam gagal saat diakses lewat IP LAN tanpa HTTPS.
