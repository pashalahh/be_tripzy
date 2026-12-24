# Dokumentasi TRIPZY: Authentication, JWT, Database-Driven RBAC, dan ABAC dengan CASL

TRIPZY adalah platform Open Trip dan Custom Trip cerdas wilayah Jawa–Bali. Aplikasi mobile (Flutter) terhubung ke backend NestJS dan PostgreSQL. Dokumen ini menjelaskan sistem autentikasi dan otorisasinya:

1. **Password Hashing**: menyimpan password dan OTP dengan aman.
2. **JWT Authentication**: memverifikasi identitas pengguna.
3. **Database-Driven RBAC**: mengatur akses berdasarkan role dan permission dari database.
4. **CASL ABAC**: mengatur akses berdasarkan kepemilikan data.
5. **Role & Permission Management**: mengelola hak akses melalui API.
6. **Testing dan Security**: menguji alur login, hak akses, dan keamanan.

Peran pengguna terdiri dari **Wisatawan**, **Biro Perjalanan**, dan **Admin Platform** (dengan tingkatan `ADMIN`).

---

## Gambaran Arsitektur Sistem

```mermaid
flowchart TD
    C["Client: Flutter / Postman"] --> API["NestJS API: Throttler, Controller, Guard, Service"]
    API --> AuthN["Authentication: JWT, Refresh Token, Argon2id"]
    API --> AuthZ["Authorization: Roles, Permission, CASL, Kepemilikan"]
    AuthN --> DB[("PostgreSQL + TypeORM")]
    AuthZ --> DB
```

Alur sistem:

1. Pengguna login menggunakan email dan password.
2. Server memeriksa batas percobaan gagal, lalu memverifikasi password.
3. Server memberikan **access token** (JWT, 15 menit) dan **refresh token** (30 hari).
4. Client mengirim access token pada setiap request terlindungi.
5. `AuthGuard` memvalidasi JWT dan memastikan akun masih aktif di database.
6. `RolesGuard` memeriksa jenis akun.
7. `PermissionsGuard` memeriksa kode permission.
8. CASL atau service memeriksa kepemilikan data.
9. Jika seluruh aturan terpenuhi, request diproses.

---

## Konsep Dasar: Authentication dan Authorization

| Konsep | Pertanyaan yang Dijawab | Contoh pada TRIPZY |
| :--- | :--- | :--- |
| Authentication | Siapa Anda? | Apakah email dan password benar? |
| Authorization | Apa yang boleh Anda lakukan? | Apakah Anda boleh memproses refund? |
| RBAC | Role apa yang Anda miliki? | `ADMIN`, `BIRO`, `WISATAWAN` |
| Permission | Aksi apa yang diperbolehkan? | `refund.process`, `rating.reply` |
| ABAC | Apakah kondisi tertentu terpenuhi? | Biro hanya membalas ulasan atas trip miliknya |

**Contoh:** Biro Bromo Jaya berhasil login (authentication). Akunnya memiliki permission `rating.reply`. Saat ia membalas ulasan milik Biro lain, CASL membandingkan `trip.bureauId` dengan ID bironya. Karena berbeda, akses ditolak.

### Status HTTP

| Status | Arti pada TRIPZY |
| :--- | :--- |
| `200 OK` | Request berhasil, termasuk login, refresh, dan logout |
| `201 Created` | Data dibuat (registrasi) |
| `400 Bad Request` | Validasi gagal atau OTP salah |
| `401 Unauthorized` | Belum login, token tidak valid, atau kredensial salah |
| `403 Forbidden` | Tidak memiliki akses |
| `404 Not Found` | Data tidak ada, atau disembunyikan demi keamanan |
| `409 Conflict` | Email sudah dipakai atau melanggar aturan bisnis |
| `429 Too Many Requests` | Akun terkunci sementara atau melewati rate limit |

### Format Respons

```json
{ "success": true, "message": "Login berhasil", "statusCode": 200, "data": {} }
```

```json
{
  "success": false,
  "statusCode": 401,
  "errorCode": "INVALID_CREDENTIALS",
  "message": "Email atau password salah",
  "path": "/auth/login",
  "timestamp": "2026-12-17T03:00:00.000Z"
}
```

