# Dokumentasi Role & Permission (RBAC / ABAC)

Dokumen ini menjelaskan kontrol akses backend **TRIPZY** (`backend-tripzy`: NestJS, TypeORM, PostgreSQL): arsitektur, role, permission, matriks akses seluruh endpoint HTTP, aturan bisnis, dan skenario uji. Seluruh isi diturunkan dari source code `src/`.

---

## 1. Arsitektur Autentikasi & Otorisasi

Urutan pemeriksaan: `ThrottlerGuard` (global) → `AuthGuard` → `RolesGuard` → `PermissionsGuard` / `VerifiedBureauGuard` (sesuai urutan `@UseGuards`) → pemeriksaan kepemilikan di service. Selain `ThrottlerGuard`, semua guard dipasang eksplisit pada controller atau method.

| Lapisan | Perilaku | Kegagalan |
| :--- | :--- | :--- |
| Endpoint publik | Tidak ada decorator `@Public()`. Endpoint publik adalah endpoint tanpa `AuthGuard`. | — |
| `ThrottlerGuard` | Batas bawaan 100 request / 60 detik; dapat ditimpa `@Throttle`, dilewati `@SkipThrottle`. Seluruhnya nonaktif bila `THROTTLE_ENABLED=false`. | `429 TOO_MANY_REQUESTS` |
| `AuthGuard` | Memverifikasi `Authorization: Bearer <accessToken>`, lalu memuat akun dari database. `email` dan `role` pada payload ditimpa data terbaru. | `401 UNAUTHORIZED` (token tidak ada/tidak valid/kedaluwarsa), `401 ACCOUNT_INACTIVE` (akun nonaktif/terhapus) |
| `RolesGuard` | Mencocokkan `users.role` dengan `@Roles`. Decorator pada method menimpa decorator pada class. Tanpa `@Roles`, semua akun login lolos. | `403 FORBIDDEN` |
| `PermissionsGuard` | Seluruh kode `@RequirePermissions` (class + method) wajib dimiliki. | `403 FORBIDDEN` (pesan menyebut kode yang kurang) |
| `VerifiedBureauGuard` | Profil Biro harus ada dan berstatus `VERIFIED`. | `403 BUREAU_NOT_VERIFIED` |
| `AbilityService` (CASL) | Evaluasi `permissions.conditions` terhadap objek. Saat ini hanya dipakai untuk `rating.reply`. | `404 NOT_FOUND` |
| Kepemilikan di service | Query dibatasi `userId` atau `bureauId`. | Umumnya `404`; pengecualian lihat matriks endpoint |

### 1.1 Perhitungan izin efektif (`PermissionsService`)

1. Jika akun memiliki baris di `user_roles`, hanya role **eksplisit yang aktif** yang dipakai. Jika semuanya nonaktif, akun tidak memiliki izin apa pun.
2. Jika akun tidak memiliki baris di `user_roles`, dipakai role aktif yang namanya sama dengan `users.role`.
3. Permission dengan `inverted = true` mengurangi kode yang sama dari himpunan izin. Tidak ada wildcard. Tidak ada endpoint API untuk mengubah `inverted` atau `conditions`.
4. Hasil di-cache di memori proses selama 30 detik (maksimal 2.000 entri, kunci `userId:role`). Perubahan melalui API RBAC mengosongkan cache.

Placeholder `${user.id}` dan `${bureau.id}` diisi saat evaluasi CASL. Placeholder yang tidak dapat diisi diganti nilai yang pasti tidak cocok.

### 1.2 Format respons

Sukses (dibungkus `TransformResponseInterceptor`; file biner tidak dibungkus):

```json
{ "success": true, "message": "Data berhasil diambil", "statusCode": 200, "data": {} }
```

Gagal (`AllExceptionsFilter`; `errors` hanya muncul bila ada detail per kolom):

```json
{
  "success": false,
  "statusCode": 403,
  "errorCode": "FORBIDDEN",
  "message": "Anda tidak punya akses ke halaman ini",
  "path": "/users",
  "timestamp": "<ISO-8601>"
}
```

---

## 2. Daftar Role

Terdapat **3 role bawaan** (`is_system = true`), di-seed oleh `RbacSeederService` setiap aplikasi start.

| Role | `base_role` | Deskripsi | Izin awal |
| :--- | :--- | :--- | :---: |
| `ADMIN` | `ADMIN` | Admin penuh, termasuk kelola role dan permission | 36 |
| `BIRO` | `BIRO` | Biro perjalanan | 10 |
| `WISATAWAN` | `WISATAWAN` | Wisatawan | 9 |

Hal penting:

