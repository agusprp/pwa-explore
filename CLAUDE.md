# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Current state

Built per `instruksi.md` (the original Indonesian/English spec). Frontend PWA + Express backend + Docker + user guide are all in place and verified working.

## Build/run commands

```bash
cd backend
npm install
npm run vapid     # generate VAPID keys -> paste into backend/.env
npm run icons     # (re)generate frontend/icons/*.png (no external deps)
npm start         # serve on http://localhost:3000
```

Docker: `docker compose up --build` from the repo root (build context is the root; `backend/Dockerfile` copies both `backend/` and `frontend/`). Set `USE_HTTPS=true` (env or compose) for self-signed HTTPS — required to test NFC/GPS on a real phone over the LAN.

## What this project is

A Progressive Web App (PWA) plus a Node.js/Express backend that exercises three browser capabilities together: **Web Push notifications**, **Web NFC** (read/write), and **Geolocation/GPS**. The point of the project is the integration of these three browser APIs with a push backend — not any single feature.

## Structure

- `frontend/` — vanilla HTML/CSS/JS SPA, `manifest.json`, `sw.js`, `icons/` (generated)
- `backend/` — `server.js` (Express + web-push), `generate-icons.js`, `Dockerfile`, `.env.example`
- `user-guide/` — `README.md` with setup + end-to-end testing per feature
- `docker-compose.yml` at the root

Key architectural choice: **the backend serves the frontend as static files on the same origin** (`express.static('../frontend')`), so the PWA needs no CORS for its own API calls. CORS is still enabled for other origins. The service worker is served with `Cache-Control: no-cache` so updates ship.

## Backend API contract

The frontend depends on these exact endpoints, so keep them stable:

- `GET  /vapidPublicKey` — returns the VAPID public key for the frontend to subscribe with
- `POST /subscribe` — store a push subscription
- `POST /send` — push to **all** subscribers; body `{ title, body }`
- `POST /nfc/scan` — store NFC read results (add a server-side timestamp)
- `POST /location` — store GPS `{ lat, lng, accuracy }` (add timestamp); may optionally push a confirmation notification back
- `GET  /location/history` — return stored locations

Also live: `GET /nfc/history`. Storage is JSON files in `backend/data/` (loaded on boot, written on change; `load()`/`save()` helpers in `server.js` are the seam for a real DB). On push send, a `404`/`410` from the push service means the subscription is gone — it's filtered out and the file rewritten.

## Critical constraints (these drive most of the design)

- **HTTPS is mandatory** for all three features, except on `localhost`. To test NFC/GPS on a real device you must serve over HTTPS — provide a self-signed HTTPS option for the server. This is the single biggest gotcha: features silently fail to initialize on plain HTTP over a LAN IP.
- **Web NFC works only in Chrome on Android.** Always feature-detect with `'NDEFReader' in window` and provide a fallback message elsewhere.
- **Push** works in all modern browsers except old iOS Safari; **Geolocation** is universal but permission-gated.
- The service worker must handle `install`/`activate` (app-shell caching for offline), `push` (call `self.registration.showNotification()`), and `notificationclick` (focus/open the app window).

## VAPID keys

Push requires VAPID keys. Generate with `npm run vapid` and put them in `backend/.env` (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`). If absent, `server.js` generates an ephemeral pair at boot and logs it — convenient, but every restart invalidates existing subscriptions, so set them in `.env` for anything real.