Client sebaiknya menentukan perilaku berdasarkan `errorCode`, bukan teks `message`.

---

## Desain Database RBAC

TRIPZY menggunakan PostgreSQL dan TypeORM.

### a. Fungsi Setiap Tabel

| Tabel | Kolom Utama | Fungsi |
| :--- | :--- | :--- |
| `users` | `id`, `name`, `email`, `phone`, `password_hash`, `role`, `is_active`, `deleted_at` | Akun pengguna |
| `bureaus` | `user_id`, status verifikasi, profil perusahaan | Profil Biro |
| `roles` | `name`, `base_role`, `is_system`, `is_active` | Kelompok hak akses |
| `permissions` | `code`, `action`, `subject`, `conditions`, `inverted` | Daftar kemampuan |
| `user_roles` | `user_id`, `role_id`, `assigned_by` | Relasi pengguna dan role |
| `role_permissions` | `role_id`, `permission_id` | Relasi role dan permission |
| `permission_audit_logs` | `actor_id`, `action`, `target_type`, `target_id`, `detail` | Jejak perubahan RBAC |
| `refresh_tokens` | `user_id`, `token_hash`, `expires_at`, `revoked` | Sesi login |
| `password_reset_tokens` | `user_id`, `otp_hash`, `expires_at`, `attempts`, `used_at` | OTP lupa password |
| `login_logs` | `email`, `success`, `reason`, `ip_address`, `user_agent` | Riwayat login dan dasar penguncian |

`user_roles` dan `role_permissions` dipisahkan karena relasinya *many-to-many*.

### b. Contoh Data

**Tabel `roles`**

| name | base_role | is_system |
| :--- | :--- | :--- |
| ADMIN | ADMIN | true |
| BIRO | BIRO | true |
| WISATAWAN | WISATAWAN | true |

**Tabel `permissions`**

| code | action | subject | conditions |
| :--- | :--- | :--- | :--- |
| `user.read` | read | User | null |
| `rating.reply` | reply | Rating | `{"trip.bureauId": "${bureau.id}"}` |
| `booking.read_own` | read | Booking | `{"userId": "${user.id}"}` |

### c. Format Permission

`code` berupa string ringkas untuk guard (`rating.reply`). Pasangan `action` + `subject` dipakai oleh CASL. Nilai `conditions` hanya berisi data dan placeholder yang diisi secara eksplisit oleh backend; tidak ada ekspresi dari database yang dieksekusi.

---

## Membuat Project NestJS

Teknologi yang digunakan: NestJS (TypeScript, ES Module), PostgreSQL, TypeORM, `@nestjs/jwt`, Argon2id, CASL, `class-validator`, `@nestjs/throttler`, `helmet`, Joi, Socket.IO, dan Vitest.

### a. Membuat Project

```bash
nest new tripzy-backend      # [Asumsi - bisa disesuaikan]
cd tripzy-backend
```

### b. Instalasi Dependency

```bash
npm install @nestjs/config joi
npm install @nestjs/typeorm typeorm pg
npm install @nestjs/jwt argon2 @casl/ability
npm install class-validator class-transformer @nestjs/mapped-types
npm install @nestjs/throttler helmet
```

TRIPZY **tidak menggunakan Passport**. Verifikasi JWT dilakukan langsung oleh `AuthGuard` kustom dengan `JwtService`. Daftar di atas hanya mencakup dependency autentikasi dan otorisasi.

### c. Module Terkait

`AuthModule`, `UserModule`, `RbacModule` (global), `RefreshTokensModule`, `LoginLogsModule`, `BureausModule`, dan `MailModule`.

### d. Struktur Folder