- **Tidak ada role `SUPERADMIN`.** Seeder menghapus role bernama `SUPERADMIN` beserta penugasannya pada setiap start.
- Role `ADMIN` **selalu dipasangi ulang seluruh permission** pada setiap start, dan izinnya tidak dapat diubah melalui API.
- Izin role `BIRO` dan `WISATAWAN` dapat diubah melalui API. Seeder hanya memasang permission atau role yang baru, sehingga perubahan manual tidak tertimpa.
- Admin dapat membuat **role kustom** (nama `^[A-Z][A-Z0-9_]{2,39}$`, `base_role` salah satu dari tiga jenis akun). Role kustom hanya dapat diberikan kepada akun yang jenisnya sama dengan `base_role`.
- Registrasi tidak membuat baris `user_roles`; akun baru memakai role bawaan.

> **Perhatian:** bila seluruh role eksplisit **dicabut**, akun kembali memakai role bawaan. Untuk Admin, itu berarti kembali memperoleh seluruh 36 izin.

---

## 3. Katalog Permission (36)

Format kode `<module>.<action>`. Status **Penegakan**:

- **Guard**: diperiksa `PermissionsGuard` (18 kode).
- **Guard + CASL**: diperiksa guard lalu dievaluasi per objek (1 kode).
- **Katalog**: tersimpan di database, tetapi tidak diperiksa endpoint mana pun (17 kode). Mencabutnya **tidak mengubah akses**.

### A. Administrasi operasional
| Permission | `action` / `subject` | Deskripsi | Kondisi | Penegakan |
| :--- | :--- | :--- | :--- | :--- |
| `user.read` | `read` / `User` | Melihat daftar dan detail pengguna | — | Guard |
| `user.create` | `create` / `User` | Membuat akun pengguna | — | Guard |
| `user.update` | `update` / `User` | Mengubah data / status pengguna | — | Guard |
| `user.delete` | `delete` / `User` | Menghapus akun pengguna | — | Guard |
| `loginlog.view` | `read` / `LoginLog` | Melihat log login | — | Guard |
| `bureau.verify` | `verify` / `Bureau` | Melihat dan memverifikasi Biro | — | Guard |
| `master.manage` | `manage` / `MasterData` | Kelola kategori, destinasi, tipe kendaraan | — | Guard |
| `trip.moderate` | `moderate` / `Trip` | Melihat semua trip, menyembunyikan/menampilkan trip | — | Guard |
| `booking.view_all` | `read_all` / `Booking` | Melihat semua pesanan dan log pesanan | — | Guard |
| `refund.process` | `process` / `Refund` | Memproses refund (manual dan otomatis) | — | Guard |
| `rating.moderate` | `moderate` / `Rating` | Moderasi ulasan | — | Guard |
| `notification.monitor` | `monitor` / `Notification` | Memantau dan mengirim ulang email/push | — | Guard |
| `dashboard.admin` | `read` / `AdminDashboard` | Dashboard Admin | — | Guard |

### B. Administrasi RBAC
| Permission | `action` / `subject` | Deskripsi | Kondisi | Penegakan |
| :--- | :--- | :--- | :--- | :--- |
| `role.read` | `read` / `Role` | Melihat role dan penugasannya | — | Guard |
| `permission.read` | `read` / `Permission` | Melihat daftar permission | — | Guard |
| `role.manage` | `manage` / `Role` | Membuat/mengubah/menghapus role dan isi permission-nya | — | Guard |
| `role.assign` | `assign` / `Role` | Memberi/mencabut role pada pengguna | — | Guard |
| `rbac.audit` | `read` / `AuditLog` | Melihat audit log perubahan role/permission | — | Guard |

### C. Biro
| Permission | `action` / `subject` | Deskripsi | Kondisi | Penegakan |
| :--- | :--- | :--- | :--- | :--- |
| `trip.create` | `create` / `Trip` | Membuat trip | — | Katalog |
| `trip.update` | `update` / `Trip` | Mengubah trip milik sendiri | `bureauId = ${bureau.id}` | Katalog |
| `trip.publish` | `publish` / `Trip` | Menerbitkan/menutup trip milik sendiri | `bureauId = ${bureau.id}` | Katalog |
| `trip.cancel` | `cancel` / `Trip` | Membatalkan trip milik sendiri | `bureauId = ${bureau.id}` | Katalog |
| `booking.read_bureau` | `read` / `Booking` | Melihat pesanan pada trip milik sendiri | `trip.bureauId = ${bureau.id}` | Katalog |
| `passenger.checkin` | `checkin` / `Passenger` | Check-in peserta trip milik sendiri | `trip.bureauId = ${bureau.id}` | Katalog |
| `rating.reply` | `reply` / `Rating` | Membalas ulasan atas trip milik sendiri | `trip.bureauId = ${bureau.id}` | Guard + CASL |
| `offer.create` | `create` / `TripOffer` | Mengirim penawaran untuk Request Trip | — | Katalog |
| `offer.update` | `update` / `TripOffer` | Merevisi/menarik penawaran milik sendiri | `bureauId = ${bureau.id}` | Katalog |

