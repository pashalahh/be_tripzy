import 'dotenv/config';
import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { DataSource } from 'typeorm';

// File ini HANYA dipakai oleh perintah migrasi (TypeORM CLI), bukan oleh aplikasi Nest.
// Aplikasi tetap memakai konfigurasi di app.module.ts.

// Folder file ini (versi ESM dari __dirname). Garis miring dibalik agar pola glob benar di Windows.
const currentDir = dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/');

// Dijalankan dari TypeScript (npm run migration:...) -> ekstensi ts.
// Dijalankan dari hasil build (di Docker/VM)         -> ekstensi js.
const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js';

export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  // Database online (Neon) wajib SSL
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : false,

  // Semua *.entity.ts di bawah folder src (atau dist)
  entities: [`${currentDir}/../**/*.entity.${ext}`],
  migrations: [`${currentDir}/migrations/*.${ext}`],

  // Riwayat migrasi yang sudah dijalankan dicatat di tabel ini
  migrationsTableName: 'typeorm_migrations',
});
