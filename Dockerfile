# ---- Tahap 1: build (butuh devDependencies untuk compile TypeScript) ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- Tahap 2: image akhir (kecil, hanya yang dibutuhkan saat berjalan) ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
# bcrypt memakai modul native: npm ci di image ini mengambil binary yang sesuai Alpine
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist

# Folder dokumen privat, dimiliki user "node" (bukan root)
RUN mkdir -p /app/storage/private && chown -R node:node /app
USER node

EXPOSE 3000
# Saat container start: jalankan migrasi yang belum dijalankan, lalu start aplikasi.
# Jika tidak ada migrasi baru, langkah pertama selesai tanpa mengubah apa pun.
CMD ["sh", "-c", "node node_modules/typeorm/cli.js -d dist/database/data-source.js migration:run && node dist/main.js"]