```text
src/
├── auth/
│   ├── auth.controller.ts, auth.service.ts, auth.module.ts
│   ├── guards/        (auth.guard.ts, roles.guard.ts)
│   ├── decorators/    (roles, current-user, client-info)
│   ├── dto/           (register, register-bureau, login, refresh-token,
│   │                   forgot-password, reset-password, change-password)
│   ├── entities/      (password-reset-token.entity.ts)
│   └── interfaces/    (jwt-payload.interface.ts)
├── rbac/
│   ├── permission-catalog.ts, rbac-seeder.service.ts
│   ├── permissions.guard.ts, permissions.service.ts
│   ├── ability.service.ts, roles.service.ts, rbac.controller.ts
│   ├── require-permissions.decorator.ts
│   └── entities/      (role, permission, user-role, role-permission, audit-log)
├── refresh-tokens/
├── login-logs/
├── bureaus/guards/    (verified-bureau.guard.ts)
├── common/security/   (password-hash.ts)
├── app.module.ts
└── main.ts
```

---
## Gambaran Umum

| Komponen | Implementasi |
| :--- | :--- |
| Hash password dan OTP | Argon2id (`argon2`) |
| Access token | JWT (`@nestjs/jwt`), bawaan 15 menit, stateless |
| Refresh token | String acak 48 byte (base64url), disimpan sebagai hash SHA-256, bawaan 30 hari, dirotasi |
| Otorisasi | `AuthGuard`, `RolesGuard`, `PermissionsGuard`, `VerifiedBureauGuard`, CASL, cek kepemilikan |
| Rate limit | `@nestjs/throttler` |

Sukses: `{ success, message, statusCode, data }`. Gagal: `{ success:false, statusCode, errorCode, message, errors?, path, timestamp }`. Jika service hanya mengembalikan `message`, `data` bernilai `null`.

## Endpoint Autentikasi

| Method | Endpoint | JWT | Sukses | Throttle |
| :--- | :--- | :---: | :---: | :--- |
| `POST` | `/auth/register` | — | 201 | 10 / 1 jam |
| `POST` | `/auth/register-bureau` | — | 201 | 10 / 1 jam |
| `POST` | `/auth/login` | — | 200 | 20 / 15 menit |
| `POST` | `/auth/refresh` | — | 200 | 100 / 1 menit |
| `POST` | `/auth/logout` | — | 200 | 100 / 1 menit |
| `POST` | `/auth/forgot-password` | — | 200 | 5 / 15 menit |
| `PATCH` | `/auth/reset-password` | — | 200 | 10 / 15 menit |
| `PATCH` | `/auth/change-password` | Wajib | 200 | 100 / 1 menit |

## Validasi Input

`ValidationPipe` global: `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`. Field di luar DTO ditolak (`400`). `enableImplicitConversion` tidak dipakai. Payload WebSocket divalidasi terpisah di `ChatGateway`.

| DTO | Field dan aturan |
| :--- | :--- |
| `RegisterDto` | `name` (wajib, ≤100), `email` (≤150), `phone` (`^(\+62\|62\|0)8[1-9][0-9]{6,11}$`), `password` (kuat), `confirmPassword` (wajib) |
| `RegisterBureauDto` | `name` = nama perusahaan (≤100), `email` (≤150), `phone` (`^[0-9+\-\s]{6,20}$`), `password` (kuat), `confirmPassword` |
| `LoginDto` | `email` (≤150), `password` (wajib, ≤72; kekuatan tidak diperiksa) |
| `RefreshTokenDto` | `refreshToken` (wajib, ≤255) |
| `ForgotPasswordDto` | `email` |
| `ResetPasswordDto` | `email`, `otp` (angka, 6 digit), `newPassword` (kuat), `confirmNewPassword` |
| `ChangePasswordDto` | `oldPassword` (≤72), `newPassword` (kuat), `confirmNewPassword` |

`email` pada DTO autentikasi di-trim dan diubah ke huruf kecil. **Password kuat:** 8–72 karakter, minimal 1 angka dan 1 simbol.

Jika pola password gagal pada `password`/`newPassword`, kodenya `PASSWORD_WEAK`; kegagalan validasi lain `VALIDATION_ERROR`. Konfirmasi yang tidak sama menghasilkan `400 VALIDATION_ERROR`.

## Registrasi

Role ditentukan oleh endpoint, bukan input pengguna.

