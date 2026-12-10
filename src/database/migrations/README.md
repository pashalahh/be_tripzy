# Migrasi database

File di folder ini dibuat OTOMATIS oleh `npm run migration:generate` (jangan ditulis tangan,
kecuali untuk perubahan data khusus lewat `npm run migration:create`).

Migrasi = catatan berurutan perubahan struktur database. Berbeda dengan `synchronize`,
migrasi tidak pernah menghapus data secara diam-diam dan bisa dibatalkan (`migration:revert`).

Perintah harian: lihat PANDUAN-UPDATE.md bagian "Migrasi TypeORM".
