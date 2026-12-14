# Panduan Deploy Backend Tripzy ke VM (Debian 13) — Versi Mudah Dipahami

Panduan ini disusun langkah demi langkah dengan bahasa sederhana agar kamu bisa menjalankan backend Tripzy di server VM (Debian 13) tanpa bingung, dan tanpa memakai Neon.

---

## 1. Pahami Dulu Cara Kerjanya (Analogi Sederhana)

Bayangkan server VM kamu seperti sebuah **gedung kantor**:
* **Nginx (Port 80 / 443)** adalah **Resepsionis** di lobi depan. Hanya dia yang boleh menerima tamu dari internet (aplikasi Flutter atau Postman temanmu).
* **API NestJS (`api`)** adalah **Ruang Kerja** di dalam gedung. Tamu tidak bisa masuk langsung; semua permintaan harus lewat Resepsionis (Nginx).
* **Database PostgreSQL (`db`)** adalah **Brankas Data** di ruang paling dalam. Brankas ini terkunci rapat dari internet, hanya Ruang Kerja (`api`) yang boleh mengambil/menyimpan data ke sini.

**Apakah server mati kalau laptopku dimatikan?**
* Jika VM ada di **server kampus / VPS / Cloud**: Laptopmu mati, server **tetap hidup 24 jam** dan temanmu tetap bisa akses.
* Jika VM ada di **VirtualBox di dalam laptopmu**: Laptop mati = VM ikut mati.

---

## 2. Persiapan Awal di VM (Cukup Dilakukan Sekali)

Masuk ke terminal VM Debian 13 kamu, lalu jalankan perintah ini satu per satu:

```bash
# 1. Perbarui sistem VM
sudo apt update && sudo apt upgrade -y

# 2. Pasang Docker & Git
curl -fsSL https://get.docker.com | sudo sh
sudo apt install -y git ufw

# 3. Agar bisa menjalankan perintah docker tanpa sudo
sudo usermod -aG docker $USER
```
*(Setelah langkah 3, **logout lalu login lagi** ke VM agar izin Docker aktif).*

Cek apakah Docker sudah terpasang:
```bash
docker --version
docker compose version
```

Aktifkan firewall (kunci semua pintu kecuali SSH dan Web):
```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
```

*Catatan:* Jika sebelumnya di VM ada latihan lain (seperti LEMP / Apache / Nginx bawaan) yang memakai port 80, matikan dulu agar tidak bentrok (`docker ps` untuk cek container yang jalan).

---

## 3. Ambil Kode Proyek dari GitHub

Jalankan di terminal VM:
```bash
git clone https://github.com/pashalahh/be_tripzy.git tripzy
cd tripzy
```
*(Jika repo kamu diset Private, masukkan Personal Access Token GitHub saat diminta password).*

---

## 4. Atur File Rahasia (`.env`)

Salin contoh pengaturan menjadi file `.env`:
```bash
cp .env.example .env
nano .env
```

Isi bagian yang **wajib** saja:
1. **`DB_USERNAME`** = `tripzy`
2. **`DB_DATABASE`** = `tripzy_db`
3. **`DB_PASSWORD`** = isi password acak yang kuat (contoh buat otomatis di terminal: `openssl rand -base64 24`)
4. **`JWT_SECRET`** = isi teks acak minimal 32 karakter (contoh: `openssl rand -base64 48`)
5. **`ADMIN_EMAIL`** = `admin@tripzy.com`
6. **`ADMIN_PASSWORD`** = minimal 8 karakter, wajib ada angka dan simbol (contoh: `AdminTripzy#2026`)
7. **`MIDTRANS_MODE`** = isi `sandbox` (disertai `MIDTRANS_SERVER_KEY` dari Midtrans Sandbox). *Catatan: jika masih uji coba lokal tanpa Midtrans, isi `mock` — namun bila server menolak `mock` karena mode `production`, gunakan kunci Sandbox.*
8. **`SWAGGER_ENABLED`** = `true` *(tambahkan/hapus tanda `#` jika temanmu butuh membuka dokumentasi API di `/docs`)*.

**Yang TIDAK perlu diubah di `.env`:**
* `DB_HOST`, `DB_PORT`, `DB_SYNCHRONIZE`, `UPLOAD_PRIVATE_DIR`, dan `NODE_ENV` sudah diatur otomatis di dalam `docker-compose.prod.yml`.
* Variabel yang belum dipakai (seperti `MAIL_HOST`, `AI_SERVICE_URL`, `FIREBASE_*`, `DB_SSL`) **biarkan tetap diberi tanda `#` di depannya** agar tidak menyebabkan error validasi saat aplikasi menyala.

