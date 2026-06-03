# Backend image. Build context is the repo root so we can copy the frontend too.
FROM node:22-alpine

WORKDIR /app

# Install backend deps first (better layer caching).
COPY backend/package.json backend/package-lock.json* ./backend/
RUN cd backend && npm install --omit=dev

# Copy source: backend code + the frontend it serves.
COPY backend ./backend
COPY frontend ./frontend

# Generate PWA icons at build time (no external deps needed).
RUN cd backend && npm run icons

WORKDIR /app/backend
EXPOSE 3000
CMD ["node", "server.js"]
