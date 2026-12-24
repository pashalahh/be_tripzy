# ERD — TRIPZY (Platform Open Trip & Custom Trip Jawa–Bali)

Sumber: dua file migrasi (`InitialSchema`, `AuditHardeningIndexes`) yang dijalankan pada PostgreSQL 16, lalu dibandingkan dengan 34 entity TypeORM. Hasil: **34 tabel, 46 foreign key, 46 constraint `CHECK`, 101 index** (termasuk index PK dan unique). Tabel `migrations` milik TypeORM tidak dihitung.

## 1. Diagram (Mermaid)

```mermaid
erDiagram
  bookings ||--o{ booking_logs : "booking_id"
  bookings ||--o{ booking_passengers : "booking_id"
  bookings ||--o{ payments : "booking_id"
  bookings ||--o| ratings : "booking_id"
  bookings ||--o{ reminder_logs : "booking_id"
  bureaus ||--o{ bureau_documents : "bureau_id"
  bureaus ||--o{ conversations : "bureau_id"
  bureaus ||--o{ trip_offers : "bureau_id"
  bureaus ||--o{ trips : "bureau_id"
  categories ||--o{ trip_categories : "category_id"
  conversations ||--o{ conversation_messages : "conversation_id"
  destinations ||--o{ trip_requests : "destination_id"
  destinations ||--o{ trips : "destination_id"
  notifications ||--o{ notification_deliveries : "notification_id"
  permissions ||--o{ role_permissions : "permission_id"
  roles ||--o{ role_permissions : "role_id"
  roles ||--o{ user_roles : "role_id"
  trip_offers |o--o{ package_benefits : "offer_id"
  trip_pickup_points |o--o{ bookings : "pickup_point_id"
  trip_requests ||--o{ trip_offers : "request_id"
  trips ||--o{ bookings : "trip_id"
  trips |o--o{ conversations : "trip_id"
  trips |o--o{ package_benefits : "trip_id"
  trips ||--o{ trip_categories : "trip_id"
  trips ||--o| trip_images : "trip_id"
  trips ||--o{ trip_pickup_points : "trip_id"
  trips ||--o{ trip_weather_predictions : "trip_id"
  users |o--o{ booking_logs : "actor_id"
  users ||--o{ bookings : "user_id"
  users |o--o{ bureaus : "verified_by"
  users ||--o| bureaus : "user_id"
  users |o--o{ chatbot_messages : "user_id"
  users ||--o{ conversation_messages : "sender_id"
  users ||--o{ conversations : "tourist_id"
  users ||--o{ device_tokens : "user_id"
  users |o--o{ login_logs : "user_id"
  users ||--o{ notifications : "user_id"
  users ||--o{ password_reset_tokens : "user_id"
  users ||--o{ refresh_tokens : "user_id"
  users ||--o{ trip_requests : "user_id"
  users |o--o{ trips : "hidden_by"
  users |o--o{ trips : "owner_user_id"
  users ||--o{ user_roles : "user_id"
  vehicle_types ||--o{ trip_offers : "vehicle_type_id"
  vehicle_types |o--o{ trip_requests : "vehicle_type_id"
  vehicle_types ||--o{ trips : "vehicle_type_id"
  users {
    uuid id PK
    varchar name
    varchar email UK
    varchar phone
    varchar password_hash
    varchar role
    varchar city
    varchar province
    varchar avatar_path
    boolean is_active
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  bureaus {
    uuid id PK
    uuid user_id FK, UK
    varchar company_name
    varchar company_phone
    text address
    varchar city
    text description
    varchar logo_path
    varchar verification_status
    text verification_note
    uuid verified_by FK
    timestamptz verified_at
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  bureau_documents {
    uuid id PK
    uuid bureau_id FK
    varchar doc_type
    varchar file_path
    timestamptz created_at
    timestamptz updated_at
  }
  refresh_tokens {
    uuid id PK
    uuid user_id FK
    varchar token_hash UK
    timestamptz expires_at
    boolean revoked
    timestamptz created_at
    timestamptz updated_at
  }
  password_reset_tokens {
    uuid id PK
    uuid user_id FK
    varchar otp_hash
    timestamptz expires_at
    smallint attempts
    timestamptz used_at
    timestamptz created_at
    timestamptz updated_at
  }
  login_logs {
    uuid id PK
    uuid user_id FK
    varchar email
    varchar role
    boolean success
    varchar reason
    varchar ip_address
    varchar user_agent
    timestamptz created_at
  }
  roles {
    uuid id PK
    varchar name UK
    varchar description
    varchar base_role
    boolean is_system
    boolean is_active
    timestamptz created_at
    timestamptz updated_at
  }
  permissions {
    uuid id PK
    varchar code UK
    varchar action
    varchar subject
    jsonb conditions
    boolean inverted
    varchar description
    timestamptz created_at
  }
  user_roles {
    uuid id PK
    uuid user_id FK
    uuid role_id FK
    uuid assigned_by
    timestamptz created_at
  }
  role_permissions {
    uuid id PK
    uuid role_id FK
    uuid permission_id FK
    timestamptz created_at
  }
  permission_audit_logs {
    uuid id PK
    uuid actor_id
    varchar action
    varchar target_type
    uuid target_id
    jsonb detail
    timestamptz created_at
  }
  categories {
    uuid id PK
    varchar name UK
    varchar slug UK
    text description
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  destinations {
    uuid id PK
    varchar name UK
    varchar province
    varchar city
    numeric latitude
    numeric longitude
    integer elevation
    varchar weather_station_city
    boolean is_lens_supported
    varchar lens_class_name UK
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  vehicle_types {
    uuid id PK
    varchar name UK
    varchar seat_layout
    smallint seat_count
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  trips {
    uuid id PK
    uuid bureau_id FK
    uuid destination_id FK
    uuid vehicle_type_id FK
    varchar title
    text description
    numeric price
    smallint capacity
    date departure_date
    date return_date
    time departure_time
    date registration_open_date
    date registration_close_date
    varchar accommodation_name
    text accommodation_detail
    varchar status
    boolean is_custom
    uuid owner_user_id FK
    uuid source_offer_id UK
    boolean is_hidden
    text hidden_reason
    uuid hidden_by FK
    timestamptz hidden_at
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  trip_categories {
    uuid trip_id PK, FK
    uuid category_id PK, FK
    timestamptz created_at
  }
  trip_images {
    uuid id PK
    uuid trip_id FK, UK
    varchar image_type
    varchar image_path
    boolean is_primary
    smallint sort_order
    timestamptz created_at
    timestamptz updated_at
  }
  trip_pickup_points {
    uuid id PK
    uuid trip_id FK
    varchar type
    varchar name
    text address
    varchar map_url
    time pickup_time
    timestamptz created_at
    timestamptz updated_at
  }
  package_benefits {
    uuid id PK
    uuid trip_id FK
    uuid offer_id FK
    varchar name
    timestamptz created_at
    timestamptz updated_at
  }
  trip_weather_predictions {
    uuid id PK
    uuid trip_id FK
    date target_date
    varchar weather_condition
    numeric temp_min
    numeric temp_max
    smallint rain_probability
    varchar advice
    varchar model_version
    timestamptz created_at
    timestamptz updated_at
  }
  bookings {
    uuid id PK
    varchar booking_code UK
    uuid user_id FK
    uuid trip_id FK
    uuid pickup_point_id FK
    smallint participant_count
    numeric total_amount
    varchar status
    timestamptz expires_at
    timestamptz paid_at
    timestamptz cancelled_at
    text cancel_reason
    numeric refund_amount
    varchar refund_status
    smallint refund_attempts
    timestamptz refund_processing_at
    varchar refund_last_error
    text refund_account
    text notes
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  booking_passengers {
    uuid id PK
    uuid booking_id FK
    varchar full_name
    varchar phone
    boolean is_checked_in
    timestamptz checked_in_at
    timestamptz created_at
    timestamptz updated_at
  }
  payments {
    uuid id PK
    uuid booking_id FK
    varchar order_id UK
    numeric amount
    numeric platform_fee
    varchar snap_token
    varchar payment_method
    varchar status
    jsonb raw_notification
    timestamptz paid_at
    timestamptz created_at
  }
  booking_logs {
    uuid id PK
    uuid booking_id FK
    uuid actor_id FK
    varchar from_status
    varchar to_status
    varchar note
    timestamptz created_at
  }
  reminder_logs {
    uuid id PK
    uuid booking_id FK
    varchar kind
    timestamptz created_at
  }
  ratings {
    uuid id PK
    uuid booking_id FK, UK
    smallint score
    text comment
    text reply
    timestamptz replied_at
    boolean is_hidden
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  trip_requests {
    uuid id PK
    uuid user_id FK
    uuid destination_id FK
    uuid vehicle_type_id FK
    smallint people_count
    smallint duration_days
    date start_date
    jsonb places
    text notes
    varchar status
    timestamptz expires_at
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  trip_offers {
    uuid id PK
    uuid request_id FK
    uuid bureau_id FK
    uuid vehicle_type_id FK
    numeric price_per_person
    jsonb facilities
    text description
    varchar rundown_image_path
    varchar contact_name
    varchar contact_phone
    varchar status
    smallint revision_count
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }
  conversations {
    uuid id PK
    uuid tourist_id FK
    uuid bureau_id FK
    uuid trip_id FK
    timestamptz last_message_at
    timestamptz tourist_last_read_at
    timestamptz bureau_last_read_at
    timestamptz created_at
    timestamptz updated_at
  }
  conversation_messages {
    uuid id PK
    uuid conversation_id FK
    uuid sender_id FK
    varchar kind
    text body
    uuid trip_id
    uuid booking_id
    timestamptz created_at
  }
  notifications {
    uuid id PK
    uuid user_id FK
    varchar type
    varchar title
    text body
    varchar ref_type
    uuid ref_id
    boolean is_read
    timestamptz created_at
    timestamptz updated_at
  }
  notification_deliveries {
    uuid id PK
    uuid notification_id FK
    varchar channel
    varchar status
    smallint attempts
    varchar last_error
    timestamptz next_attempt_at
    timestamptz sent_at
    timestamptz created_at
  }
  device_tokens {
    uuid id PK
    uuid user_id FK
    varchar token UK
    varchar platform
    timestamptz created_at
    timestamptz updated_at
  }
  chatbot_messages {
    uuid id PK
    uuid user_id FK
    uuid session_id
    varchar sender
    text message
    varchar intent
    numeric confidence
    timestamptz created_at
  }
```

Garis UK pada diagram untuk index unik parsial (`users.email`, `trip_images.trip_id`) hanya berlaku pada baris yang memenuhi syarat `WHERE`.

## 2. Relasi