Cara menyimpan di `nano`: tekan **Ctrl + O**, lalu **Enter**, lalu **Ctrl + X**.

---

## 5. Nyalakan Backend Tripzy di VM

Jalankan perintah ini di folder `~/tripzy`:
```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Tunggu sekitar 30–60 detik, lalu cek statusnya:
```bash
# Pastikan db, api, dan nginx berstatus "Up" / "healthy"
docker compose -f docker-compose.prod.yml ps

# Cek apakah API merespons sehat (harus muncul JSON status "ok")
curl http://localhost/health
```

Jika ingin melihat log (catatan aktivitas) backend untuk memastikan tidak ada error:
```bash
docker compose -f docker-compose.prod.yml logs -f api
```
*(Tekan **Ctrl + C** untuk keluar dari tampilan log).*

Saat pertama kali menyala, backend akan **otomatis** membuat semua tabel database (migrasi), mengisi data master (destinasi, kategori, kendaraan), mengisi Role & Permission RBAC, dan membuat akun Admin pertama.

---

## 6. Cara Temanmu (Flutter / Postman) Mengakses Server

1. Cari tahu IP publik VM kamu (misalnya `103.xxx.xxx.xxx`).
2. Tes buka di browser HP/laptop temanmu:
   `http://<IP-VM-KAMU>/health`
3. Jika muncul tulisan JSON `"status": "ok"`, artinya berhasil!
4. Di aplikasi Flutter atau Postman temanmu, cukup ganti `baseUrl` menjadi:
   `http://<IP-VM-KAMU>` (tanpa `:3000`, karena sudah lewat Resepsionis Nginx di port 80).

---

## 7. Cara Update Kode Jika Ada Perubahan di GitHub

Setiap kali kamu *push* kode baru dari laptop ke GitHub, cukup jalankan 2 baris ini di VM:
```bash
cd ~/tripzy
git pull
docker compose -f docker-compose.prod.yml up -d --build
```
Data di database **aman dan tidak akan hilang** karena tersimpan di volume Docker.

---

## 8. Backup & Pemulihan Database (Penting untuk Cloud Computing)

**Menjalankan backup manual:**
```bash
chmod +x deploy/scripts/backup.sh
./deploy/scripts/backup.sh
```
Hasil backup tersimpan di folder `~/tripzy-backups/` (berisi file database `db-*.sql.gz` dan file unggahan `storage-*.tar.gz`).

**Menjadwalkan backup otomatis setiap hari jam 02.30 pagi:**
```bash
crontab -e
```
Tambahkan baris ini di paling bawah, lalu simpan:
```cron
30 2 * * * /home/<username-vm>/tripzy/deploy/scripts/backup.sh >> /home/<username-vm>/tripzy-backups/backup.log 2>&1
```

**Cara memulihkan (restore) database jika terjadi masalah:**
```bash
gunzip -c ~/tripzy-backups/db-<nama-file>.sql.gz | docker compose -f docker-compose.prod.yml exec -T db sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'
```

---

## 9. Melihat Isi Database dengan Aman (Adminer)

Karena database terkunci dari internet, kalau kamu mau melihat isi tabel lewat browser laptop:
1. Di terminal VM, nyalakan Adminer:
   ```bash
   docker compose -f docker-compose.prod.yml --profile tools up -d adminer
   ```
2. Di terminal **laptopmu** (bukan VM), buat terowongan SSH:
   ```bash
   ssh -L 8282:127.0.0.1:8282 <username-vm>@<IP-VM>
   ```
3. Buka browser di laptopmu ke `http://localhost:8282`.
   * System: `PostgreSQL`
   * Server: `db`
   * Username, Password, Database: sesuai isi `.env` VM kamu.

---

## 10. Mengatasi Masalah Umum

* **`curl http://localhost/health` gagal:** Cek penyebabnya dengan `docker compose -f docker-compose.prod.yml logs api`. Biasanya ada variabel `.env` yang kosong atau `JWT_SECRET` kurang dari 32 karakter.
* **Dari VM bisa diakses, dari laptop teman tidak bisa:** Pastikan firewall penyedia cloud / jaringan kampus mengizinkan port `80` masuk.
* **Error `port is already allocated`:** Ada aplikasi/container lain yang sedang memakai port `80`. Cek dengan `docker ps` lalu hentikan container yang berebut.