### D. Wisatawan dan izin bersama
| Permission | `action` / `subject` | Deskripsi | Kondisi | Penegakan |
| :--- | :--- | :--- | :--- | :--- |
| `booking.create` | `create` / `Booking` | Memesan trip | — | Katalog |
| `booking.read_own` | `read` / `Booking` | Melihat pesanan sendiri | `userId = ${user.id}` | Katalog |
| `booking.cancel_own` | `cancel` / `Booking` | Membatalkan pesanan sendiri | `userId = ${user.id}` | Katalog |
| `rating.create` | `create` / `Rating` | Memberi rating setelah trip selesai | — | Katalog |
| `request.create` | `create` / `TripRequest` | Membuat Request Trip | — | Katalog |
| `request.manage_own` | `manage` / `TripRequest` | Mengubah/membatalkan Request Trip sendiri | `userId = ${user.id}` | Katalog |
| `offer.choose` | `choose` / `TripOffer` | Memilih penawaran untuk request sendiri | `request.userId = ${user.id}` | Katalog |
| `chat.start` | `create` / `Conversation` | Memulai chat dengan Biro | — | Katalog |
| `notification.read_own` | `read` / `Notification` | Membaca notifikasi sendiri | `userId = ${user.id}` | Katalog |

---

## 4. Matriks Role vs Permission (kondisi awal setelah seed)

| Permission | `ADMIN` | `BIRO` | `WISATAWAN` |
| :--- | :---: | :---: | :---: |
| `user.read` | ✅ | — | — |
| `user.create` | ✅ | — | — |
| `user.update` | ✅ | — | — |
| `user.delete` | ✅ | — | — |
| `loginlog.view` | ✅ | — | — |
| `bureau.verify` | ✅ | — | — |
| `master.manage` | ✅ | — | — |
| `trip.moderate` | ✅ | — | — |
| `booking.view_all` | ✅ | — | — |
| `refund.process` | ✅ | — | — |
| `rating.moderate` | ✅ | — | — |
| `notification.monitor` | ✅ | — | — |
| `dashboard.admin` | ✅ | — | — |
| `role.read` | ✅ | — | — |
| `permission.read` | ✅ | — | — |
| `role.manage` | ✅ | — | — |
| `role.assign` | ✅ | — | — |
| `rbac.audit` | ✅ | — | — |
| `trip.create` | ✅ | ✅ | — |
| `trip.update` | ✅ | ✅ | — |
| `trip.publish` | ✅ | ✅ | — |
| `trip.cancel` | ✅ | ✅ | — |
| `booking.read_bureau` | ✅ | ✅ | — |
| `passenger.checkin` | ✅ | ✅ | — |
| `rating.reply` | ✅ | ✅ | — |
| `offer.create` | ✅ | ✅ | — |
| `offer.update` | ✅ | ✅ | — |
| `booking.create` | ✅ | — | ✅ |
| `booking.read_own` | ✅ | — | ✅ |
| `booking.cancel_own` | ✅ | — | ✅ |
| `rating.create` | ✅ | — | ✅ |
| `request.create` | ✅ | — | ✅ |
| `request.manage_own` | ✅ | — | ✅ |
| `offer.choose` | ✅ | — | ✅ |
| `chat.start` | ✅ | — | ✅ |
| `notification.read_own` | ✅ | ✅ | ✅ |
| **Jumlah** | **36** | **10** | **9** |

`ADMIN` memiliki kode izin Biro dan Wisatawan di database, tetapi endpoint khusus Biro/Wisatawan tetap menolaknya karena `@Roles` memeriksa jenis akun.

---

## 5. Matriks Akses Endpoint (143 endpoint HTTP)

Kolom **Throttle** berformat `limit/jendela waktu`. "Dilewati" berarti `@SkipThrottle()`. Tanda `—` pada kolom Catatan tidak berarti tanpa pemeriksaan kepemilikan; aturan umumnya ada di Bagian 1.

### A. Publik (tanpa JWT) (10 endpoint)