- **Wisatawan:** membuat baris `users` dengan role `WISATAWAN`.
- **Biro:** membuat `users` (role `BIRO`) dan profil `bureaus` dalam satu transaksi.
- Tidak ada token yang diterbitkan; klien harus login. Tidak ada baris `user_roles`.
- Email terpakai: `409 EMAIL_TAKEN`. Keunikan email berlaku untuk akun yang belum dihapus (`UQ_users_email_active`).

```json
{ "name": "<nama>", "email": "<email>", "phone": "081234567890",
  "password": "<password>", "confirmPassword": "<password>" }
```

`data` respons: `{ "user": { ... } }` tanpa `passwordHash`.

## Login

1. Hitung kegagalan beruntun email tersebut (lihat 5.1). Jika sudah ≥ 5: `429 TOO_MANY_REQUESTS`.
2. Verifikasi Argon2id. Jika email tidak ada, tetap diverifikasi terhadap hash umpan agar waktu respons setara.
3. Email tidak ada atau password salah: `401 INVALID_CREDENTIALS` (pesan sama).
4. Password benar tetapi akun nonaktif: `403 ACCOUNT_INACTIVE`.
5. Catat ke `login_logs`, lalu terbitkan token.

`data` respons:

| Field | Isi |
| :--- | :--- |
| `accessToken`, `refreshToken` | Token |
| `tokenType`, `expiresIn` | `Bearer`, nilai `JWT_EXPIRES_IN` |
| `redirectTo` | `/admin`, `/wisatawan`, atau `/biro` |
| `user` | `id`, `name`, `email`, `phone`, `role`, `city`, `province` |
| `profileComplete` | Wisatawan: kota dan provinsi terisi. Biro: alamat dan kota terisi. Admin: `true` |
| `verificationStatus` | Status verifikasi Biro; `null` untuk selain Biro |

### Lockout

- Batas: 5 kegagalan dalam 15 menit, per **email** (bukan per IP).
- Hitungan dimulai ulang setelah login sukses.
- Percobaan yang ditolak karena terkunci dicatat tetapi tidak dihitung, sehingga kunci tidak memperpanjang diri.
- Reset password **tidak** menghapus hitungan lockout.

## Token

### 1 Access token

Payload: `{ sub, email, role }` (ditambah klaim waktu standar). `AuthGuard` memuat akun dari database pada setiap request, sehingga akun nonaktif/terhapus langsung ditolak dan `role` selalu terbaru.

Access token **tidak dicabut** oleh logout atau ganti password; tetap berlaku sampai kedaluwarsa.

### 2 Rotasi refresh token

`POST /auth/refresh` berjalan dalam satu transaksi dengan `pessimistic_write` lock:

```mermaid
flowchart TD
  A[Terima refreshToken] --> B{Hash ditemukan?}
  B -- tidak --> X[401 REFRESH_TOKEN_INVALID]
  B -- ya --> C{revoked?}
  C -- ya --> D[Cabut semua sesi user] --> X
  C -- tidak --> E{Kedaluwarsa?}
  E -- ya --> X
  E -- tidak --> F[Cabut token lama, terbitkan token baru]
  F --> G{Akun aktif?}
  G -- tidak --> H[Cabut semua sesi] --> X
  G -- ya --> I[200: access + refresh baru]
```

**Reuse detection:** token yang sudah `revoked` (karena rotasi, logout, atau ganti password) bila dipakai lagi akan mencabut **seluruh** sesi pengguna. Klien wajib mengganti token tersimpan setelah setiap refresh dan tidak menjalankan dua refresh bersamaan.

### 3 Logout dan pembersihan

- `POST /auth/logout` mencabut satu refresh token. Respons `200` meskipun token tidak dikenal.
- Cron `0 3 * * *` menghapus token yang kedaluwarsa lebih dari 7 hari (nonaktif bila `SCHEDULER_ENABLED=false`).

## Password

### 1 Argon2id

| Parameter | Nilai |
| :--- | :--- |
| `memoryCost` | 19456 KiB (19 MiB) |
| `timeCost` | 2 |
| `parallelism` | 1 |

Hash yang rusak atau tidak dikenal dianggap tidak cocok (bukan error 500).

