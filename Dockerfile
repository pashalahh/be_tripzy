# ---- Tahap 1: build (butuh devDependencies untuk compile TypeScript) ----
FROM node:24-alpine AS build
WORKDIR /app

# Salin manifest dependensi dulu agar layer npm ci di-cache selama package-lock.json tidak berubah
COPY package*.json ./
RUN npm ci

# Salin source code lalu compile ke /app/dist
COPY . .
RUN npm run build

# ---- Tahap 2: image produksi (kecil, aman, dan mendukung graceful shutdown) ----
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

# Pasang tini sebagai PID 1 init agar sinyal SIGTERM diteruskan ke Node.js dan proses zombie dibersihkan
RUN apk add --no-cache tini

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Salin hasil build tetap milik root:root (read-only bagi user runtime "node")
COPY --from=build /app/dist ./dist

# Salin script entrypoint, bersihkan line-ending Windows (\r\n -> \n), lalu beri izin eksekusi
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh \
    && chmod 755 /usr/local/bin/docker-entrypoint.sh

# Hanya direktori upload privat yang diberi izin tulis untuk user "node"
RUN mkdir -p /app/storage/private \
    && chown -R node:node /app/storage/private

USER node
EXPOSE 3000

# Healthcheck bawaan image memakai fetch Node.js (selaras dengan docker-compose)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "dist/main.js"]