| Method | Endpoint | Akses | Permission / Guard tambahan | Throttle | Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/` | Publik | — | 100/1 mnt | Respons teks `Hello World!` dalam `data` |
| `POST` | `/auth/register` | Publik | — | 10/1 jam | — |
| `POST` | `/auth/register-bureau` | Publik | — | 10/1 jam | — |
| `POST` | `/auth/login` | Publik | — | 20/15 mnt | — |
| `POST` | `/auth/refresh` | Publik | — | 100/1 mnt | — |
| `POST` | `/auth/logout` | Publik | — | 100/1 mnt | Refresh token dikirim di body |
| `POST` | `/auth/forgot-password` | Publik | — | 5/15 mnt | — |
| `PATCH` | `/auth/reset-password` | Publik | — | 10/15 mnt | — |
| `POST` | `/payments/midtrans/notification` | Publik | — | Dilewati | Verifikasi tanda tangan; gagal → `403 INVALID_SIGNATURE` |
| `GET` | `/health` | Publik | — | Dilewati | — |

### B. Semua akun yang login (tanpa `@Roles`, atau ketiga role) — akun dan data master (15 endpoint)

| Method | Endpoint | Akses | Permission / Guard tambahan | Throttle | Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PATCH` | `/auth/change-password` | Semua akun (JWT) | — | 100/1 mnt | Semua jenis akun |
| `GET` | `/categories` | Semua akun (JWT) | — | 100/1 mnt | — |
| `GET` | `/categories/:id` | Semua akun (JWT) | — | 100/1 mnt | — |
| `GET` | `/destinations` | Semua akun (JWT) | — | 100/1 mnt | — |
| `GET` | `/destinations/:id` | Semua akun (JWT) | — | 100/1 mnt | — |
| `GET` | `/me/permissions` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | — |
| `PATCH` | `/users/me/avatar` | Semua akun (JWT) | — | 100/1 mnt | — |
| `DELETE` | `/users/me/avatar` | Semua akun (JWT) | — | 100/1 mnt | — |
| `GET` | `/users/me/avatar` | Semua akun (JWT) | — | 100/1 mnt | — |
| `GET` | `/users/:id/avatar` | Semua akun (JWT) | — | 100/1 mnt | — |
| `GET` | `/users/me` | Semua akun (JWT) | — | 100/1 mnt | — |
| `PATCH` | `/users/me` | Semua akun (JWT) | — | 100/1 mnt | — |
| `DELETE` | `/users/me` | Semua akun (JWT) | — | 100/1 mnt | Akun Admin ditolak (`403`) |
| `GET` | `/vehicle-types` | Semua akun (JWT) | — | 100/1 mnt | — |
| `GET` | `/vehicle-types/:id` | Semua akun (JWT) | — | 100/1 mnt | — |

### C. Khusus Wisatawan (18 endpoint)