| Induk | Anak (kolom FK) | Kardinalitas | Wajib | `ON DELETE` |
| :--- | :--- | :---: | :---: | :--- |
| `bookings` | `booking_logs.booking_id` | 1 : N | Ya | `NO ACTION` |
| `bookings` | `booking_passengers.booking_id` | 1 : N | Ya | `CASCADE` |
| `bookings` | `payments.booking_id` | 1 : N | Ya | `NO ACTION` |
| `bookings` | `ratings.booking_id` | 1 : 0..1 | Ya | `CASCADE` |
| `bookings` | `reminder_logs.booking_id` | 1 : N | Ya | `CASCADE` |
| `bureaus` | `bureau_documents.bureau_id` | 1 : N | Ya | `CASCADE` |
| `bureaus` | `conversations.bureau_id` | 1 : N | Ya | `NO ACTION` |
| `bureaus` | `trip_offers.bureau_id` | 1 : N | Ya | `NO ACTION` |
| `bureaus` | `trips.bureau_id` | 1 : N | Ya | `NO ACTION` |
| `categories` | `trip_categories.category_id` | 1 : N | Ya | `NO ACTION` |
| `conversations` | `conversation_messages.conversation_id` | 1 : N | Ya | `CASCADE` |
| `destinations` | `trip_requests.destination_id` | 1 : N | Ya | `NO ACTION` |
| `destinations` | `trips.destination_id` | 1 : N | Ya | `NO ACTION` |
| `notifications` | `notification_deliveries.notification_id` | 1 : N | Ya | `CASCADE` |
| `permissions` | `role_permissions.permission_id` | 1 : N | Ya | `CASCADE` |
| `roles` | `role_permissions.role_id` | 1 : N | Ya | `CASCADE` |
| `roles` | `user_roles.role_id` | 1 : N | Ya | `CASCADE` |
| `trip_offers` | `package_benefits.offer_id` | 1 : N | Tidak | `CASCADE` |
| `trip_pickup_points` | `bookings.pickup_point_id` | 1 : N | Tidak | `NO ACTION` |
| `trip_requests` | `trip_offers.request_id` | 1 : N | Ya | `CASCADE` |
| `trips` | `bookings.trip_id` | 1 : N | Ya | `NO ACTION` |
| `trips` | `conversations.trip_id` | 1 : N | Tidak | `SET NULL` |
| `trips` | `package_benefits.trip_id` | 1 : N | Tidak | `CASCADE` |
| `trips` | `trip_categories.trip_id` | 1 : N | Ya | `CASCADE` |
| `trips` | `trip_images.trip_id` | 1 : 0..1 | Ya | `CASCADE` |
| `trips` | `trip_pickup_points.trip_id` | 1 : N | Ya | `CASCADE` |
| `trips` | `trip_weather_predictions.trip_id` | 1 : N | Ya | `CASCADE` |
| `users` | `booking_logs.actor_id` | 1 : N | Tidak | `SET NULL` |
| `users` | `bookings.user_id` | 1 : N | Ya | `NO ACTION` |
| `users` | `bureaus.user_id` | 1 : 0..1 | Ya | `CASCADE` |
| `users` | `bureaus.verified_by` | 1 : N | Tidak | `SET NULL` |
| `users` | `chatbot_messages.user_id` | 1 : N | Tidak | `SET NULL` |
| `users` | `conversation_messages.sender_id` | 1 : N | Ya | `NO ACTION` |
| `users` | `conversations.tourist_id` | 1 : N | Ya | `NO ACTION` |
| `users` | `device_tokens.user_id` | 1 : N | Ya | `CASCADE` |
| `users` | `login_logs.user_id` | 1 : N | Tidak | `SET NULL` |
| `users` | `notifications.user_id` | 1 : N | Ya | `CASCADE` |
| `users` | `password_reset_tokens.user_id` | 1 : N | Ya | `CASCADE` |
| `users` | `refresh_tokens.user_id` | 1 : N | Ya | `CASCADE` |
| `users` | `trip_requests.user_id` | 1 : N | Ya | `NO ACTION` |
| `users` | `trips.hidden_by` | 1 : N | Tidak | `SET NULL` |
| `users` | `trips.owner_user_id` | 1 : N | Tidak | `RESTRICT` |
| `users` | `user_roles.user_id` | 1 : N | Ya | `CASCADE` |
| `vehicle_types` | `trip_offers.vehicle_type_id` | 1 : N | Ya | `NO ACTION` |
| `vehicle_types` | `trip_requests.vehicle_type_id` | 1 : N | Tidak | `NO ACTION` |
| `vehicle_types` | `trips.vehicle_type_id` | 1 : N | Ya | `NO ACTION` |

Seluruh FK memakai `ON UPDATE NO ACTION`. Tabel dengan `deleted_at` umumnya dihapus secara *soft delete*, sehingga aturan `ON DELETE` hanya berlaku pada penghapusan fisik.

## 3. Kamus Data

Kunci: **PK** primary key, **FK** foreign key, **UK** unik.

### Akun & Keamanan

#### Tabel `users`

Akun semua jenis pengguna.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `name` | `varchar(100)` | — | — | — | — |
| `email` | `varchar(150)` | — | — | UK | — |
| `phone` | `varchar(20)` | — | — | — | — |
| `password_hash` | `varchar(255)` | — | — | — | Argon2id; tidak ikut terbaca pada query biasa |
| `role` | `varchar(15)` | — | — | — | Jenis akun |
| `city` | `varchar(80)` | Ya | — | — | — |
| `province` | `varchar(80)` | Ya | — | — | — |
| `avatar_path` | `varchar(255)` | Ya | — | — | — |
| `is_active` | `boolean` | — | `true` | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

`CHECK`:

- `CHK_users_role`: `(((role) = ANY ((ARRAY['WISATAWAN', 'BIRO', 'ADMIN']))))`

Index:

- `UQ_users_email_active` (unik) (parsial): `(email) WHERE (deleted_at IS NULL)`

#### Tabel `bureaus`

Profil Biro (satu per akun).

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | — | — | FK → `users`, UK | — |
| `company_name` | `varchar(150)` | — | — | — | — |
| `company_phone` | `varchar(20)` | — | — | — | — |
| `address` | `text` | Ya | — | — | — |
| `city` | `varchar(80)` | Ya | — | — | — |
| `description` | `text` | Ya | — | — | — |
| `logo_path` | `varchar(255)` | Ya | — | — | Belum diisi lewat API |
| `verification_status` | `varchar(12)` | — | `'UNVERIFIED'` | — | — |
| `verification_note` | `text` | Ya | — | — | — |
| `verified_by` | `uuid` | Ya | — | FK → `users` | Admin yang memverifikasi |
| `verified_at` | `timestamptz` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

`CHECK`:

- `CHK_bureaus_verification_status`: `(((verification_status) = ANY ((ARRAY['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED']))))`

Index:

- `IDX_bureaus_verification_status`: `(verification_status)`
- `REL_72715fc7a3b0ea2bc4678d14ea` (unik): `(user_id)`

#### Tabel `bureau_documents`

Dokumen verifikasi Biro; file di folder privat.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `bureau_id` | `uuid` | — | — | FK → `bureaus` | — |
| `doc_type` | `varchar(10)` | — | — | — | — |
| `file_path` | `varchar(255)` | — | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_bureau_documents_doc_type`: `(((doc_type) = ANY ((ARRAY['NIB', 'NPWP', 'KTP_PJ', 'SIUP', 'LAINNYA']))))`

Index:

- `IDX_bureau_documents_bureau_id`: `(bureau_id)`

#### Tabel `refresh_tokens`

Sesi login; hanya hash SHA-256 token.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | — | — | FK → `users` | — |
| `token_hash` | `varchar(255)` | — | — | UK | SHA-256 |
| `expires_at` | `timestamptz` | — | — | — | — |
| `revoked` | `boolean` | — | `false` | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

Index:

- `IDX_refresh_tokens_expires_at`: `(expires_at)`
- `IDX_refresh_tokens_user_id`: `(user_id)`
- `IDX_refresh_tokens_user_revoked`: `(user_id, revoked)`
- `UQ_a7838d2ba25be1342091b6695f1` (unik): `(token_hash)`

#### Tabel `password_reset_tokens`

OTP reset password (hash Argon2id).

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | — | — | FK → `users` | — |
| `otp_hash` | `varchar(255)` | — | — | — | — |
| `expires_at` | `timestamptz` | — | — | — | — |
| `attempts` | `smallint` | — | `'0'::smallint` | — | Maksimal 5 percobaan (dijaga aplikasi) |
| `used_at` | `timestamptz` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

Index:

- `IDX_password_reset_tokens_user_created`: `(user_id, created_at)`

#### Tabel `login_logs`

Riwayat percobaan login.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | Ya | — | FK → `users` | — |
| `email` | `varchar(150)` | — | — | — | — |
| `role` | `varchar(15)` | Ya | — | — | — |
| `success` | `boolean` | — | — | — | — |
| `reason` | `varchar(100)` | Ya | — | — | — |
| `ip_address` | `varchar(45)` | Ya | — | — | — |
| `user_agent` | `varchar(255)` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Index:

- `IDX_login_logs_created_at`: `(created_at)`
- `IDX_login_logs_email_created_at`: `(email, created_at)`

### RBAC

#### Tabel `roles`

Role bawaan dan kustom.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `name` | `varchar(40)` | — | — | UK | — |
| `description` | `varchar(255)` | Ya | — | — | — |
| `base_role` | `varchar(12)` | — | — | — | — |
| `is_system` | `boolean` | — | `false` | — | — |
| `is_active` | `boolean` | — | `true` | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_roles_base_role`: `(((base_role) = ANY ((ARRAY['WISATAWAN', 'BIRO', 'ADMIN']))))`

Index:

- `UQ_roles_name` (unik): `(name)`

#### Tabel `permissions`

Katalog izin beserta kondisi ABAC.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `code` | `varchar(80)` | — | — | UK | — |
| `action` | `varchar(30)` | — | — | — | — |
| `subject` | `varchar(40)` | — | — | — | — |
| `conditions` | `jsonb` | Ya | — | — | Placeholder `${user.id}`, `${bureau.id}` |
| `inverted` | `boolean` | — | `false` | — | `true` = larangan |
| `description` | `varchar(255)` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Index:

- `IDX_permissions_subject`: `(subject)`
- `UQ_permissions_code` (unik): `(code)`

#### Tabel `user_roles`

Penugasan role eksplisit.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | — | — | FK → `users` | — |
| `role_id` | `uuid` | — | — | FK → `roles` | — |
| `assigned_by` | `uuid` | Ya | — | — | Referensi logis ke `users`, tanpa FK |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Unik gabungan: `(user_id, role_id)`.

Index:

- `IDX_user_roles_role`: `(role_id)`
- `UQ_user_roles_user_role` (unik): `(user_id, role_id)`

