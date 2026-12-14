# ---- Tahap 1: build (butuh devDependencies untuk compile TypeScript) ----
# Node 24: dibutuhkan @firebase/util (engines >= 24.12) dan membawa npm 11 yang menyelesaikan
# dependensi proyek ini dengan benar (npm 10 bawaan Node 22 gagal membuat package-lock baru).
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- Tahap 2: image akhir (kecil, hanya yang dibutuhkan saat berjalan) ----
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
# argon2 memakai modul native, tetapi paketnya SUDAH membawa binary siap pakai untuk Alpine (musl)
# x64 / arm64 / armv7, jadi TIDAK perlu python3/make/g++. npm ci di image ini otomatis memakai binary itu.
# Jika suatu saat build gagal dengan pesan "node-gyp ... not found" (arsitektur tidak umum), pasang alat
# kompilasi HANYA sementara: ganti baris RUN di bawah dengan
#   RUN apk add --no-cache --virtual .build-deps python3 make g++ \
#       && npm ci --omit=dev && npm cache clean --force \
#       && apk del .build-deps
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist

# Folder dokumen privat, dimiliki user "node" (bukan root)
RUN mkdir -p /app/storage/private && chown -R node:node /app
USER node

EXPOSE 3000
# Saat container start: jalankan migrasi yang belum dijalankan, lalu start aplikasi.
# Jika tidak ada migrasi baru, langkah pertama selesai tanpa mengubah apa pun.
CMD ["sh", "-c", "node node_modules/typeorm/cli.js -d dist/database/data-source.js migration:run && node dist/main.js"]