| Method | Endpoint | Akses | Permission / Guard tambahan | Throttle | Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/chatbot/messages` | `WISATAWAN` | — | 20/1 mnt | — |
| `GET` | `/chatbot/sessions/:sessionId/messages` | `WISATAWAN` | — | 100/1 mnt | — |
| `POST` | `/lens/predict` | `WISATAWAN` | — | 10/1 mnt | — |
| `POST` | `/bookings` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/bookings` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/bookings/:id` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/bookings/:id/cancel-preview` | `WISATAWAN` | — | 100/1 mnt | — |
| `PATCH` | `/bookings/:id/cancel` | `WISATAWAN` | — | 100/1 mnt | — |
| `PATCH` | `/bookings/:id/passengers/:passengerId` | `WISATAWAN` | — | 100/1 mnt | — |
| `POST` | `/bookings/:id/payment` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/bookings/:id/payment-status` | `WISATAWAN` | — | 20/1 mnt | — |
| `POST` | `/conversations` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/dashboard/wisatawan` | `WISATAWAN` | — | 30/1 mnt | — |
| `POST` | `/bookings/:bookingId/rating` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/bookings/:bookingId/rating` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/trips` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/trips/recommendations` | `WISATAWAN` | — | 100/1 mnt | — |
| `GET` | `/trips/:id` | `WISATAWAN` | — | 100/1 mnt | — |

### D. Khusus Biro (30 endpoint)

| Method | Endpoint | Akses | Permission / Guard tambahan | Throttle | Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/bureaus/me/trips/:tripId/passengers` | `BIRO` | — | 100/1 mnt | Trip Biro lain → `403` |
| `PATCH` | `/bureaus/me/trips/:tripId/passengers/:passengerId/check-in` | `BIRO` | — | 100/1 mnt | Trip Biro lain → `403` |
| `GET` | `/bureaus/me/documents` | `BIRO` | — | 100/1 mnt | — |
| `POST` | `/bureaus/me/documents` | `BIRO` | — | 100/1 mnt | — |
| `DELETE` | `/bureaus/me/documents/:documentId` | `BIRO` | — | 100/1 mnt | — |
| `GET` | `/bureaus/me` | `BIRO` | — | 100/1 mnt | — |
| `PATCH` | `/bureaus/me` | `BIRO` | — | 100/1 mnt | — |
| `POST` | `/bureaus/me/trips/:tripId/announcements` | `BIRO` | `VerifiedBureauGuard` | 5/1 mnt | — |
| `GET` | `/dashboard/biro` | `BIRO` | — | 30/1 mnt | — |
| `GET` | `/bureaus/me/ratings` | `BIRO` | — | 100/1 mnt | — |
| `PATCH` | `/bureaus/me/ratings/:id/reply` | `BIRO` | `rating.reply` | 100/1 mnt | Guard + CASL; milik Biro lain → `404` |
| `DELETE` | `/bureaus/me/ratings/:id/reply` | `BIRO` | `rating.reply` | 100/1 mnt | Guard + CASL; milik Biro lain → `404` |
| `GET` | `/bureaus/me/trip-requests` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `GET` | `/bureaus/me/offers` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `POST` | `/bureaus/me/trip-requests/:requestId/offers` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `PATCH` | `/bureaus/me/offers/:offerId` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `POST` | `/bureaus/me/offers/:offerId/rundown` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `DELETE` | `/bureaus/me/offers/:offerId/rundown` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `PATCH` | `/bureaus/me/offers/:offerId/withdraw` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `GET` | `/bureaus/me/trips` | `BIRO` | — | 100/1 mnt | — |
| `GET` | `/bureaus/me/trips/:id` | `BIRO` | — | 100/1 mnt | — |
| `POST` | `/bureaus/me/trips` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `PATCH` | `/bureaus/me/trips/:id` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `PATCH` | `/bureaus/me/trips/:id/publish` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `PATCH` | `/bureaus/me/trips/:id/close` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `PATCH` | `/bureaus/me/trips/:id/cancel` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `POST` | `/bureaus/me/trips/:id/images` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `PATCH` | `/bureaus/me/trips/:id/images/:imageId` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `DELETE` | `/bureaus/me/trips/:id/images/:imageId` | `BIRO` | `VerifiedBureauGuard` | 100/1 mnt | — |
| `GET` | `/bureaus/me/weather-preview` | `BIRO` | — | 20/1 mnt | — |

### E. Lintas jenis akun (23 endpoint)