#### Tabel `role_permissions`

Izin milik role.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `role_id` | `uuid` | — | — | FK → `roles` | — |
| `permission_id` | `uuid` | — | — | FK → `permissions` | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Unik gabungan: `(role_id, permission_id)`.

Index:

- `IDX_role_permissions_permission`: `(permission_id)`
- `UQ_role_permissions_role_permission` (unik): `(role_id, permission_id)`

#### Tabel `permission_audit_logs`

Jejak perubahan RBAC.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `actor_id` | `uuid` | Ya | — | — | Referensi logis ke `users`, tanpa FK |
| `action` | `varchar(30)` | — | — | — | — |
| `target_type` | `varchar(20)` | — | — | — | — |
| `target_id` | `uuid` | Ya | — | — | ID role atau user, tanpa FK |
| `detail` | `jsonb` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Index:

- `IDX_permission_audit_created`: `(created_at)`
- `IDX_permission_audit_target`: `(target_type, target_id)`

### Data Master

#### Tabel `categories`

Kategori trip.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `name` | `varchar(50)` | — | — | UK | — |
| `slug` | `varchar(50)` | — | — | UK | — |
| `description` | `text` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

Index:

- `UQ_420d9f679d41281f282f5bc7d09` (unik): `(slug)`
- `UQ_8b0be371d28245da6e4f4b61878` (unik): `(name)`

#### Tabel `destinations`

Destinasi dan koordinat.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `name` | `varchar(100)` | — | — | UK | — |
| `province` | `varchar(80)` | — | — | — | — |
| `city` | `varchar(80)` | Ya | — | — | — |
| `latitude` | `numeric(9,6)` | — | — | — | — |
| `longitude` | `numeric(9,6)` | — | — | — | — |
| `elevation` | `integer` | Ya | — | — | — |
| `weather_station_city` | `varchar(80)` | Ya | — | — | Belum dipakai logika cuaca |
| `is_lens_supported` | `boolean` | — | `false` | — | — |
| `lens_class_name` | `varchar(80)` | Ya | — | UK | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

`CHECK`:

- `CHK_destinations_latitude`: `(((latitude >= ('-90'::integer)) AND (latitude <= (90))))`
- `CHK_destinations_longitude`: `(((longitude >= ('-180'::integer)) AND (longitude <= (180))))`

Index:

- `UQ_b32fdaf5fa464fff063b9c4c4cb` (unik): `(name)`
- `UQ_d794a48ab2f8d677e5aeadc121e` (unik): `(lens_class_name)`

#### Tabel `vehicle_types`

Jenis kendaraan dan jumlah kursi.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `name` | `varchar(80)` | — | — | UK | — |
| `seat_layout` | `varchar(15)` | Ya | — | — | — |
| `seat_count` | `smallint` | — | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

`CHECK`:

- `CHK_vehicle_types_seat_count_positive`: `((seat_count > 0))`

Index:

- `UQ_521e89eb074cfce4a101397064f` (unik): `(name)`

### Trip

#### Tabel `trips`

Open Trip dan Trip Custom.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `bureau_id` | `uuid` | — | — | FK → `bureaus` | — |
| `destination_id` | `uuid` | — | — | FK → `destinations` | — |
| `vehicle_type_id` | `uuid` | — | — | FK → `vehicle_types` | — |
| `title` | `varchar(150)` | — | — | — | — |
| `description` | `text` | Ya | — | — | — |
| `price` | `numeric(12,2)` | — | — | — | — |
| `capacity` | `smallint` | — | — | — | Batas terhadap kursi kendaraan diperiksa aplikasi |
| `departure_date` | `date` | — | — | — | — |
| `return_date` | `date` | — | — | — | — |
| `departure_time` | `time` | Ya | — | — | — |
| `registration_open_date` | `date` | — | — | — | — |
| `registration_close_date` | `date` | — | — | — | — |
| `accommodation_name` | `varchar(120)` | Ya | — | — | — |
| `accommodation_detail` | `text` | Ya | — | — | — |
| `status` | `varchar(12)` | — | `'DRAFT'` | — | — |
| `is_custom` | `boolean` | — | `false` | — | — |
| `owner_user_id` | `uuid` | Ya | — | FK → `users` | — |
| `source_offer_id` | `uuid` | Ya | — | UK | Referensi logis ke `trip_offers`, **tanpa FK** |
| `is_hidden` | `boolean` | — | `false` | — | Moderasi Admin, terpisah dari `status` |
| `hidden_reason` | `text` | Ya | — | — | — |
| `hidden_by` | `uuid` | Ya | — | FK → `users` | — |
| `hidden_at` | `timestamptz` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

`CHECK`:

- `CHK_trips_capacity_positive`: `((capacity > 0))`
- `CHK_trips_close_before_departure`: `((registration_close_date <= departure_date))`
- `CHK_trips_custom_consistency`: `((((is_custom = false) AND (owner_user_id IS NULL) AND (source_offer_id IS NULL)) OR ((is_custom = true) AND (owner_user_id IS NOT NULL) AND (source_offer_id IS NOT NULL))))`
- `CHK_trips_hidden_consistency`: `(((is_hidden = false) OR (hidden_at IS NOT NULL)))`
- `CHK_trips_open_before_close`: `((registration_open_date <= registration_close_date))`
- `CHK_trips_price_positive`: `((price > (0)))`
- `CHK_trips_return_after_departure`: `((return_date >= departure_date))`
- `CHK_trips_status`: `(((status) = ANY ((ARRAY['DRAFT', 'PUBLISHED', 'CLOSED', 'CANCELLED', 'COMPLETED']))))`

Index:

- `IDX_trips_bureau`: `(bureau_id)`
- `IDX_trips_close_due` (parsial): `(registration_close_date) WHERE (((status) = 'PUBLISHED') AND (deleted_at IS NULL))`
- `IDX_trips_destination`: `(destination_id)`
- `IDX_trips_owner_user` (parsial): `(owner_user_id) WHERE (owner_user_id IS NOT NULL)`
- `IDX_trips_return_due` (parsial): `(return_date) WHERE (((status) = ANY ((ARRAY['PUBLISHED', 'CLOSED']))) AND (deleted_at IS NULL))`
- `IDX_trips_status_departure`: `(status, departure_date)`
- `IDX_trips_vehicle_type`: `(vehicle_type_id)`
- `UQ_b52d7225ee9f0e513fc13d3046d` (unik): `(source_offer_id)`

#### Tabel `trip_categories`

Penghubung trip dan kategori.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `trip_id` | `uuid` | — | — | PK, FK → `trips` | — |
| `category_id` | `uuid` | — | — | PK, FK → `categories` | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Index:

- `IDX_trip_categories_category`: `(category_id)`

#### Tabel `trip_images`

Lokasi file foto trip.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `trip_id` | `uuid` | — | — | FK → `trips`, UK | — |
| `image_type` | `varchar(20)` | — | — | — | — |
| `image_path` | `varchar(255)` | — | — | — | — |
| `is_primary` | `boolean` | — | `false` | — | — |
| `sort_order` | `smallint` | — | `'0'::smallint` | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_trip_images_primary_gallery`: `(((is_primary = false) OR ((image_type) = 'GALLERY')))`
- `CHK_trip_images_type`: `(((image_type) = ANY ((ARRAY['GALLERY', 'RUNDOWN', 'VEHICLE', 'ACCOMMODATION']))))`

Index:

- `IDX_trip_images_trip`: `(trip_id)`
- `UQ_trip_images_one_primary` (unik) (parsial): `(trip_id) WHERE (is_primary = true)`

#### Tabel `trip_pickup_points`

Titik jemput dan antar.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `trip_id` | `uuid` | — | — | FK → `trips` | — |
| `type` | `varchar(10)` | — | — | — | — |
| `name` | `varchar(120)` | — | — | — | — |
| `address` | `text` | Ya | — | — | — |
| `map_url` | `varchar(255)` | Ya | — | — | — |
| `pickup_time` | `time` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_trip_pickup_points_type`: `(((type) = ANY ((ARRAY['PICKUP', 'DROPOFF']))))`

Index:

- `IDX_trip_pickup_points_trip`: `(trip_id)`

#### Tabel `package_benefits`

Benefit milik satu trip atau satu penawaran.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `trip_id` | `uuid` | Ya | — | FK → `trips` | — |
| `offer_id` | `uuid` | Ya | — | FK → `trip_offers` | — |
| `name` | `varchar(150)` | — | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_package_benefits_one_owner`: `((((trip_id IS NOT NULL) AND (offer_id IS NULL)) OR ((trip_id IS NULL) AND (offer_id IS NOT NULL))))`

Index:

- `IDX_package_benefits_offer`: `(offer_id)`
- `IDX_package_benefits_trip`: `(trip_id)`

#### Tabel `trip_weather_predictions`

Prediksi cuaca harian per trip.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `trip_id` | `uuid` | — | — | FK → `trips` | — |
| `target_date` | `date` | — | — | — | — |
| `weather_condition` | `varchar(30)` | — | — | — | — |
| `temp_min` | `numeric(4,1)` | Ya | — | — | — |
| `temp_max` | `numeric(4,1)` | Ya | — | — | — |
| `rain_probability` | `smallint` | Ya | — | — | — |
| `advice` | `varchar(255)` | Ya | — | — | — |
| `model_version` | `varchar(30)` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

Unik gabungan: `(trip_id, target_date)`.

`CHECK`:

- `CHK_trip_weather_condition`: `(((weather_condition) = ANY ((ARRAY['CERAH', 'BERAWAN', 'HUJAN_RINGAN', 'HUJAN_LEBAT']))))`
- `CHK_trip_weather_rain`: `(((rain_probability IS NULL) OR ((rain_probability >= 0) AND (rain_probability <= 100))))`

Index:

- `UQ_trip_weather_trip_date` (unik): `(trip_id, target_date)`

### Pemesanan, Pembayaran & Ulasan

#### Tabel `bookings`

Pesanan.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `booking_code` | `varchar(20)` | — | — | UK | Kode yang ditunjukkan saat check-in |
| `user_id` | `uuid` | — | — | FK → `users` | — |
| `trip_id` | `uuid` | — | — | FK → `trips` | — |
| `pickup_point_id` | `uuid` | Ya | — | FK → `trip_pickup_points` | — |
| `participant_count` | `smallint` | — | — | — | — |
| `total_amount` | `numeric(12,2)` | — | — | — | Dihitung server |
| `status` | `varchar(16)` | — | `'PENDING_PAYMENT'` | — | — |
| `expires_at` | `timestamptz` | — | — | — | — |
| `paid_at` | `timestamptz` | Ya | — | — | — |
| `cancelled_at` | `timestamptz` | Ya | — | — | — |
| `cancel_reason` | `text` | Ya | — | — | — |
| `refund_amount` | `numeric(12,2)` | Ya | — | — | — |
| `refund_status` | `varchar(12)` | — | `'NONE'` | — | — |
| `refund_attempts` | `smallint` | — | `'0'::smallint` | — | — |
| `refund_processing_at` | `timestamptz` | Ya | — | — | — |
| `refund_last_error` | `varchar(255)` | Ya | — | — | — |
| `refund_account` | `text` | Ya | — | — | — |
| `notes` | `text` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

`CHECK`:

- `CHK_bookings_participant_count`: `((participant_count >= 1))`
- `CHK_bookings_refund_amount`: `(((refund_amount IS NULL) OR ((refund_amount >= (0)) AND (refund_amount <= total_amount))))`
- `CHK_bookings_refund_status`: `(((refund_status) = ANY ((ARRAY['NONE', 'PENDING', 'REFUNDED']))))`
- `CHK_bookings_status`: `(((status) = ANY ((ARRAY['PENDING_PAYMENT', 'PAID', 'EXPIRED', 'CANCELLED']))))`
- `CHK_bookings_total_amount`: `((total_amount > (0)))`

Index:

- `IDX_bookings_refund_pending` (parsial): `(refund_status, refund_attempts) WHERE (((refund_status) = 'PENDING') AND (deleted_at IS NULL))`
- `IDX_bookings_status_expires`: `(status, expires_at)`
- `IDX_bookings_trip_status_expires`: `(trip_id, status, expires_at)`
- `IDX_bookings_user_created`: `(user_id, created_at)`
- `UQ_796e0227e4beff186bdd72ac53b` (unik): `(booking_code)`

#### Tabel `booking_passengers`

Peserta dalam pesanan.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `booking_id` | `uuid` | — | — | FK → `bookings` | — |
| `full_name` | `varchar(100)` | — | — | — | — |
| `phone` | `varchar(20)` | Ya | — | — | — |
| `is_checked_in` | `boolean` | — | `false` | — | — |
| `checked_in_at` | `timestamptz` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_booking_passengers_checkin`: `((((is_checked_in = false) AND (checked_in_at IS NULL)) OR ((is_checked_in = true) AND (checked_in_at IS NOT NULL))))`

