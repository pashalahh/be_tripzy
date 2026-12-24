import 'dotenv/config';
import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { DataSource } from 'typeorm';

// File ini HANYA dipakai oleh perintah migrasi (TypeORM CLI), bukan oleh aplikasi Nest.
// Aplikasi tetap memakai konfigurasi di app.module.ts.

const currentDir = dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/');
const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js';

// Mem-parsing nomor port PostgreSQL dari env dengan fallback aman ke 5432 jika kosong/tidak valid
function parsePort(raw: string | undefined, fallback = 5432): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : fallback;
}

export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST?.trim(),
  port: parsePort(process.env.DB_PORT, 5432),
  username: process.env.DB_USERNAME?.trim(),
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE?.trim(),
  // Database online (Neon) wajib SSL dengan verifikasi sertifikat
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false,

  // Eksplisit false agar struktur tabel selalu dikelola lewat migrasi, bukan synchronize
  synchronize: false,

  // Batas waktu koneksi agar proses migrasi saat startup Docker tidak menggantung tanpa batas
  extra: {
    connectionTimeoutMillis: 15_000,
  },

  // Semua *.entity.ts (dev) atau *.entity.js (hasil build di Docker/VM)
  entities: [`${currentDir}/../**/*.entity.${ext}`],
  migrations: [`${currentDir}/migrations/*.${ext}`],

  // Riwayat migrasi yang sudah dijalankan dicatat di tabel ini
  migrationsTableName: 'typeorm_migrations',
});