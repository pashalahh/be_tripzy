#!/bin/sh
# Menghentikan script seketika jika ada perintah (mis. migrasi) yang gagal
set -eu

# Menjalankan migrasi TypeORM otomatis saat container start.
# Bisa dimatikan dengan env RUN_MIGRATIONS=false (mis. jika memakai >1 replica container API).
run_migrations() {
  if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
    echo "[entrypoint] Menjalankan migrasi database..."
    node node_modules/typeorm/cli.js -d dist/database/data-source.js migration:run
  else
    echo "[entrypoint] RUN_MIGRATIONS=false, melewati migrasi otomatis."
  fi
}

run_migrations

# Menggunakan exec agar Node.js menggantikan shell dan menerima sinyal SIGTERM secara langsung (graceful shutdown)
exec "$@"