Index:

- `IDX_booking_passengers_booking_id`: `(booking_id)`

#### Tabel `payments`

Percobaan pembayaran Midtrans.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `booking_id` | `uuid` | — | — | FK → `bookings` | — |
| `order_id` | `varchar(50)` | — | — | UK | — |
| `amount` | `numeric(12,2)` | — | — | — | — |
| `platform_fee` | `numeric(12,2)` | — | `'0'::numeric` | — | Belum diisi lewat API |
| `snap_token` | `varchar(100)` | Ya | — | — | — |
| `payment_method` | `varchar(30)` | Ya | — | — | — |
| `status` | `varchar(12)` | — | `'PENDING'` | — | — |
| `raw_notification` | `jsonb` | Ya | — | — | — |
| `paid_at` | `timestamptz` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_payments_amount`: `((amount > (0)))`
- `CHK_payments_status`: `(((status) = ANY ((ARRAY['PENDING', 'SETTLEMENT', 'EXPIRED', 'FAILED', 'REFUNDED']))))`

Index:

- `IDX_payments_booking_id`: `(booking_id)`
- `UQ_b2f7b823a21562eeca20e72b006` (unik): `(order_id)`

#### Tabel `booking_logs`

Riwayat status pesanan.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `booking_id` | `uuid` | — | — | FK → `bookings` | — |
| `actor_id` | `uuid` | Ya | — | FK → `users` | — |
| `from_status` | `varchar(16)` | Ya | — | — | — |
| `to_status` | `varchar(16)` | — | — | — | — |
| `note` | `varchar(255)` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Index:

- `IDX_booking_logs_booking_created`: `(booking_id, created_at)`
- `IDX_booking_logs_created`: `(created_at)`

#### Tabel `reminder_logs`

Pengingat yang sudah dikirim.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `booking_id` | `uuid` | — | — | FK → `bookings` | — |
| `kind` | `varchar(2)` | — | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Unik gabungan: `(booking_id, kind)`.

`CHECK`:

- `CHK_reminder_logs_kind`: `(((kind) = ANY ((ARRAY['H7', 'H3', 'H1']))))`

Index:

- `UQ_reminder_logs_booking_kind` (unik): `(booking_id, kind)`

#### Tabel `ratings`

Ulasan dan balasan Biro.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `booking_id` | `uuid` | — | — | FK → `bookings`, UK | — |
| `score` | `smallint` | — | — | — | — |
| `comment` | `text` | Ya | — | — | — |
| `reply` | `text` | Ya | — | — | — |
| `replied_at` | `timestamptz` | Ya | — | — | — |
| `is_hidden` | `boolean` | — | `false` | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

`CHECK`:

- `CHK_ratings_reply`: `(((reply IS NULL) OR ((char_length(reply) >= 1) AND (char_length(reply) <= 500))))`
- `CHK_ratings_score`: `(((score >= 1) AND (score <= 5)))`

Index:

- `IDX_ratings_hidden_created`: `(is_hidden, created_at)`
- `UQ_ratings_booking` (unik): `(booking_id)`

### Request Custom Trip

#### Tabel `trip_requests`

Permintaan trip custom.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | — | — | FK → `users` | — |
| `destination_id` | `uuid` | — | — | FK → `destinations` | — |
| `vehicle_type_id` | `uuid` | Ya | — | FK → `vehicle_types` | — |
| `people_count` | `smallint` | — | — | — | — |
| `duration_days` | `smallint` | — | — | — | — |
| `start_date` | `date` | — | — | — | — |
| `places` | `jsonb` | Ya | — | — | — |
| `notes` | `text` | Ya | — | — | — |
| `status` | `varchar(10)` | — | `'OPEN'` | — | — |
| `expires_at` | `timestamptz` | — | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

`CHECK`:

- `CHK_trip_requests_duration`: `((duration_days >= 1))`
- `CHK_trip_requests_people`: `((people_count >= 1))`
- `CHK_trip_requests_status`: `(((status) = ANY ((ARRAY['OPEN', 'AWARDED', 'EXPIRED', 'CANCELLED']))))`

Index:

- `IDX_trip_requests_status_expires`: `(status, expires_at)`
- `IDX_trip_requests_user`: `(user_id, created_at)`

#### Tabel `trip_offers`

Penawaran Biro atas request.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `request_id` | `uuid` | — | — | FK → `trip_requests` | — |
| `bureau_id` | `uuid` | — | — | FK → `bureaus` | — |
| `vehicle_type_id` | `uuid` | — | — | FK → `vehicle_types` | — |
| `price_per_person` | `numeric(12,2)` | — | — | — | — |
| `facilities` | `jsonb` | — | — | — | — |
| `description` | `text` | — | — | — | — |
| `rundown_image_path` | `varchar(255)` | Ya | — | — | — |
| `contact_name` | `varchar(100)` | — | — | — | — |
| `contact_phone` | `varchar(20)` | — | — | — | — |
| `status` | `varchar(12)` | — | `'SUBMITTED'` | — | — |
| `revision_count` | `smallint` | — | `'0'::smallint` | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |
| `deleted_at` | `timestamptz` | Ya | — | — | — |

Unik gabungan: `(request_id, bureau_id)`.

`CHECK`:

- `CHK_trip_offers_price`: `((price_per_person > (0)))`
- `CHK_trip_offers_status`: `(((status) = ANY ((ARRAY['SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED']))))`

Index:

- `IDX_trip_offers_bureau_status`: `(bureau_id, status)`
- `UQ_trip_offers_request_bureau` (unik): `(request_id, bureau_id)`

### Komunikasi, Notifikasi & AI

#### Tabel `conversations`

Percakapan Wisatawan dengan Biro.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `tourist_id` | `uuid` | — | — | FK → `users` | — |
| `bureau_id` | `uuid` | — | — | FK → `bureaus` | — |
| `trip_id` | `uuid` | Ya | — | FK → `trips` | — |
| `last_message_at` | `timestamptz` | Ya | — | — | — |
| `tourist_last_read_at` | `timestamptz` | Ya | — | — | — |
| `bureau_last_read_at` | `timestamptz` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

Unik gabungan: `(tourist_id, bureau_id)`.

Index:

- `IDX_conversations_bureau_last`: `(bureau_id, last_message_at)`
- `IDX_conversations_tourist_last`: `(tourist_id, last_message_at)`
- `UQ_conversations_tourist_bureau` (unik): `(tourist_id, bureau_id)`

#### Tabel `conversation_messages`

Pesan percakapan.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `conversation_id` | `uuid` | — | — | FK → `conversations` | — |
| `sender_id` | `uuid` | — | — | FK → `users` | — |
| `kind` | `varchar(20)` | — | `'TEXT'` | — | — |
| `body` | `text` | — | — | — | — |
| `trip_id` | `uuid` | Ya | — | — | — |
| `booking_id` | `uuid` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_conv_messages_body`: `(((char_length(body) >= 1) AND (char_length(body) <= 1000)))`
- `CHK_conv_messages_kind`: `(((kind) = ANY ((ARRAY['TEXT', 'BOOKING_CONFIRM', 'ANNOUNCEMENT']))))`

Index:

- `IDX_conv_messages_conversation_created`: `(conversation_id, created_at)`

#### Tabel `notifications`