### 2 Lupa password (OTP)

`POST /auth/forgot-password`:

- Respons selalu sama, terdaftar atau tidak.
- Maksimal 3 OTP per akun per 15 menit; permintaan berlebih diabaikan diam-diam.
- OTP 6 digit, berlaku 15 menit, disimpan sebagai hash Argon2id, dikirim lewat email tanpa ditunggu. Jika `MAIL_HOST` kosong, email tidak dikirim.
- Bila `NODE_ENV=development`, respons memuat `data.devOtp`.

`PATCH /auth/reset-password`:

- Hanya OTP **terbaru** yang belum dipakai yang diperiksa.
- Penghitung percobaan dinaikkan secara atomik sebelum verifikasi; maksimal 5.
- `400 OTP_INVALID` (salah/kedaluwarsa/akun tidak valid), `400 OTP_TOO_MANY_ATTEMPTS` (percobaan habis).
- Sukses: OTP ditandai terpakai, password diganti, semua refresh token dicabut (satu transaksi).

### 3 Ganti password

`PATCH /auth/change-password` (JWT). Password lama salah atau password baru sama dengan lama: `400 VALIDATION_ERROR`. Sukses mencabut semua refresh token.

## Guard Pipeline

`LogMiddleware` → `ThrottlerGuard` → `AuthGuard` → `RolesGuard` → `PermissionsGuard` / `VerifiedBureauGuard` → `ValidationPipe` → controller → service (kepemilikan / CASL).

| Kondisi | Respons |
| :--- | :--- |
| Token tidak ada/tidak valid | `401 UNAUTHORIZED` |
| Akun nonaktif/terhapus | `401 ACCOUNT_INACTIVE` |
| Role atau permission kurang | `403 FORBIDDEN` |
| Biro belum terverifikasi | `403 BUREAU_NOT_VERIFIED` |
| Melebihi rate limit | `429 TOO_MANY_REQUESTS` |

Log HTTP mencatat method, path tanpa query string, status, durasi, IP, dan user-agent; body tidak dicatat.

## RBAC dan ABAC

- **RBAC:** `@RequirePermissions` diperiksa `PermissionsGuard` dari `user_roles`, `roles`, `role_permissions`, `permissions` (cache 30 detik).
- **ABAC (CASL):** dipakai pada balas/hapus balasan ulasan. `rating.reply` memiliki syarat `trip.bureauId = ${bureau.id}`; ulasan Biro lain menghasilkan `404`.
- Kontrol kepemilikan lain dilakukan langsung pada query service.

```ts
await this.abilities.can(user, 'reply', 'Rating', { trip: { bureauId: rating.booking.trip.bureauId } });
```

## WebSocket (`/chat`)

Token dikirim lewat `auth.token` atau header `Authorization: Bearer`. Hanya `WISATAWAN` dan `BIRO`. Pada setiap event, masa berlaku token dan status akun diperiksa ulang. Jika token kedaluwarsa, klien me-refresh lalu menyambung ulang. Ukuran paket maksimal 16 KB.

## Environment Variables

Variabel divalidasi Joi saat start. Isi nilai rahasia hanya di `.env`.