| Method | Endpoint | Akses | Permission / Guard tambahan | Throttle | Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/bureaus/documents/:id/file` | `BIRO`, `ADMIN` | — | 100/1 mnt | Biro: hanya miliknya (`404`). Admin: tanpa permission |
| `GET` | `/conversations` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `GET` | `/conversations/unread-count` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `GET` | `/conversations/:id/messages` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `POST` | `/conversations/:id/messages` | `WISATAWAN`, `BIRO` | — | 30/1 mnt | Bukan peserta → `403` |
| `PATCH` | `/conversations/:id/read` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `POST` | `/devices` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `POST` | `/devices/unregister` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `GET` | `/notifications` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `GET` | `/notifications/unread-count` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `PATCH` | `/notifications/read-all` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `PATCH` | `/notifications/:id/read` | `WISATAWAN`, `BIRO` | — | 100/1 mnt | — |
| `GET` | `/trips/:tripId/ratings` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | Admin, Biro pemilik, pemilik trip custom, atau trip publik; selain itu `404` |
| `POST` | `/trip-requests` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | — |
| `GET` | `/trip-requests` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | — |
| `GET` | `/trip-requests/:id` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | — |
| `PATCH` | `/trip-requests/:id` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | — |
| `PATCH` | `/trip-requests/:id/cancel` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | — |
| `GET` | `/trip-requests/:id/offers` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | — |
| `POST` | `/trip-requests/:id/offers/:offerId/accept` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | — |
| `GET` | `/offers/:offerId/rundown` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | Admin, Biro penawar, atau pemilik request; selain itu `404` |
| `GET` | `/trips/:tripId/images/:imageId` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 100/1 mnt | Visibilitas diperiksa service |
| `GET` | `/trips/:id/weather` | `WISATAWAN`, `BIRO`, `ADMIN` | — | 30/1 mnt | Visibilitas trip diperiksa service |

### F. Khusus Admin (47 endpoint)

| Method | Endpoint | Akses | Permission / Guard tambahan | Throttle | Catatan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/admin/bookings` | `ADMIN` | `booking.view_all` | 100/1 mnt | — |
| `GET` | `/admin/booking-logs` | `ADMIN` | `booking.view_all` | 100/1 mnt | — |
| `GET` | `/admin/bookings/:id` | `ADMIN` | `booking.view_all` | 100/1 mnt | — |
| `PATCH` | `/admin/bookings/:id/refund` | `ADMIN` | `refund.process` | 100/1 mnt | — |
| `POST` | `/admin/bookings/:id/refund/auto` | `ADMIN` | `refund.process` | 100/1 mnt | — |
| `GET` | `/admin/bureaus` | `ADMIN` | `bureau.verify` | 100/1 mnt | — |
| `GET` | `/admin/bureaus/:id` | `ADMIN` | `bureau.verify` | 100/1 mnt | — |
| `PATCH` | `/admin/bureaus/:id/verification` | `ADMIN` | `bureau.verify` | 100/1 mnt | — |
| `POST` | `/categories` | `ADMIN` | `master.manage` | 100/1 mnt | — |
| `PATCH` | `/categories/:id` | `ADMIN` | `master.manage` | 100/1 mnt | — |
| `DELETE` | `/categories/:id` | `ADMIN` | `master.manage` | 100/1 mnt | — |
| `GET` | `/dashboard/admin/summary` | `ADMIN` | `dashboard.admin` | 30/1 mnt | — |
| `GET` | `/dashboard/admin` | `ADMIN` | `dashboard.admin` | 30/1 mnt | — |
| `POST` | `/destinations` | `ADMIN` | `master.manage` | 100/1 mnt | — |
| `PATCH` | `/destinations/:id` | `ADMIN` | `master.manage` | 100/1 mnt | — |
| `DELETE` | `/destinations/:id` | `ADMIN` | `master.manage` | 100/1 mnt | — |
| `GET` | `/admin/login-logs` | `ADMIN` | `loginlog.view` | 30/1 mnt | — |
| `GET` | `/admin/notification-deliveries/summary` | `ADMIN` | `notification.monitor` | 100/1 mnt | — |
| `GET` | `/admin/notification-deliveries` | `ADMIN` | `notification.monitor` | 100/1 mnt | — |
| `POST` | `/admin/notification-deliveries/retry-failed` | `ADMIN` | `notification.monitor` | 100/1 mnt | — |
| `POST` | `/admin/notification-deliveries/:id/retry` | `ADMIN` | `notification.monitor` | 100/1 mnt | — |
| `GET` | `/admin/ratings` | `ADMIN` | `rating.moderate` | 100/1 mnt | — |
| `PATCH` | `/admin/ratings/:id/hide` | `ADMIN` | `rating.moderate` | 100/1 mnt | — |
| `PATCH` | `/admin/ratings/:id/unhide` | `ADMIN` | `rating.moderate` | 100/1 mnt | — |
| `GET` | `/roles` | `ADMIN` | `role.read` | 100/1 mnt | — |
| `GET` | `/permissions` | `ADMIN` | `permission.read` | 100/1 mnt | — |
| `GET` | `/rbac/audit-logs` | `ADMIN` | `rbac.audit` | 100/1 mnt | — |
| `GET` | `/users/:userId/roles` | `ADMIN` | `role.read` | 100/1 mnt | — |
| `GET` | `/roles/:id` | `ADMIN` | `role.read` | 100/1 mnt | — |
| `POST` | `/roles` | `ADMIN` | `role.manage` | 100/1 mnt | — |
| `PATCH` | `/roles/:id` | `ADMIN` | `role.manage` | 100/1 mnt | — |
| `PATCH` | `/roles/:id/permissions` | `ADMIN` | `role.manage` | 100/1 mnt | — |
| `DELETE` | `/roles/:id` | `ADMIN` | `role.manage` | 100/1 mnt | — |
| `POST` | `/users/:userId/roles` | `ADMIN` | `role.assign` | 100/1 mnt | — |
| `DELETE` | `/users/:userId/roles/:roleId` | `ADMIN` | `role.assign` | 100/1 mnt | — |
| `GET` | `/admin/trips` | `ADMIN` | `trip.moderate` | 100/1 mnt | — |
| `GET` | `/admin/trips/:id` | `ADMIN` | `trip.moderate` | 100/1 mnt | — |
| `PATCH` | `/admin/trips/:id/hide` | `ADMIN` | `trip.moderate` | 100/1 mnt | — |
| `PATCH` | `/admin/trips/:id/unhide` | `ADMIN` | `trip.moderate` | 100/1 mnt | — |
| `POST` | `/users` | `ADMIN` | `user.create` | 100/1 mnt | `role: BIRO` ditolak (`400`) |
| `GET` | `/users` | `ADMIN` | `user.read` | 100/1 mnt | — |
| `GET` | `/users/:id` | `ADMIN` | `user.read` | 100/1 mnt | — |
| `PATCH` | `/users/:id` | `ADMIN` | `user.update` | 100/1 mnt | — |
| `DELETE` | `/users/:id` | `ADMIN` | `user.delete` | 100/1 mnt | — |
| `POST` | `/vehicle-types` | `ADMIN` | `master.manage` | 100/1 mnt | — |
| `PATCH` | `/vehicle-types/:id` | `ADMIN` | `master.manage` | 100/1 mnt | — |
| `DELETE` | `/vehicle-types/:id` | `ADMIN` | `master.manage` | 100/1 mnt | — |

