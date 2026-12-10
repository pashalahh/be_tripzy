#!/usr/bin/env bash
# Backup Tripzy: database + file unggahan (foto, dokumen). Jalankan dari mana saja:
#   ./deploy/scripts/backup.sh
# Hasil: ~/tripzy-backups/db-<waktu>.sql.gz dan storage-<waktu>.tar.gz. File lebih dari 7 hari dihapus otomatis.
set -euo pipefail

cd "$(dirname "$0")/../.."            # folder proyek (tempat docker-compose.prod.yml)
COMPOSE="docker compose -f docker-compose.prod.yml"
DIR="${BACKUP_DIR:-$HOME/tripzy-backups}"
KEEP_DAYS="${KEEP_DAYS:-7}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DIR"

# Ditulis ke file sementara dulu, baru diberi nama asli jika SEMUA langkah berhasil.
# Jadi backup yang gagal di tengah jalan tidak pernah tampak seperti backup yang sah.
tmp_db="$DIR/.db-$STAMP.tmp"
tmp_st="$DIR/.storage-$STAMP.tmp"
trap 'rm -f "$tmp_db" "$tmp_st"' EXIT

# 1) Database. --clean --if-exists: hasilnya bisa dipulihkan di atas database yang sudah berisi.
$COMPOSE exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" --clean --if-exists --no-owner "$POSTGRES_DB"' | gzip > "$tmp_db"
gzip -t "$tmp_db"                      # pastikan arsipnya utuh

# 2) File unggahan (dokumen verifikasi Biro, foto)
$COMPOSE exec -T api tar czf - -C /app storage > "$tmp_st"
gzip -t "$tmp_st"

mv "$tmp_db" "$DIR/db-$STAMP.sql.gz"
mv "$tmp_st" "$DIR/storage-$STAMP.tar.gz"

# 3) Buang backup lama
find "$DIR" -maxdepth 1 -type f \( -name 'db-*.sql.gz' -o -name 'storage-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete

echo "Backup selesai: $DIR/db-$STAMP.sql.gz ($(du -h "$DIR/db-$STAMP.sql.gz" | cut -f1)), storage-$STAMP.tar.gz"