Notifikasi dalam aplikasi.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | — | — | FK → `users` | — |
| `type` | `varchar(30)` | — | — | — | — |
| `title` | `varchar(150)` | — | — | — | — |
| `body` | `text` | Ya | — | — | — |
| `ref_type` | `varchar(30)` | Ya | — | — | — |
| `ref_id` | `uuid` | Ya | — | — | ID objek sesuai `ref_type`, tanpa FK |
| `is_read` | `boolean` | — | `false` | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_notifications_ref_type`: `(((ref_type IS NULL) OR ((ref_type) = ANY ((ARRAY['BOOKING', 'REQUEST', 'OFFER', 'TRIP', 'CONVERSATION'])))))`
- `CHK_notifications_type`: `(((type) = ANY ((ARRAY['PAYMENT_PAID', 'BOOKING_NEW', 'BOOKING_EXPIRED', 'BOOKING_CANCELLED', 'REFUND_UPDATE', 'TRIP_REMINDER', 'RATE_REMINDER', 'REQUEST_NEW', 'OFFER_NEW', 'OFFER_ACCEPTED', 'OFFER_REJECTED', 'BIRO_VERIFIED', 'BIRO_REJECTED', 'CHAT_NEW', 'RATING_REPLY', 'TRIP_HIDDEN', 'TRIP_UNHIDDEN']))))`

Index:

- `IDX_notifications_user_read_created`: `(user_id, is_read, created_at)`

#### Tabel `notification_deliveries`

Outbox pengiriman email/push.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `notification_id` | `uuid` | — | — | FK → `notifications` | — |
| `channel` | `varchar(10)` | — | — | — | — |
| `status` | `varchar(10)` | — | `'PENDING'` | — | — |
| `attempts` | `smallint` | — | `'0'::smallint` | — | — |
| `last_error` | `varchar(255)` | Ya | — | — | — |
| `next_attempt_at` | `timestamptz` | — | `now()` | — | — |
| `sent_at` | `timestamptz` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

Unik gabungan: `(notification_id, channel)`.

`CHECK`:

- `CHK_notification_deliveries_channel`: `(((channel) = ANY ((ARRAY['EMAIL', 'PUSH']))))`
- `CHK_notification_deliveries_status`: `(((status) = ANY ((ARRAY['PENDING', 'SENT', 'FAILED', 'SKIPPED']))))`

Index:

- `IDX_notification_deliveries_due`: `(status, next_attempt_at)`
- `UQ_notification_deliveries_channel` (unik): `(notification_id, channel)`

#### Tabel `device_tokens`

Token push perangkat.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | — | — | FK → `users` | — |
| `token` | `varchar(512)` | — | — | UK | — |
| `platform` | `varchar(10)` | — | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |
| `updated_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_device_tokens_platform`: `(((platform) = ANY ((ARRAY['ANDROID', 'IOS', 'WEB']))))`

Index:

- `IDX_device_tokens_user`: `(user_id)`
- `UQ_device_tokens_token` (unik): `(token)`

#### Tabel `chatbot_messages`

Riwayat chatbot AI.

| Kolom | Tipe | Null | Default | Kunci | Keterangan |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `id` | `uuid` | — | `uuid_generate_v4()` | PK | — |
| `user_id` | `uuid` | Ya | — | FK → `users` | — |
| `session_id` | `uuid` | — | — | — | — |
| `sender` | `varchar(5)` | — | — | — | — |
| `message` | `text` | — | — | — | — |
| `intent` | `varchar(40)` | Ya | — | — | — |
| `confidence` | `numeric(4,3)` | Ya | — | — | — |
| `created_at` | `timestamptz` | — | `now()` | — | — |

`CHECK`:

- `CHK_chatbot_messages_confidence`: `(((confidence IS NULL) OR ((confidence >= (0)) AND (confidence <= (1)))))`
- `CHK_chatbot_messages_sender`: `(((sender) = ANY ((ARRAY['USER', 'BOT']))))`

Index:

- `IDX_chatbot_messages_session_created`: `(session_id, created_at)`

## 4. Ringkasan Partial Index

| Index | Tabel | Unik |
| :--- | :--- | :---: |
| `IDX_bookings_refund_pending` | `bookings` | — |
| `UQ_trip_images_one_primary` | `trip_images` | Ya |
| `IDX_trips_close_due` | `trips` | — |
| `IDX_trips_owner_user` | `trips` | — |
| `IDX_trips_return_due` | `trips` | — |
| `UQ_users_email_active` | `users` | Ya |

## 5. Konvensi Desain

- Nama `snake_case` di database, `camelCase` di TypeScript.
- Primary key `uuid` (`uuid_generate_v4()`, ekstensi `uuid-ossp`), kecuali bila tabel di atas menyebut kunci gabungan.
- Nilai terbatas memakai `varchar` + `CHECK`, bukan tipe enum.
- Uang memakai `numeric(12,2)`; waktu kejadian memakai `timestamptz`; jadwal perjalanan memakai `date`/`time`.
- Password, OTP, dan refresh token disimpan sebagai hash.

## 6. SQL Skema (hasil `pg_dump`)

Dihasilkan dari database hasil migrasi. Ini ilustrasi setara; sumber resmi tetap file migrasi.

```sql
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA public;

CREATE TABLE booking_logs (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    booking_id uuid NOT NULL,
    actor_id uuid,
    from_status character varying(16),
    to_status character varying(16) NOT NULL,
    note character varying(255),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE booking_passengers (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    booking_id uuid NOT NULL,
    full_name character varying(100) NOT NULL,
    phone character varying(20),
    is_checked_in boolean DEFAULT false NOT NULL,
    checked_in_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_booking_passengers_checkin" CHECK ((((is_checked_in = false) AND (checked_in_at IS NULL)) OR ((is_checked_in = true) AND (checked_in_at IS NOT NULL))))
);

CREATE TABLE bookings (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    booking_code character varying(20) NOT NULL,
    user_id uuid NOT NULL,
    trip_id uuid NOT NULL,
    pickup_point_id uuid,
    participant_count smallint NOT NULL,
    total_amount numeric(12,2) NOT NULL,
    status character varying(16) DEFAULT 'PENDING_PAYMENT'::character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    paid_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    cancel_reason text,
    refund_amount numeric(12,2),
    refund_status character varying(12) DEFAULT 'NONE'::character varying NOT NULL,
    refund_attempts smallint DEFAULT '0'::smallint NOT NULL,
    refund_processing_at timestamp with time zone,
    refund_last_error character varying(255),
    refund_account text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_bookings_participant_count" CHECK ((participant_count >= 1)),
    CONSTRAINT "CHK_bookings_refund_amount" CHECK (((refund_amount IS NULL) OR ((refund_amount >= (0)::numeric) AND (refund_amount <= total_amount)))),
    CONSTRAINT "CHK_bookings_refund_status" CHECK (((refund_status)::text = ANY ((ARRAY['NONE'::character varying, 'PENDING'::character varying, 'REFUNDED'::character varying])::text[]))),
    CONSTRAINT "CHK_bookings_status" CHECK (((status)::text = ANY ((ARRAY['PENDING_PAYMENT'::character varying, 'PAID'::character varying, 'EXPIRED'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT "CHK_bookings_total_amount" CHECK ((total_amount > (0)::numeric))
);

CREATE TABLE bureau_documents (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    bureau_id uuid NOT NULL,
    doc_type character varying(10) NOT NULL,
    file_path character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_bureau_documents_doc_type" CHECK (((doc_type)::text = ANY ((ARRAY['NIB'::character varying, 'NPWP'::character varying, 'KTP_PJ'::character varying, 'SIUP'::character varying, 'LAINNYA'::character varying])::text[])))
);

CREATE TABLE bureaus (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    company_name character varying(150) NOT NULL,
    company_phone character varying(20) NOT NULL,
    address text,
    city character varying(80),
    description text,
    logo_path character varying(255),
    verification_status character varying(12) DEFAULT 'UNVERIFIED'::character varying NOT NULL,
    verification_note text,
    verified_by uuid,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_bureaus_verification_status" CHECK (((verification_status)::text = ANY ((ARRAY['UNVERIFIED'::character varying, 'PENDING'::character varying, 'VERIFIED'::character varying, 'REJECTED'::character varying])::text[])))
);

CREATE TABLE categories (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    name character varying(50) NOT NULL,
    slug character varying(50) NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone
);

CREATE TABLE chatbot_messages (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid,
    session_id uuid NOT NULL,
    sender character varying(5) NOT NULL,
    message text NOT NULL,
    intent character varying(40),
    confidence numeric(4,3),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_chatbot_messages_confidence" CHECK (((confidence IS NULL) OR ((confidence >= (0)::numeric) AND (confidence <= (1)::numeric)))),
    CONSTRAINT "CHK_chatbot_messages_sender" CHECK (((sender)::text = ANY ((ARRAY['USER'::character varying, 'BOT'::character varying])::text[])))
);

CREATE TABLE conversation_messages (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    conversation_id uuid NOT NULL,
    sender_id uuid NOT NULL,
    kind character varying(20) DEFAULT 'TEXT'::character varying NOT NULL,
    body text NOT NULL,
    trip_id uuid,
    booking_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_conv_messages_body" CHECK (((char_length(body) >= 1) AND (char_length(body) <= 1000))),
    CONSTRAINT "CHK_conv_messages_kind" CHECK (((kind)::text = ANY ((ARRAY['TEXT'::character varying, 'BOOKING_CONFIRM'::character varying, 'ANNOUNCEMENT'::character varying])::text[])))
);

CREATE TABLE conversations (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    tourist_id uuid NOT NULL,
    bureau_id uuid NOT NULL,
    trip_id uuid,
    last_message_at timestamp with time zone,
    tourist_last_read_at timestamp with time zone,
    bureau_last_read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE destinations (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    name character varying(100) NOT NULL,
    province character varying(80) NOT NULL,
    city character varying(80),
    latitude numeric(9,6) NOT NULL,
    longitude numeric(9,6) NOT NULL,
    elevation integer,
    weather_station_city character varying(80),
    is_lens_supported boolean DEFAULT false NOT NULL,
    lens_class_name character varying(80),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_destinations_latitude" CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))),
    CONSTRAINT "CHK_destinations_longitude" CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))
);

CREATE TABLE device_tokens (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    token character varying(512) NOT NULL,
    platform character varying(10) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_device_tokens_platform" CHECK (((platform)::text = ANY ((ARRAY['ANDROID'::character varying, 'IOS'::character varying, 'WEB'::character varying])::text[])))
);

CREATE TABLE login_logs (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid,
    email character varying(150) NOT NULL,
    role character varying(15),
    success boolean NOT NULL,
    reason character varying(100),
    ip_address character varying(45),
    user_agent character varying(255),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE notification_deliveries (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    notification_id uuid NOT NULL,
    channel character varying(10) NOT NULL,
    status character varying(10) DEFAULT 'PENDING'::character varying NOT NULL,
    attempts smallint DEFAULT '0'::smallint NOT NULL,
    last_error character varying(255),
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_notification_deliveries_channel" CHECK (((channel)::text = ANY ((ARRAY['EMAIL'::character varying, 'PUSH'::character varying])::text[]))),
    CONSTRAINT "CHK_notification_deliveries_status" CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'SENT'::character varying, 'FAILED'::character varying, 'SKIPPED'::character varying])::text[])))
);

CREATE TABLE notifications (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    type character varying(30) NOT NULL,
    title character varying(150) NOT NULL,
    body text,
    ref_type character varying(30),
    ref_id uuid,
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_notifications_ref_type" CHECK (((ref_type IS NULL) OR ((ref_type)::text = ANY ((ARRAY['BOOKING'::character varying, 'REQUEST'::character varying, 'OFFER'::character varying, 'TRIP'::character varying, 'CONVERSATION'::character varying])::text[])))),
    CONSTRAINT "CHK_notifications_type" CHECK (((type)::text = ANY ((ARRAY['PAYMENT_PAID'::character varying, 'BOOKING_NEW'::character varying, 'BOOKING_EXPIRED'::character varying, 'BOOKING_CANCELLED'::character varying, 'REFUND_UPDATE'::character varying, 'TRIP_REMINDER'::character varying, 'RATE_REMINDER'::character varying, 'REQUEST_NEW'::character varying, 'OFFER_NEW'::character varying, 'OFFER_ACCEPTED'::character varying, 'OFFER_REJECTED'::character varying, 'BIRO_VERIFIED'::character varying, 'BIRO_REJECTED'::character varying, 'CHAT_NEW'::character varying, 'RATING_REPLY'::character varying, 'TRIP_HIDDEN'::character varying, 'TRIP_UNHIDDEN'::character varying])::text[])))
);

CREATE TABLE package_benefits (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    trip_id uuid,
    offer_id uuid,
    name character varying(150) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_package_benefits_one_owner" CHECK ((((trip_id IS NOT NULL) AND (offer_id IS NULL)) OR ((trip_id IS NULL) AND (offer_id IS NOT NULL))))
);

CREATE TABLE password_reset_tokens (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    otp_hash character varying(255) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts smallint DEFAULT '0'::smallint NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE payments (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    booking_id uuid NOT NULL,
    order_id character varying(50) NOT NULL,
    amount numeric(12,2) NOT NULL,
    platform_fee numeric(12,2) DEFAULT '0'::numeric NOT NULL,
    snap_token character varying(100),
    payment_method character varying(30),
    status character varying(12) DEFAULT 'PENDING'::character varying NOT NULL,
    raw_notification jsonb,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_payments_amount" CHECK ((amount > (0)::numeric)),
    CONSTRAINT "CHK_payments_status" CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'SETTLEMENT'::character varying, 'EXPIRED'::character varying, 'FAILED'::character varying, 'REFUNDED'::character varying])::text[])))
);