### G. WebSocket (namespace `/chat`)

Hanya akun `WISATAWAN` dan `BIRO` aktif dengan access token valid. Event yang diterima server: `chat:join`, `message:send`, `message:read`. Penegakan dilakukan di `ChatGateway`, bukan lewat guard HTTP maupun permission.

---

## 6. Aturan Bisnis RBAC

| ID | Aturan | Respons bila dilanggar |
| :--- | :--- | :--- |
| BR-RBAC-01 | Daftar izin role `ADMIN` tidak dapat diganti. | `409 CONFLICT` |
| BR-RBAC-02 | Role bawaan tidak dapat dinonaktifkan atau dihapus. | `409 CONFLICT` |
| BR-RBAC-03 | Role yang masih dipakai pengguna tidak dapat dihapus. | `409 CONFLICT` |
| BR-RBAC-04 | Penugasan **eksplisit** `ADMIN` terakhir tidak dapat dicabut. | `409 CONFLICT` |
| BR-RBAC-05 | Kode permission tidak dikenal ditolak. | `400 VALIDATION_ERROR` |
| BR-RBAC-06 | `base_role` role harus sama dengan `users.role` penerima. | `400 VALIDATION_ERROR` |
| BR-RBAC-07 | Role nonaktif tidak dapat diberikan; role yang sama tidak dapat diberikan dua kali. | `409 CONFLICT` |
| BR-RBAC-08 | Nama role unik. | `409 CONFLICT` |
| BR-RBAC-09 | Perubahan role/permission dan catatan `permission_audit_logs` berada dalam satu transaksi. | — |
| BR-RBAC-10 | Katalog permission tidak dapat ditambah atau dihapus melalui API. | — |

Aksi audit: `ROLE_CREATED`, `ROLE_UPDATED`, `PERMISSIONS_REPLACED`, `ROLE_DELETED`, `ROLE_ASSIGNED`, `ROLE_REVOKED`.

Body request RBAC:

| Endpoint | Field |
| :--- | :--- |
| `POST /roles` | `name` (wajib), `baseRole` (wajib), `description` (≤255), `permissionCodes` (≤200) |
| `PATCH /roles/:id` | `description`, `isActive` |
| `PATCH /roles/:id/permissions` | `permissionCodes` (wajib, ≤200; mengganti seluruh daftar) |
| `POST /users/:userId/roles` | `roleId` (UUID v4) |

Aturan akun terkait akses:

- `role` akun tidak dapat diubah melalui `PATCH /users/:id`.
- `POST /users` dapat membuat `WISATAWAN` atau `ADMIN`, tidak `BIRO`.
- Admin tidak dapat menonaktifkan atau menghapus akunnya sendiri melalui `/users/:id`, dan Admin aktif terakhir dilindungi (`409 CONFLICT`).
- Mengganti password atau menonaktifkan akun lewat `PATCH /users/:id` mencabut seluruh refresh token akun tersebut.

---

## 7. Menyiapkan Data Uji & Skenario Akses

Akun Admin pertama dibuat otomatis dari `ADMIN_EMAIL` (bawaan `admin@tripzy.com`) dan `ADMIN_PASSWORD` (tanpa nilai bawaan; bila kosong, akun tidak dibuat). Biro didaftarkan lewat `POST /auth/register-bureau`, Wisatawan lewat `POST /auth/register`.

Jalankan `npm run migration:run` (build lalu migrasi), kemudian `npm run start:dev`.

Untuk skenario "Admin terbatas": buat role kustom `ADMIN_VIEWER` (`baseRole: ADMIN`, `permissionCodes: ["user.read"]`), buat akun Admin kedua, lalu berikan role tersebut.