| Variabel | Wajib | Bawaan | Keterangan |
| :--- | :---: | :--- | :--- |
| `JWT_SECRET` | Ya | — | Minimal 32 karakter |
| `JWT_EXPIRES_IN` | — | `15m` | Umur access token |
| `REFRESH_TOKEN_DAYS` | — | `30` | 1–365 |
| `DB_HOST`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` | Ya | — | Koneksi PostgreSQL |
| `DB_PORT` / `DB_SSL` | — | `5432` / `false` | — |
| `DB_SYNCHRONIZE` | — | mengikuti `NODE_ENV=development` | Harus `false` di server |
| `NODE_ENV` | — | `development` | `development`, `staging`, `production`, `test` |
| `PORT` | — | `3000` | — |
| `THROTTLE_ENABLED` | — | `true` | `false` hanya untuk tes lokal |
| `TRUST_PROXY_HOPS` | — | `1` | 0–5; memengaruhi IP pada rate limit |
| `CORS_ORIGINS` | — | kosong (ditolak) | Dipisah koma |
| `SWAGGER_ENABLED` | — | — | Menurut komentar kode: kosong = aktif selain production, di `/docs` |
| `SCHEDULER_ENABLED` | — | `true` | Termasuk cron pembersihan token |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE` | — | `Admin Tripzy`, `admin@tripzy.com`, `081200000000` | Admin awal |
| `ADMIN_PASSWORD` | — | — | Harus kuat; kosong = Admin tidak dibuat |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` | — | port `587`, secure `false` | SMTP |

Variabel modul lain (Midtrans, AI, Firebase, booking) tidak dibahas di sini.

## Menjalankan Lokal

```bash
npm install
npm run migration:run   # build lalu menjalankan migrasi
npm run start:dev
```

## Skenario Uji Keamanan

| No. | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 1 | Akun aktif | Login 5 kali password salah, lalu sekali lagi | Percobaan ke-6 `429` |
| 2 | Refresh token sudah dirotasi | Token lama dipakai lagi | `401 REFRESH_TOKEN_INVALID`, token baru juga mati |
| 3 | Sudah ganti password | Refresh dengan token lama | `401 REFRESH_TOKEN_INVALID` |
| 4 | Email tidak terdaftar | `forgot-password` | `200`, pesan generik |
| 5 | OTP aktif | 6 kali OTP salah | Percobaan ke-6 `OTP_TOO_MANY_ATTEMPTS` |
| 6 | — | Registrasi dengan field `role` | `400 VALIDATION_ERROR` |
| 7 | Akun dinonaktifkan Admin | Memakai access token lama | `401 ACCOUNT_INACTIVE` |

## Checklist Produksi

- [ ] `NODE_ENV=production` **diisi eksplisit**.
- [ ] `DB_SYNCHRONIZE=false`; skema dikelola migrasi.
- [ ] `JWT_SECRET` acak, unik per environment.
- [ ] `THROTTLE_ENABLED=true`; `TRUST_PROXY_HOPS` sesuai jumlah proxy.
- [ ] `CORS_ORIGINS` hanya domain resmi; HTTPS di depan aplikasi.
- [ ] SMTP terisi dan teruji.
- [ ] Swagger nonaktif atau dibatasi.
- [ ] `DB_SSL=true` untuk database jaringan publik.

## Catatan Audit

| No. | Tingkat | Temuan | Saran |
| :--- | :--- | :--- | :--- |
| 1 | **Tinggi** | `NODE_ENV` bawaan `development`. Bila lupa diisi di server, `forgot-password` mengembalikan `devOtp`, sehingga siapa pun yang tahu email dapat mengambil alih akun. `synchronize` juga aktif bila `DB_SYNCHRONIZE` kosong. | Jadikan `NODE_ENV` wajib, atau pakai flag terpisah yang bawaannya mati untuk `devOtp`. |
| 2 | Risiko diterima | Eskalasi hak Admin terbatas lewat `user.create` / `user.update`. Diterima untuk capstone karena seluruh Admin adalah 4 anggota tim. | Tinjau ulang sebelum ada Admin terbatas. |
| 3 | Sedang | Lockout per email dapat dipakai untuk mengunci akun orang lain. | Pertimbangkan kombinasi email + IP atau CAPTCHA. |
| 4 | Sedang | Cek lockout dan pencatatan kegagalan tidak atomik; request paralel dapat melewati batas 5 (masih dibatasi throttle per IP). | Gunakan penghitung atomik. |
| 5 | Sedang | Token lama yang dicabut karena ganti password, bila dipakai perangkat lain, ikut mencabut sesi baru pengguna. | Simpan alasan pencabutan; terapkan reuse detection hanya untuk hasil rotasi. |
| 6 | Rendah | Access token tetap berlaku setelah logout/ganti password sampai kedaluwarsa. | Bila perlu, tambahkan versi token per akun. |
| 7 | Rendah | Registrasi mengungkap email terdaftar (`EMAIL_TAKEN`). | Trade-off UX; dokumentasikan sebagai keputusan. |