CREATE TABLE permission_audit_logs (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    actor_id uuid,
    action character varying(30) NOT NULL,
    target_type character varying(20) NOT NULL,
    target_id uuid,
    detail jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE permissions (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    code character varying(80) NOT NULL,
    action character varying(30) NOT NULL,
    subject character varying(40) NOT NULL,
    conditions jsonb,
    inverted boolean DEFAULT false NOT NULL,
    description character varying(255),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE ratings (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    booking_id uuid NOT NULL,
    score smallint NOT NULL,
    comment text,
    reply text,
    replied_at timestamp with time zone,
    is_hidden boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_ratings_reply" CHECK (((reply IS NULL) OR ((char_length(reply) >= 1) AND (char_length(reply) <= 500)))),
    CONSTRAINT "CHK_ratings_score" CHECK (((score >= 1) AND (score <= 5)))
);

CREATE TABLE refresh_tokens (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    token_hash character varying(255) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE reminder_logs (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    booking_id uuid NOT NULL,
    kind character varying(2) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_reminder_logs_kind" CHECK (((kind)::text = ANY ((ARRAY['H7'::character varying, 'H3'::character varying, 'H1'::character varying])::text[])))
);

CREATE TABLE role_permissions (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    role_id uuid NOT NULL,
    permission_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE roles (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    name character varying(40) NOT NULL,
    description character varying(255),
    base_role character varying(12) NOT NULL,
    is_system boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_roles_base_role" CHECK (((base_role)::text = ANY ((ARRAY['WISATAWAN'::character varying, 'BIRO'::character varying, 'ADMIN'::character varying])::text[])))
);

CREATE TABLE trip_categories (
    trip_id uuid NOT NULL,
    category_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE trip_images (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    trip_id uuid NOT NULL,
    image_type character varying(20) NOT NULL,
    image_path character varying(255) NOT NULL,
    is_primary boolean DEFAULT false NOT NULL,
    sort_order smallint DEFAULT '0'::smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_trip_images_primary_gallery" CHECK (((is_primary = false) OR ((image_type)::text = 'GALLERY'::text))),
    CONSTRAINT "CHK_trip_images_type" CHECK (((image_type)::text = ANY ((ARRAY['GALLERY'::character varying, 'RUNDOWN'::character varying, 'VEHICLE'::character varying, 'ACCOMMODATION'::character varying])::text[])))
);

CREATE TABLE trip_offers (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    request_id uuid NOT NULL,
    bureau_id uuid NOT NULL,
    vehicle_type_id uuid NOT NULL,
    price_per_person numeric(12,2) NOT NULL,
    facilities jsonb NOT NULL,
    description text NOT NULL,
    rundown_image_path character varying(255),
    contact_name character varying(100) NOT NULL,
    contact_phone character varying(20) NOT NULL,
    status character varying(12) DEFAULT 'SUBMITTED'::character varying NOT NULL,
    revision_count smallint DEFAULT '0'::smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_trip_offers_price" CHECK ((price_per_person > (0)::numeric)),
    CONSTRAINT "CHK_trip_offers_status" CHECK (((status)::text = ANY ((ARRAY['SUBMITTED'::character varying, 'ACCEPTED'::character varying, 'REJECTED'::character varying, 'WITHDRAWN'::character varying, 'EXPIRED'::character varying])::text[])))
);

CREATE TABLE trip_pickup_points (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    trip_id uuid NOT NULL,
    type character varying(10) NOT NULL,
    name character varying(120) NOT NULL,
    address text,
    map_url character varying(255),
    pickup_time time without time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_trip_pickup_points_type" CHECK (((type)::text = ANY ((ARRAY['PICKUP'::character varying, 'DROPOFF'::character varying])::text[])))
);

CREATE TABLE trip_requests (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    vehicle_type_id uuid,
    people_count smallint NOT NULL,
    duration_days smallint NOT NULL,
    start_date date NOT NULL,
    places jsonb,
    notes text,
    status character varying(10) DEFAULT 'OPEN'::character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_trip_requests_duration" CHECK ((duration_days >= 1)),
    CONSTRAINT "CHK_trip_requests_people" CHECK ((people_count >= 1)),
    CONSTRAINT "CHK_trip_requests_status" CHECK (((status)::text = ANY ((ARRAY['OPEN'::character varying, 'AWARDED'::character varying, 'EXPIRED'::character varying, 'CANCELLED'::character varying])::text[])))
);

CREATE TABLE trip_weather_predictions (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    trip_id uuid NOT NULL,
    target_date date NOT NULL,
    weather_condition character varying(30) NOT NULL,
    temp_min numeric(4,1),
    temp_max numeric(4,1),
    rain_probability smallint,
    advice character varying(255),
    model_version character varying(30),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "CHK_trip_weather_condition" CHECK (((weather_condition)::text = ANY ((ARRAY['CERAH'::character varying, 'BERAWAN'::character varying, 'HUJAN_RINGAN'::character varying, 'HUJAN_LEBAT'::character varying])::text[]))),
    CONSTRAINT "CHK_trip_weather_rain" CHECK (((rain_probability IS NULL) OR ((rain_probability >= 0) AND (rain_probability <= 100))))
);

CREATE TABLE trips (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    bureau_id uuid NOT NULL,
    destination_id uuid NOT NULL,
    vehicle_type_id uuid NOT NULL,
    title character varying(150) NOT NULL,
    description text,
    price numeric(12,2) NOT NULL,
    capacity smallint NOT NULL,
    departure_date date NOT NULL,
    return_date date NOT NULL,
    departure_time time without time zone,
    registration_open_date date NOT NULL,
    registration_close_date date NOT NULL,
    accommodation_name character varying(120),
    accommodation_detail text,
    status character varying(12) DEFAULT 'DRAFT'::character varying NOT NULL,
    is_custom boolean DEFAULT false NOT NULL,
    owner_user_id uuid,
    source_offer_id uuid,
    is_hidden boolean DEFAULT false NOT NULL,
    hidden_reason text,
    hidden_by uuid,
    hidden_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_trips_capacity_positive" CHECK ((capacity > 0)),
    CONSTRAINT "CHK_trips_close_before_departure" CHECK ((registration_close_date <= departure_date)),
    CONSTRAINT "CHK_trips_custom_consistency" CHECK ((((is_custom = false) AND (owner_user_id IS NULL) AND (source_offer_id IS NULL)) OR ((is_custom = true) AND (owner_user_id IS NOT NULL) AND (source_offer_id IS NOT NULL)))),
    CONSTRAINT "CHK_trips_hidden_consistency" CHECK (((is_hidden = false) OR (hidden_at IS NOT NULL))),
    CONSTRAINT "CHK_trips_open_before_close" CHECK ((registration_open_date <= registration_close_date)),
    CONSTRAINT "CHK_trips_price_positive" CHECK ((price > (0)::numeric)),
    CONSTRAINT "CHK_trips_return_after_departure" CHECK ((return_date >= departure_date)),
    CONSTRAINT "CHK_trips_status" CHECK (((status)::text = ANY ((ARRAY['DRAFT'::character varying, 'PUBLISHED'::character varying, 'CLOSED'::character varying, 'CANCELLED'::character varying, 'COMPLETED'::character varying])::text[])))
);

CREATE TABLE user_roles (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    role_id uuid NOT NULL,
    assigned_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE users (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    name character varying(100) NOT NULL,
    email character varying(150) NOT NULL,
    phone character varying(20) NOT NULL,
    password_hash character varying(255) NOT NULL,
    role character varying(15) NOT NULL,
    city character varying(80),
    province character varying(80),
    avatar_path character varying(255),
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_users_role" CHECK (((role)::text = ANY ((ARRAY['WISATAWAN'::character varying, 'BIRO'::character varying, 'ADMIN'::character varying])::text[])))
);

CREATE TABLE vehicle_types (
    id uuid DEFAULT uuid_generate_v4() NOT NULL,
    name character varying(80) NOT NULL,
    seat_layout character varying(15),
    seat_count smallint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT "CHK_vehicle_types_seat_count_positive" CHECK ((seat_count > 0))
);

ALTER TABLE ONLY package_benefits
    ADD CONSTRAINT "PK_0e3e2c54105fb87048728c747ae" PRIMARY KEY (id);

ALTER TABLE ONLY ratings
    ADD CONSTRAINT "PK_0f31425b073219379545ad68ed9" PRIMARY KEY (id);

ALTER TABLE ONLY conversation_messages
    ADD CONSTRAINT "PK_113248f25c4c0a7c179b3f5a609" PRIMARY KEY (id);

ALTER TABLE ONLY login_logs
    ADD CONSTRAINT "PK_15f7b02ad55d5ba905b2962ebab" PRIMARY KEY (id);

ALTER TABLE ONLY trip_offers
    ADD CONSTRAINT "PK_194ea83cee0778ce59744fa464c" PRIMARY KEY (id);

ALTER TABLE ONLY payments
    ADD CONSTRAINT "PK_197ab7af18c93fbb0c9b28b4a59" PRIMARY KEY (id);

ALTER TABLE ONLY categories
    ADD CONSTRAINT "PK_24dbc6126a28ff948da33e97d3b" PRIMARY KEY (id);

ALTER TABLE ONLY trip_weather_predictions
    ADD CONSTRAINT "PK_3bc1a4d6b13584fe9b423c6e345" PRIMARY KEY (id);

ALTER TABLE ONLY permission_audit_logs
    ADD CONSTRAINT "PK_49174317d9b9185a3fe02f80506" PRIMARY KEY (id);

ALTER TABLE ONLY booking_logs
    ADD CONSTRAINT "PK_63131ad20a9f304596d16926349" PRIMARY KEY (id);

ALTER TABLE ONLY destinations
    ADD CONSTRAINT "PK_69c5e8db964dcb83d3a0640f3c7" PRIMARY KEY (id);

ALTER TABLE ONLY notifications
    ADD CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY (id);

ALTER TABLE ONLY trip_pickup_points
    ADD CONSTRAINT "PK_702a6410686ae295a120327ed1c" PRIMARY KEY (id);

ALTER TABLE ONLY bureaus
    ADD CONSTRAINT "PK_7248c38d3e1d140ab9880a17de9" PRIMARY KEY (id);

ALTER TABLE ONLY vehicle_types
    ADD CONSTRAINT "PK_73d1e40f4add7f4f6947acad3a8" PRIMARY KEY (id);

ALTER TABLE ONLY refresh_tokens
    ADD CONSTRAINT "PK_7d8bee0204106019488c4c50ffa" PRIMARY KEY (id);

ALTER TABLE ONLY trip_images
    ADD CONSTRAINT "PK_7f833994ab54739b6b1273c3507" PRIMARY KEY (id);

ALTER TABLE ONLY notification_deliveries
    ADD CONSTRAINT "PK_81daeff81f237bd384f7cfc4a4c" PRIMARY KEY (id);

ALTER TABLE ONLY role_permissions
    ADD CONSTRAINT "PK_84059017c90bfcb701b8fa42297" PRIMARY KEY (id);

ALTER TABLE ONLY device_tokens
    ADD CONSTRAINT "PK_84700be257607cfb1f9dc2e52c3" PRIMARY KEY (id);

ALTER TABLE ONLY bureau_documents
    ADD CONSTRAINT "PK_87da1c1eb3a080330f53f7effb3" PRIMARY KEY (id);

ALTER TABLE ONLY user_roles
    ADD CONSTRAINT "PK_8acd5cf26ebd158416f477de799" PRIMARY KEY (id);

ALTER TABLE ONLY permissions
    ADD CONSTRAINT "PK_920331560282b8bd21bb02290df" PRIMARY KEY (id);

ALTER TABLE ONLY users
    ADD CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY (id);

ALTER TABLE ONLY trip_categories
    ADD CONSTRAINT "PK_b61c6dcdf4beb1a1e4dd98a6769" PRIMARY KEY (trip_id, category_id);

ALTER TABLE ONLY reminder_logs
    ADD CONSTRAINT "PK_b829028c9baa35c1f66188c186d" PRIMARY KEY (id);

ALTER TABLE ONLY bookings
    ADD CONSTRAINT "PK_bee6805982cc1e248e94ce94957" PRIMARY KEY (id);

ALTER TABLE ONLY roles
    ADD CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY (id);

ALTER TABLE ONLY booking_passengers
    ADD CONSTRAINT "PK_cc75ac043d2aee4cca8907ae5d7" PRIMARY KEY (id);

ALTER TABLE ONLY password_reset_tokens
    ADD CONSTRAINT "PK_d16bebd73e844c48bca50ff8d3d" PRIMARY KEY (id);

ALTER TABLE ONLY trip_requests
    ADD CONSTRAINT "PK_e467e5f59e6d5e559cfa2404a1d" PRIMARY KEY (id);

ALTER TABLE ONLY conversations
    ADD CONSTRAINT "PK_ee34f4f7ced4ec8681f26bf04ef" PRIMARY KEY (id);

ALTER TABLE ONLY trips
    ADD CONSTRAINT "PK_f71c231dee9c05a9522f9e840f5" PRIMARY KEY (id);

ALTER TABLE ONLY chatbot_messages
    ADD CONSTRAINT "PK_fa71cffb10870b351cfad908cfc" PRIMARY KEY (id);

ALTER TABLE ONLY bureaus
    ADD CONSTRAINT "REL_72715fc7a3b0ea2bc4678d14ea" UNIQUE (user_id);

ALTER TABLE ONLY categories
    ADD CONSTRAINT "UQ_420d9f679d41281f282f5bc7d09" UNIQUE (slug);

ALTER TABLE ONLY vehicle_types
    ADD CONSTRAINT "UQ_521e89eb074cfce4a101397064f" UNIQUE (name);

ALTER TABLE ONLY bookings
    ADD CONSTRAINT "UQ_796e0227e4beff186bdd72ac53b" UNIQUE (booking_code);

ALTER TABLE ONLY categories
    ADD CONSTRAINT "UQ_8b0be371d28245da6e4f4b61878" UNIQUE (name);

ALTER TABLE ONLY refresh_tokens
    ADD CONSTRAINT "UQ_a7838d2ba25be1342091b6695f1" UNIQUE (token_hash);

ALTER TABLE ONLY payments
    ADD CONSTRAINT "UQ_b2f7b823a21562eeca20e72b006" UNIQUE (order_id);

ALTER TABLE ONLY destinations
    ADD CONSTRAINT "UQ_b32fdaf5fa464fff063b9c4c4cb" UNIQUE (name);

ALTER TABLE ONLY trips
    ADD CONSTRAINT "UQ_b52d7225ee9f0e513fc13d3046d" UNIQUE (source_offer_id);

ALTER TABLE ONLY conversations
    ADD CONSTRAINT "UQ_conversations_tourist_bureau" UNIQUE (tourist_id, bureau_id);

ALTER TABLE ONLY destinations
    ADD CONSTRAINT "UQ_d794a48ab2f8d677e5aeadc121e" UNIQUE (lens_class_name);

ALTER TABLE ONLY device_tokens
    ADD CONSTRAINT "UQ_device_tokens_token" UNIQUE (token);

ALTER TABLE ONLY notification_deliveries
    ADD CONSTRAINT "UQ_notification_deliveries_channel" UNIQUE (notification_id, channel);

ALTER TABLE ONLY permissions
    ADD CONSTRAINT "UQ_permissions_code" UNIQUE (code);

ALTER TABLE ONLY ratings
    ADD CONSTRAINT "UQ_ratings_booking" UNIQUE (booking_id);

ALTER TABLE ONLY reminder_logs
    ADD CONSTRAINT "UQ_reminder_logs_booking_kind" UNIQUE (booking_id, kind);

ALTER TABLE ONLY role_permissions
    ADD CONSTRAINT "UQ_role_permissions_role_permission" UNIQUE (role_id, permission_id);

ALTER TABLE ONLY roles
    ADD CONSTRAINT "UQ_roles_name" UNIQUE (name);

ALTER TABLE ONLY trip_offers
    ADD CONSTRAINT "UQ_trip_offers_request_bureau" UNIQUE (request_id, bureau_id);

ALTER TABLE ONLY trip_weather_predictions
    ADD CONSTRAINT "UQ_trip_weather_trip_date" UNIQUE (trip_id, target_date);

ALTER TABLE ONLY user_roles
    ADD CONSTRAINT "UQ_user_roles_user_role" UNIQUE (user_id, role_id);

CREATE INDEX "IDX_booking_logs_booking_created" ON booking_logs USING btree (booking_id, created_at);

CREATE INDEX "IDX_booking_logs_created" ON booking_logs USING btree (created_at);

CREATE INDEX "IDX_booking_passengers_booking_id" ON booking_passengers USING btree (booking_id);

CREATE INDEX "IDX_bookings_refund_pending" ON bookings USING btree (refund_status, refund_attempts) WHERE (((refund_status)::text = 'PENDING'::text) AND (deleted_at IS NULL));

CREATE INDEX "IDX_bookings_status_expires" ON bookings USING btree (status, expires_at);

CREATE INDEX "IDX_bookings_trip_status_expires" ON bookings USING btree (trip_id, status, expires_at);

CREATE INDEX "IDX_bookings_user_created" ON bookings USING btree (user_id, created_at);

CREATE INDEX "IDX_bureau_documents_bureau_id" ON bureau_documents USING btree (bureau_id);

CREATE INDEX "IDX_bureaus_verification_status" ON bureaus USING btree (verification_status);

CREATE INDEX "IDX_chatbot_messages_session_created" ON chatbot_messages USING btree (session_id, created_at);

CREATE INDEX "IDX_conv_messages_conversation_created" ON conversation_messages USING btree (conversation_id, created_at);

CREATE INDEX "IDX_conversations_bureau_last" ON conversations USING btree (bureau_id, last_message_at);

CREATE INDEX "IDX_conversations_tourist_last" ON conversations USING btree (tourist_id, last_message_at);

CREATE INDEX "IDX_device_tokens_user" ON device_tokens USING btree (user_id);

CREATE INDEX "IDX_login_logs_created_at" ON login_logs USING btree (created_at);

CREATE INDEX "IDX_login_logs_email_created_at" ON login_logs USING btree (email, created_at);

CREATE INDEX "IDX_notification_deliveries_due" ON notification_deliveries USING btree (status, next_attempt_at);

CREATE INDEX "IDX_notifications_user_read_created" ON notifications USING btree (user_id, is_read, created_at);

CREATE INDEX "IDX_package_benefits_offer" ON package_benefits USING btree (offer_id);

CREATE INDEX "IDX_package_benefits_trip" ON package_benefits USING btree (trip_id);

CREATE INDEX "IDX_password_reset_tokens_user_created" ON password_reset_tokens USING btree (user_id, created_at);

CREATE INDEX "IDX_payments_booking_id" ON payments USING btree (booking_id);

CREATE INDEX "IDX_permission_audit_created" ON permission_audit_logs USING btree (created_at);

CREATE INDEX "IDX_permission_audit_target" ON permission_audit_logs USING btree (target_type, target_id);

CREATE INDEX "IDX_permissions_subject" ON permissions USING btree (subject);

CREATE INDEX "IDX_ratings_hidden_created" ON ratings USING btree (is_hidden, created_at);

CREATE INDEX "IDX_refresh_tokens_expires_at" ON refresh_tokens USING btree (expires_at);

CREATE INDEX "IDX_refresh_tokens_user_id" ON refresh_tokens USING btree (user_id);

CREATE INDEX "IDX_refresh_tokens_user_revoked" ON refresh_tokens USING btree (user_id, revoked);

CREATE INDEX "IDX_role_permissions_permission" ON role_permissions USING btree (permission_id);

CREATE INDEX "IDX_trip_categories_category" ON trip_categories USING btree (category_id);

CREATE INDEX "IDX_trip_images_trip" ON trip_images USING btree (trip_id);

CREATE INDEX "IDX_trip_offers_bureau_status" ON trip_offers USING btree (bureau_id, status);

CREATE INDEX "IDX_trip_pickup_points_trip" ON trip_pickup_points USING btree (trip_id);

CREATE INDEX "IDX_trip_requests_status_expires" ON trip_requests USING btree (status, expires_at);

CREATE INDEX "IDX_trip_requests_user" ON trip_requests USING btree (user_id, created_at);

CREATE INDEX "IDX_trips_bureau" ON trips USING btree (bureau_id);

CREATE INDEX "IDX_trips_close_due" ON trips USING btree (registration_close_date) WHERE (((status)::text = 'PUBLISHED'::text) AND (deleted_at IS NULL));

CREATE INDEX "IDX_trips_destination" ON trips USING btree (destination_id);

CREATE INDEX "IDX_trips_owner_user" ON trips USING btree (owner_user_id) WHERE (owner_user_id IS NOT NULL);

CREATE INDEX "IDX_trips_return_due" ON trips USING btree (return_date) WHERE (((status)::text = ANY ((ARRAY['PUBLISHED'::character varying, 'CLOSED'::character varying])::text[])) AND (deleted_at IS NULL));

CREATE INDEX "IDX_trips_status_departure" ON trips USING btree (status, departure_date);

CREATE INDEX "IDX_trips_vehicle_type" ON trips USING btree (vehicle_type_id);

CREATE INDEX "IDX_user_roles_role" ON user_roles USING btree (role_id);

CREATE UNIQUE INDEX "UQ_trip_images_one_primary" ON trip_images USING btree (trip_id) WHERE (is_primary = true);

CREATE UNIQUE INDEX "UQ_users_email_active" ON users USING btree (email) WHERE (deleted_at IS NULL);

ALTER TABLE ONLY trips
    ADD CONSTRAINT "FK_0030d3a366b9e7c308f41f88e34" FOREIGN KEY (hidden_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY trips
    ADD CONSTRAINT "FK_05b35ad87eb5b4dc05b4dae648e" FOREIGN KEY (bureau_id) REFERENCES bureaus(id);

ALTER TABLE ONLY bureau_documents
    ADD CONSTRAINT "FK_05b51388d282f644c3180d181ea" FOREIGN KEY (bureau_id) REFERENCES bureaus(id) ON DELETE CASCADE;

ALTER TABLE ONLY bureaus
    ADD CONSTRAINT "FK_0c79ea701be7b6f738425c4f9b7" FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY trips
    ADD CONSTRAINT "FK_1116d5c537aa7d59f8304a1be9e" FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY conversations
    ADD CONSTRAINT "FK_152c962e3baf21a3e43bf8a91de" FOREIGN KEY (bureau_id) REFERENCES bureaus(id);

ALTER TABLE ONLY role_permissions
    ADD CONSTRAINT "FK_17022daf3f885f7d35423e9971e" FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE;

ALTER TABLE ONLY role_permissions
    ADD CONSTRAINT "FK_178199805b901ccd220ab7740ec" FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE;

ALTER TABLE ONLY device_tokens
    ADD CONSTRAINT "FK_17e1f528b993c6d55def4cf5bea" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY trip_offers
    ADD CONSTRAINT "FK_1948ff74f3e7e5afc5c4b358618" FOREIGN KEY (request_id) REFERENCES trip_requests(id) ON DELETE CASCADE;

ALTER TABLE ONLY booking_passengers
    ADD CONSTRAINT "FK_1e2d37c7eb82f4017a9a4a06bc8" FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE;

ALTER TABLE ONLY reminder_logs
    ADD CONSTRAINT "FK_2fc23eee63f1d0b9caab6796732" FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE;

ALTER TABLE ONLY trip_pickup_points
    ADD CONSTRAINT "FK_3578877e644f7d9350f678dd6b7" FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE;

ALTER TABLE ONLY conversations
    ADD CONSTRAINT "FK_3c61ff0b4a08a4ab0309eb1c6d7" FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE SET NULL;

ALTER TABLE ONLY trip_offers
    ADD CONSTRAINT "FK_3d7095401dec4feec68707f0e6d" FOREIGN KEY (bureau_id) REFERENCES bureaus(id);

ALTER TABLE ONLY refresh_tokens
    ADD CONSTRAINT "FK_3ddc983c5f7bcf132fd8732c3f4" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY trip_weather_predictions
    ADD CONSTRAINT "FK_3f421e24e74dbd7058ed9c8b915" FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE;

ALTER TABLE ONLY notification_deliveries
    ADD CONSTRAINT "FK_435486b970fffc3e33a7450ee97" FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE;

ALTER TABLE ONLY trip_requests
    ADD CONSTRAINT "FK_458b944aa0202001c13c89e1e47" FOREIGN KEY (vehicle_type_id) REFERENCES vehicle_types(id);

ALTER TABLE ONLY bookings
    ADD CONSTRAINT "FK_45fa98a28a6944e39d8a5754bd1" FOREIGN KEY (trip_id) REFERENCES trips(id);

ALTER TABLE ONLY password_reset_tokens
    ADD CONSTRAINT "FK_52ac39dd8a28730c63aeb428c9c" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY booking_logs
    ADD CONSTRAINT "FK_592fcc73817a4b8e6ad55c27275" FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY conversations
    ADD CONSTRAINT "FK_61d38e0d3a4884b765dd9d2bdb3" FOREIGN KEY (tourist_id) REFERENCES users(id);

ALTER TABLE ONLY chatbot_messages
    ADD CONSTRAINT "FK_63c9d3c1b6566a4efefcde116ea" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY bookings
    ADD CONSTRAINT "FK_64cd97487c5c42806458ab5520c" FOREIGN KEY (user_id) REFERENCES users(id);

ALTER TABLE ONLY booking_logs
    ADD CONSTRAINT "FK_6e3a4909bc427bce3d23f4b85a1" FOREIGN KEY (booking_id) REFERENCES bookings(id);

ALTER TABLE ONLY bureaus
    ADD CONSTRAINT "FK_72715fc7a3b0ea2bc4678d14eac" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY user_roles
    ADD CONSTRAINT "FK_87b8888186ca9769c960e926870" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY conversation_messages
    ADD CONSTRAINT "FK_8e166abf2dd2ee28670e53e6803" FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE;

ALTER TABLE ONLY notifications
    ADD CONSTRAINT "FK_9a8a82462cab47c73d25f49261f" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY trips
    ADD CONSTRAINT "FK_a1a75a97ae7388c662bc76bb621" FOREIGN KEY (destination_id) REFERENCES destinations(id);

ALTER TABLE ONLY trips
    ADD CONSTRAINT "FK_a49c603c34d45ac18e98057bba3" FOREIGN KEY (vehicle_type_id) REFERENCES vehicle_types(id);

ALTER TABLE ONLY trip_offers
    ADD CONSTRAINT "FK_a7c364355b5252a150ca5dd8f5e" FOREIGN KEY (vehicle_type_id) REFERENCES vehicle_types(id);

ALTER TABLE ONLY ratings
    ADD CONSTRAINT "FK_a97240e3a4cced7e52397450708" FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE;

ALTER TABLE ONLY trip_categories
    ADD CONSTRAINT "FK_ada21e6d4a24671afcd4f92fe49" FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE;

ALTER TABLE ONLY user_roles
    ADD CONSTRAINT "FK_b23c65e50a758245a33ee35fda1" FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE;

ALTER TABLE ONLY trip_images
    ADD CONSTRAINT "FK_cadbcfa5b6e10fec06fa12f0b13" FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE;

ALTER TABLE ONLY package_benefits
    ADD CONSTRAINT "FK_d2c5dbc4933f9a5ca410656e263" FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE;

ALTER TABLE ONLY bookings
    ADD CONSTRAINT "FK_d4cc5ad528b18383a34d7cabff3" FOREIGN KEY (pickup_point_id) REFERENCES trip_pickup_points(id);

ALTER TABLE ONLY trip_categories
    ADD CONSTRAINT "FK_d59e26064a239967c68ebfd64e8" FOREIGN KEY (category_id) REFERENCES categories(id);

ALTER TABLE ONLY trip_requests
    ADD CONSTRAINT "FK_dbd4e9bfba41003c574bc1a69dd" FOREIGN KEY (destination_id) REFERENCES destinations(id);

ALTER TABLE ONLY login_logs
    ADD CONSTRAINT "FK_e2dffa109d0d3dbd94a0a51669c" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY conversation_messages
    ADD CONSTRAINT "FK_e5739997f40b475e3455507dc7f" FOREIGN KEY (sender_id) REFERENCES users(id);

ALTER TABLE ONLY payments
    ADD CONSTRAINT "FK_e86edf76dc2424f123b9023a2b2" FOREIGN KEY (booking_id) REFERENCES bookings(id);

ALTER TABLE ONLY trip_requests
    ADD CONSTRAINT "FK_ed07eac0d34ee2fa8029e2aefaa" FOREIGN KEY (user_id) REFERENCES users(id);

ALTER TABLE ONLY package_benefits
    ADD CONSTRAINT "FK_package_benefits_offer_id" FOREIGN KEY (offer_id) REFERENCES trip_offers(id) ON DELETE CASCADE;
```

## 7. Catatan Audit

| No. | Tingkat | Temuan | Saran |
| :--- | :--- | :--- | :--- |
| 1 | **Tinggi** | Lima index (`IDX_trips_vehicle_type`, `IDX_trips_owner_user`, `IDX_trips_close_due`, `IDX_trips_return_due`, `IDX_bookings_refund_pending`) dan FK `FK_package_benefits_offer_id` hanya ada di migrasi, tidak dideklarasikan di entity. `migration:generate` akan menulis perintah `DROP` untuk keenamnya, dan `synchronize` (aktif bawaan pada `development`) juga akan membuangnya. | Tambahkan `@Index` dan relasi `offer` pada entity; periksa setiap migrasi hasil generate. |
| 2 | Rendah | `trips.source_offer_id` tidak memiliki FK ke `trip_offers`. | Tambahkan FK lewat migrasi bila integritas diperlukan. |
| 3 | Info | Komentar pada entity `trips` dan `package_benefits` menyebut FK ke penawaran "akan ditambahkan"; komentar `roles` masih menyebut `SUPERADMIN`. | Perbarui komentar. |
| 4 | Info | `bureaus.logo_path` dan `payments.platform_fee` ada di tabel tetapi tidak dipakai kode di luar entity. | Hapus atau implementasikan. |