| No. | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 1 | Tanpa token | `GET /bookings` | `401 UNAUTHORIZED` |
| 2 | Token Wisatawan | `GET /users` | `403 FORBIDDEN` |
| 3 | Biro belum `VERIFIED` | `POST /bureaus/me/trips` | `403 BUREAU_NOT_VERIFIED` |
| 4 | Biro A | `PATCH /bureaus/me/ratings/:id/reply` pada ulasan Biro B | `404 NOT_FOUND` |
| 5 | `rating.reply` dicabut dari role `BIRO` | Biro membalas ulasan sendiri | `403 FORBIDDEN` |
| 6 | Admin terbatas | `GET /users` | `200` |
| 7 | Admin terbatas | `POST /roles` | `403 FORBIDDEN` |
| 8 | Admin penuh | `GET /rbac/audit-logs` | `200` |
| 9 | Admin penuh | `PATCH /roles/:id/permissions` pada role `ADMIN` | `409 CONFLICT` |
| 10 | Admin penuh | `DELETE /roles/:id` pada role `BIRO` | `409 CONFLICT` |
| 11 | Admin penuh | Memberi role ber-`base_role` `BIRO` ke Wisatawan | `400 VALIDATION_ERROR` |
| 12 | Hanya satu pemegang eksplisit `ADMIN` | Mencabut penugasan tersebut | `409 CONFLICT` |

Setelah skenario 5, kembalikan izin role `BIRO`; seeder tidak memasangnya kembali.

---

## 8. Catatan Audit (temuan pada kode)

Temuan 1 dan 2 **diterima secara sadar** untuk tahap capstone: akun Admin hanya dipegang 4 anggota tim pengembang, semuanya berhak penuh. Tinjau ulang sebelum membuat Admin terbatas atau memberi akun Admin kepada pihak lain.

| No. | Tingkat | Temuan | Saran |
| :--- | :--- | :--- | :--- |
| 1 | Risiko diterima | Eskalasi hak: Admin terbatas yang memiliki `user.create` dapat membuat akun `ADMIN` baru, yang otomatis memakai role bawaan dengan 36 izin. | Hanya pemilik izin penuh (atau `role.assign`) yang boleh membuat akun `ADMIN`. |
| 2 | Risiko diterima | Eskalasi hak: pemilik `user.update` dapat mengganti email/password Admin penuh lalu login sebagai dia. `user.delete` juga dapat menghapus Admin penuh. | Bandingkan hak pelaku dan target sebelum mengubah atau menghapus akun Admin. |
| 3 | Sedang | Endpoint `/trip-requests` (termasuk membuat dan menerima penawaran) mengizinkan `BIRO` dan `ADMIN`, padahal ditujukan untuk Wisatawan. | Ubah `@Roles` class menjadi `WISATAWAN` bila memang tidak disengaja. |
| 4 | Sedang | Admin tanpa izin terkait tetap dapat mengunduh dokumen Biro (`/bureaus/documents/:id/file`) dan rundown penawaran. | Tambahkan permission, misalnya `bureau.verify` untuk dokumen. |
| 5 | Sedang | 17 permission hanya Katalog, sehingga UI role memberi kesan akses dapat dicabut padahal tidak. | Tegakkan dengan `@RequirePermissions` atau tandai di UI. |
| 6 | Sedang | Daftar penumpang, check-in, dan balasan ulasan tidak memakai `VerifiedBureauGuard`; Biro yang status verifikasinya bukan `VERIFIED` tetap dapat mengaksesnya. | Pastikan ini sesuai kebijakan bisnis. |
| 7 | Sedang | Admin dapat memberi role terbatas kepada dirinya sendiri, atau menonaktifkan role yang dipakai Admin, hingga kehilangan izin kelola. BR-RBAC-04 hanya menghitung penugasan eksplisit, bukan Admin yang memakai role bawaan. | Pastikan minimal satu Admin aktif tetap memiliki `role.manage` dan `role.assign`. |
| 8 | Rendah | Cache izin bersifat per proses; pada deployment multi-instance, instance lain dapat memakai izin lama hingga 30 detik. | Gunakan cache bersama atau invalidasi lintas instance. |
| 9 | Rendah | Trip Biro lain pada endpoint penumpang mengembalikan `403`, sedangkan modul lain memakai `404`. | Seragamkan menjadi `404`. |
| 10 | Rendah | Komentar kode usang masih menyebut `SUPERADMIN`/`FULL_ADMIN` dan "hanya SUPERADMIN" (`permission-catalog.ts`, `rbac-seeder.service.ts`, `roles.service.ts`, `rbac.controller.ts`, `seeder.service.ts`). | Bersihkan agar tidak menyesatkan. |
| 11 | Info | Swagger JSON tidak sinkron dengan kode: ia memuat `DELETE /devices/{token}`, sedangkan kode memakai `POST /devices/unregister`. | Pastikan export `src/` terbaru, lalu buat ulang Swagger. |
