// Uji end-to-end modul Trip: aplikasi NestJS sungguhan + PostgreSQL sungguhan.
// Dijalankan hanya jika E2E_DB_HOST diisi, supaya `npm test` biasa tidak butuh database.
//   E2E_DB_HOST=127.0.0.1 E2E_DB_PORT=5433 E2E_DB_USER=... E2E_DB_PASS=... E2E_DB_NAME=tripzy_test npx vitest run test/trips.e2e.spec.ts
// PERINGATAN: isi schema "public" database itu DIHAPUS di awal uji. Pakai database khusus uji!
import { existsSync, readdirSync, rmSync } from 'fs';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { vi } from 'vitest';

const enabled = !!process.env.E2E_DB_HOST;
const STORAGE = '/tmp/tripzy-e2e-storage';
const ADMIN_EMAIL = 'admin@tripzy.com';
const ADMIN_PASS = 'Admin#2026x';
const PASS = 'Tripzy#2026';

// Foto palsu tapi "tanda pengenal" (magic bytes) PNG/JPG asli, cukup untuk lolos pemeriksaan isi file
const png = (n = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, n)]);
const pdf = () => Buffer.from('%PDF-1.4 palsu');

const addDays = (base: string, days: number) =>
  new Date(new Date(`${base}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);

describe.skipIf(!enabled)('Modul Trip (E2E, PostgreSQL asli)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let http: ReturnType<typeof request>;
  let todayStr: string;
  let storageSvc: any;
  let notifSvc: any;

  let adminToken: string, biroToken: string, biro2Token: string, wisToken: string;
  let ids: { dest: string; destBali: string; bus32: string; hiace: string; cat1: string; cat2: string; cat3: string };

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const tripCount = async () => Number((await ds.query('SELECT COUNT(*) c FROM trips'))[0].c);
  const filesOnDisk = () => (existsSync(`${STORAGE}/private/trips`) ? readdirSync(`${STORAGE}/private/trips`).length : 0);

  const tripBody = (over: Record<string, unknown> = {}) => ({
    destinationId: ids.dest,
    vehicleTypeId: ids.bus32,
    categoryIds: [ids.cat1],
    title: 'Bromo Sunrise 2D1N',
    description: 'Sunrise Penanjakan',
    price: 850000,
    capacity: 30,
    departureDate: addDays(todayStr, 20),
    returnDate: addDays(todayStr, 21),
    departureTime: '19:30',
    registrationOpenDate: todayStr,
    registrationCloseDate: addDays(todayStr, 15),
    accommodationName: 'Homestay Cemara',
    pickupPoints: [{ type: 'PICKUP', name: 'Terminal Purabaya', pickupTime: '19:30', mapUrl: 'https://maps.google.com/?q=1,2' }],
    benefits: ['Tiket masuk TNBTS', 'Jeep 4x4'],
    ...over,
  });

  // buat trip lewat HTTP (multipart)
  const createTrip = (token: string, body: Record<string, unknown>, files: { gallery?: number; rundown?: number } = {}) => {
    let r = http.post('/bureaus/me/trips').set(auth(token)).field('data', JSON.stringify(body));
    for (let i = 0; i < (files.gallery ?? 0); i++) r = r.attach('gallery', png(i + 1), `g${i}.png`);
    for (let i = 0; i < (files.rundown ?? 0); i++) r = r.attach('rundown', png(i + 50), `r${i}.png`);
    return r;
  };

  async function registerBiro(name: string, email: string) {
    await http.post('/auth/register-bureau').send({ name, email, phone: '0315551234', password: PASS, confirmPassword: PASS }).expect(201);
    return (await http.post('/auth/login').send({ email, password: PASS }).expect(200)).body.data.accessToken as string;
  }
  async function verifyBiro(token: string, email: string) {
    await http.post('/bureaus/me/documents').set(auth(token)).field('docType', 'NIB').attach('file', png(9), 'nib.png').expect(201);
    const bureauId = (await ds.query('SELECT b.id FROM bureaus b JOIN users u ON u.id=b.user_id WHERE u.email=$1', [email]))[0].id;
    await http.patch(`/admin/bureaus/${bureauId}/verification`).set(auth(adminToken)).send({ status: 'VERIFIED' }).expect(200);
  }

  beforeAll(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'development', JWT_SECRET: 'x'.repeat(40), THROTTLE_ENABLED: 'false',
      DB_HOST: process.env.E2E_DB_HOST, DB_PORT: process.env.E2E_DB_PORT ?? '5432',
      DB_USERNAME: process.env.E2E_DB_USER ?? 'postgres', DB_PASSWORD: process.env.E2E_DB_PASS ?? 'x',
      DB_DATABASE: process.env.E2E_DB_NAME ?? 'tripzy_test', DB_SYNCHRONIZE: 'true',
      UPLOAD_PRIVATE_DIR: `${STORAGE}/private`, ADMIN_PASSWORD: ADMIN_PASS, ADMIN_EMAIL,
    });
    rmSync(STORAGE, { recursive: true, force: true });

    // Mulai dari database kosong
    const clean = new DataSource({ type: 'postgres', host: process.env.DB_HOST, port: Number(process.env.DB_PORT), username: process.env.DB_USERNAME, password: process.env.DB_PASSWORD, database: process.env.DB_DATABASE });
    await clean.initialize();
    await clean.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await clean.destroy();

    const { AppModule } = await import('../src/app.module.js');
    const { TransformResponseInterceptor } = await import('../src/interceptors/transform-response/transform-response.interceptor.js');
    const { AllExceptionsFilter } = await import('../src/common/filters/all-exceptions.filter.js');
    const { validationExceptionFactory } = await import('../src/common/utils/validation-exception.factory.js');
    const { TripImageStorageService } = await import('../src/trips/trip-image-storage.service.js');
    const { NotificationsService } = await import('../src/notifications/notifications.service.js');
    const { todayWib } = await import('../src/common/utils/wib-date.util.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    // Sama persis dengan main.ts
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true }, exceptionFactory: validationExceptionFactory }));
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    await app.init();

    http = request(app.getHttpServer());
    ds = app.get(DataSource);
    storageSvc = app.get(TripImageStorageService);
    notifSvc = app.get(NotificationsService);
    todayStr = todayWib();

    adminToken = (await http.post('/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASS }).expect(200)).body.data.accessToken;
    biroToken = await registerBiro('PT Wirawan Tour', 'biro1@mail.com');
    biro2Token = await registerBiro('CV Lain Tour', 'biro2@mail.com');
    await http.post('/auth/register').send({ name: 'Rani Putri', email: 'rani@mail.com', phone: '081234567890', password: PASS, confirmPassword: PASS }).expect(201);
    wisToken = (await http.post('/auth/login').send({ email: 'rani@mail.com', password: PASS }).expect(200)).body.data.accessToken;

    const q = async (sql: string, p: unknown[] = []) => (await ds.query(sql, p))[0].id as string;
    const cats = await ds.query(`SELECT id FROM categories ORDER BY name LIMIT 3`);
    ids = {
      dest: await q(`SELECT id FROM destinations WHERE name='Gunung Bromo'`),
      destBali: await q(`SELECT id FROM destinations WHERE name='Pantai Kuta'`),
      bus32: await q(`SELECT id FROM vehicle_types WHERE name='Bus Besar + Legrest'`),
      hiace: await q(`SELECT id FROM vehicle_types WHERE name='Hiace Commuter'`),
      cat1: cats[0].id, cat2: cats[1].id, cat3: cats[2].id,
    };
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    rmSync(STORAGE, { recursive: true, force: true });
  });

  // ---------------------------------------------------------------- akses
  describe('Hak akses', () => {
    it('Biro belum VERIFIED ditolak 403 BUREAU_NOT_VERIFIED (TC-07)', async () => {
      const res = await createTrip(biroToken, tripBody()).expect(403);
      expect(res.body.errorCode).toBe('BUREAU_NOT_VERIFIED');
    });

    it('Wisatawan memanggil endpoint Biro -> 403 (TC-06)', async () => {
      await http.get('/bureaus/me/trips').set(auth(wisToken)).expect(403);
      await createTrip(wisToken, tripBody()).expect(403);
    });

    it('Tanpa token -> 401; Biro/Admin tidak boleh memakai daftar Wisatawan', async () => {
      await http.get('/trips').expect(401);
      await http.get('/trips').set(auth(biroToken)).expect(403);
      await http.get('/admin/trips').set(auth(wisToken)).expect(403);
      await http.get('/admin/trips').set(auth(biroToken)).expect(403);
    });

    it('setelah diverifikasi Admin, Biro boleh membuat trip', async () => {
      await verifyBiro(biroToken, 'biro1@mail.com');
      await verifyBiro(biro2Token, 'biro2@mail.com');
    });
  });

  // ---------------------------------------------------------------- buat
  describe('Buat trip', () => {
    it('DRAFT tanpa foto berhasil (201), kategori/titik jemput/benefit tersimpan', async () => {
      const res = await createTrip(biroToken, tripBody({ title: 'Draft Bromo' })).expect(201);
      const trip = res.body.data.trip;
      expect(res.body.message).toBe('Trip berhasil disimpan sebagai draft');
      expect(trip.status).toBe('DRAFT');
      expect(trip.categories).toHaveLength(1);
      expect(trip.pickupPoints).toHaveLength(1);
      expect(trip.benefits).toEqual(['Tiket masuk TNBTS', 'Jeep 4x4']);
      expect(trip.price).toBe(850000);
      expect(trip.seatsLeft).toBe(30);
      expect(trip.coverImageUrl).toBeNull();
    });

    it('terbitkan langsung TANPA foto ditolak 400 dan TIDAK ada baris trip tersisa (rollback)', async () => {
      const before = await tripCount();
      const res = await createTrip(biroToken, tripBody({ status: 'PUBLISHED' })).expect(400);
      expect(res.body.errorCode).toBe('TRIP_NOT_PUBLISHABLE');
      expect(res.body.errors.map((e: any) => e.field)).toEqual(expect.arrayContaining(['images.gallery', 'images.rundown']));
      expect(await tripCount()).toBe(before);
    });

    it('terbitkan langsung DENGAN foto berhasil; foto pertama otomatis sampul; file ada di disk', async () => {
      const res = await createTrip(biroToken, tripBody({ status: 'PUBLISHED', title: 'Bromo Terbit' }), { gallery: 2, rundown: 1 }).expect(201);
      const trip = res.body.data.trip;
      expect(trip.status).toBe('PUBLISHED');
      expect(trip.images.gallery).toHaveLength(2);
      expect(trip.images.gallery[0].isPrimary).toBe(true);
      expect(trip.images.gallery[1].isPrimary).toBe(false);
      expect(trip.images.rundown).toHaveLength(1);
      expect(trip.coverImageUrl).toBe(trip.images.gallery[0].url);
      expect(filesOnDisk()).toBe(3);
      expect(JSON.stringify(trip)).not.toContain('/uploads/'); // lokasi file server tidak bocor
    });

    it('ROLLBACK: file gagal ditulis di akhir -> baris database dibatalkan DAN file dibersihkan', async () => {
      const beforeTrips = await tripCount();
      const beforeFiles = filesOnDisk();
      const original = storageSvc.writeAll.bind(storageSvc);
      // Menulis file dulu lalu gagal, meniru "disk penuh di tengah jalan"
      const spy = vi.spyOn(storageSvc, 'writeAll').mockImplementation(async (planned: any) => {
        await original(planned);
        throw new Error('disk penuh (simulasi)');
      });

      const res = await createTrip(biroToken, tripBody({ status: 'PUBLISHED', title: 'Harus Batal' }), { gallery: 2, rundown: 1 });
      spy.mockRestore();

      expect(res.status).toBe(500);
      expect(await tripCount()).toBe(beforeTrips); // trip batal
      const orphan = await ds.query(`SELECT (SELECT COUNT(*) FROM trip_categories WHERE trip_id NOT IN (SELECT id FROM trips)) a,
        (SELECT COUNT(*) FROM trip_images) i`);
      expect(Number(orphan[0].a)).toBe(0);
      expect(filesOnDisk()).toBe(beforeFiles); // file yatim dibersihkan
    });

    it('aturan tanggal & kapasitas dilaporkan sekaligus (FR-B04, BR-03)', async () => {
      const res = await createTrip(biroToken, tripBody({
        capacity: 99, departureDate: todayStr, returnDate: addDays(todayStr, -1), registrationCloseDate: addDays(todayStr, 5),
      })).expect(400);
      const fields = res.body.errors.map((e: any) => e.field);
      expect(fields).toEqual(expect.arrayContaining(['capacity', 'returnDate', 'registrationCloseDate', 'departureDate']));
    });

    it('kapasitas 15 untuk Hiace (14 kursi) ditolak; 14 diterima', async () => {
      await createTrip(biroToken, tripBody({ vehicleTypeId: ids.hiace, capacity: 15 })).expect(400);
      await createTrip(biroToken, tripBody({ vehicleTypeId: ids.hiace, capacity: 14, title: 'Hiace 14' })).expect(201);
    });

    it('tanggal berangkat besok diterima, hari ini ditolak (nilai batas)', async () => {
      const tomorrow = addDays(todayStr, 1);
      await createTrip(biroToken, tripBody({ departureDate: tomorrow, returnDate: tomorrow, registrationCloseDate: tomorrow, title: 'Besok' })).expect(201);
      await createTrip(biroToken, tripBody({ departureDate: todayStr, returnDate: todayStr, registrationCloseDate: todayStr })).expect(400);
    });

    it('kategori: 3 ditolak, kembar ditolak, tidak ada ditolak', async () => {
      await createTrip(biroToken, tripBody({ categoryIds: [ids.cat1, ids.cat2, ids.cat3] })).expect(400);
      await createTrip(biroToken, tripBody({ categoryIds: [ids.cat1, ids.cat1] })).expect(400);
      await createTrip(biroToken, tripBody({ categoryIds: [] })).expect(400);
      await createTrip(biroToken, tripBody({ categoryIds: ['11111111-1111-4111-8111-111111111111'] })).expect(400);
      await createTrip(biroToken, tripBody({ categoryIds: [ids.cat1, ids.cat2], title: 'Dua kategori' })).expect(201);
    });

    it('JSON rusak / field data kosong / kolom asing -> 400', async () => {
      await http.post('/bureaus/me/trips').set(auth(biroToken)).field('data', '{rusak').expect(400);
      await http.post('/bureaus/me/trips').set(auth(biroToken)).field('lain', 'x').expect(400);
      await createTrip(biroToken, tripBody({ ownerUserId: 'x', isCustom: true })).expect(400); // whitelist
    });

    it('file PDF / terlalu besar ditolak dan tidak meninggalkan trip', async () => {
      const before = await tripCount();
      await http.post('/bureaus/me/trips').set(auth(biroToken)).field('data', JSON.stringify(tripBody())).attach('gallery', pdf(), 'x.png').expect(415);
      await http.post('/bureaus/me/trips').set(auth(biroToken)).field('data', JSON.stringify(tripBody())).attach('gallery', Buffer.concat([png(), Buffer.alloc(5 * 1024 * 1024)]), 'big.png').expect(413);
      expect(await tripCount()).toBe(before);
    });
  });

  // ---------------------------------------------------------------- ubah
  describe('Ubah, terbitkan, tutup, batalkan', () => {
    let draftId: string;

    beforeAll(async () => {
      draftId = (await createTrip(biroToken, tripBody({ title: 'Untuk Diubah' })).expect(201)).body.data.trip.id;
    });

    it('PATCH sebagian: harga & kapasitas berubah, sisanya tetap', async () => {
      const res = await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).send({ price: 900000, capacity: 28 }).expect(200);
      expect(res.body.data.trip.price).toBe(900000);
      expect(res.body.data.trip.capacity).toBe(28);
      expect(res.body.data.trip.title).toBe('Untuk Diubah');
    });

    it('kolom wajib dikirim null / body kosong / kapasitas melebihi kursi -> 400', async () => {
      await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).send({ title: null }).expect(400);
      await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).send({}).expect(400);
      await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).send({ capacity: 33 }).expect(400);
      await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).send({ status: 'PUBLISHED' }).expect(400); // status hanya lewat endpoint khusus
    });

    it('titik jemput, benefit, kategori diganti; titik tanpa id ditambah, yang tidak disebut dihapus', async () => {
      const before = (await http.get(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).expect(200)).body.data;
      const keepId = before.pickupPoints[0].id;
      const res = await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).send({
        pickupPoints: [{ id: keepId, type: 'PICKUP', name: 'Terminal Baru' }, { type: 'DROPOFF', name: 'Stasiun Gubeng' }],
        benefits: ['Makan 3x'], categoryIds: [ids.cat2],
      }).expect(200);
      const t = res.body.data.trip;
      expect(t.pickupPoints.map((p: any) => p.name).sort()).toEqual(['Stasiun Gubeng', 'Terminal Baru']);
      expect(t.pickupPoints.find((p: any) => p.name === 'Terminal Baru').id).toBe(keepId);
      expect(t.benefits).toEqual(['Makan 3x']);
      expect(t.categories.map((c: any) => c.id)).toEqual([ids.cat2]);
    });

    it('id titik jemput milik trip lain ditolak', async () => {
      const other = (await createTrip(biro2Token, tripBody({ title: 'Milik Biro2' })).expect(201)).body.data.trip;
      await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).send({ pickupPoints: [{ id: other.pickupPoints[0].id, type: 'PICKUP', name: 'x' }] }).expect(400);
    });

    it('Biro lain tidak bisa melihat/mengubah/menerbitkan/membatalkan (404, bukan 403) (BR-14)', async () => {
      await http.get(`/bureaus/me/trips/${draftId}`).set(auth(biro2Token)).expect(404);
      await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biro2Token)).send({ price: 1 }).expect(404);
      await http.patch(`/bureaus/me/trips/${draftId}/publish`).set(auth(biro2Token)).expect(404);
      await http.patch(`/bureaus/me/trips/${draftId}/cancel`).set(auth(biro2Token)).expect(404);
    });

    it('menerbitkan DRAFT tanpa foto ditolak; setelah foto diunggah berhasil', async () => {
      const r1 = await http.patch(`/bureaus/me/trips/${draftId}/publish`).set(auth(biroToken)).expect(400);
      expect(r1.body.errorCode).toBe('TRIP_NOT_PUBLISHABLE');
      expect((await http.get(`/bureaus/me/trips/${draftId}`).set(auth(biroToken))).body.data.status).toBe('DRAFT');

      await http.post(`/bureaus/me/trips/${draftId}/images`).set(auth(biroToken)).field('imageType', 'GALLERY').attach('files', png(1), 'a.png').expect(201);
      await http.post(`/bureaus/me/trips/${draftId}/images`).set(auth(biroToken)).field('imageType', 'RUNDOWN').attach('files', png(2), 'b.png').expect(201);

      const ok = await http.patch(`/bureaus/me/trips/${draftId}/publish`).set(auth(biroToken)).expect(200);
      expect(ok.body.data.trip.status).toBe('PUBLISHED');
      await http.patch(`/bureaus/me/trips/${draftId}/publish`).set(auth(biroToken)).expect(409); // sudah terbit
    });

    it('tutup pendaftaran: PUBLISHED -> CLOSED; menutup dua kali 409', async () => {
      const r = await http.patch(`/bureaus/me/trips/${draftId}/close`).set(auth(biroToken)).expect(200);
      expect(r.body.data.trip.status).toBe('CLOSED');
      await http.patch(`/bureaus/me/trips/${draftId}/close`).set(auth(biroToken)).expect(409);
    });

    it('batalkan: CLOSED -> CANCELLED; setelah itu tidak bisa diubah / dibatalkan lagi', async () => {
      const r = await http.patch(`/bureaus/me/trips/${draftId}/cancel`).set(auth(biroToken)).expect(200);
      expect(r.body.data.trip.status).toBe('CANCELLED');
      await http.patch(`/bureaus/me/trips/${draftId}`).set(auth(biroToken)).send({ price: 1000 }).expect(409);
      await http.patch(`/bureaus/me/trips/${draftId}/cancel`).set(auth(biroToken)).expect(409);
      await http.patch(`/bureaus/me/trips/${draftId}/close`).set(auth(biroToken)).expect(409);
    });

    it('PERMINTAAN SERENTAK: 10 kali terbitkan bersamaan -> tepat 1 berhasil, 9 ditolak 409 (kunci baris)', async () => {
      const id = (await createTrip(biroToken, tripBody({ title: 'Serentak' }), { gallery: 1, rundown: 1 }).expect(201)).body.data.trip.id;
      const results = await Promise.all(
        Array.from({ length: 10 }, () => http.patch(`/bureaus/me/trips/${id}/close`).set(auth(biroToken))),
      );
      // trip masih DRAFT -> semua close harus 409 ; kini uji publish serentak pada draft
      expect(results.every((r) => r.status === 409)).toBe(true);
      const draft = (await createTrip(biroToken, tripBody({ title: 'Serentak2' })).expect(201)).body.data.trip.id;
      await http.post(`/bureaus/me/trips/${draft}/images`).set(auth(biroToken)).field('imageType', 'GALLERY').attach('files', png(1), 'a.png');
      await http.post(`/bureaus/me/trips/${draft}/images`).set(auth(biroToken)).field('imageType', 'RUNDOWN').attach('files', png(2), 'b.png');
      const pubs = await Promise.all(Array.from({ length: 10 }, () => http.patch(`/bureaus/me/trips/${draft}/publish`).set(auth(biroToken))));
      expect(pubs.filter((r) => r.status === 200)).toHaveLength(1);
      expect(pubs.filter((r) => r.status === 409)).toHaveLength(9);
    });
  });

  // ---------------------------------------------------------------- foto
  describe('Foto', () => {
    let tripId: string;
    let imgs: any[];

    beforeAll(async () => {
      tripId = (await createTrip(biroToken, tripBody({ status: 'PUBLISHED', title: 'Uji Foto' }), { gallery: 3, rundown: 1 }).expect(201)).body.data.trip.id;
      imgs = (await http.get(`/bureaus/me/trips/${tripId}`).set(auth(biroToken))).body.data.images.gallery;
    });

    it('jadikan foto lain sampul: sampul lama turun otomatis (hanya 1 sampul)', async () => {
      const res = await http.patch(`/bureaus/me/trips/${tripId}/images/${imgs[2].id}`).set(auth(biroToken)).send({ isPrimary: true }).expect(200);
      const primaries = res.body.data.images.filter((i: any) => i.isPrimary);
      expect(primaries).toHaveLength(1);
      expect(primaries[0].id).toBe(imgs[2].id);
      const n = await ds.query(`SELECT COUNT(*) c FROM trip_images WHERE trip_id=$1 AND is_primary`, [tripId]);
      expect(Number(n[0].c)).toBe(1);
    });

    it('mematikan sampul langsung ditolak; RUNDOWN tidak bisa jadi sampul', async () => {
      await http.patch(`/bureaus/me/trips/${tripId}/images/${imgs[2].id}`).set(auth(biroToken)).send({ isPrimary: false }).expect(400);
      const rundownId = (await http.get(`/bureaus/me/trips/${tripId}`).set(auth(biroToken))).body.data.images.rundown[0].id;
      await http.patch(`/bureaus/me/trips/${tripId}/images/${rundownId}`).set(auth(biroToken)).send({ isPrimary: true }).expect(400);
    });

    it('hapus sampul: foto berikutnya otomatis jadi sampul, file di disk terhapus', async () => {
      const filesBefore = filesOnDisk();
      const res = await http.delete(`/bureaus/me/trips/${tripId}/images/${imgs[2].id}`).set(auth(biroToken)).expect(200);
      expect(filesOnDisk()).toBe(filesBefore - 1);
      const primaries = res.body.data.images.filter((i: any) => i.isPrimary);
      expect(primaries).toHaveLength(1);
      expect(primaries[0].id).not.toBe(imgs[2].id);
    });

    it('trip terbit: RUNDOWN terakhir tidak boleh dihapus (409) dan file tetap utuh', async () => {
      const rundownId = (await http.get(`/bureaus/me/trips/${tripId}`).set(auth(biroToken))).body.data.images.rundown[0].id;
      const filesBefore = filesOnDisk();
      const res = await http.delete(`/bureaus/me/trips/${tripId}/images/${rundownId}`).set(auth(biroToken)).expect(409);
      expect(res.body.errorCode).toBe('TRIP_NOT_PUBLISHABLE');
      expect(filesOnDisk()).toBe(filesBefore);
    });

    it('batas jumlah foto: RUNDOWN maksimal 3', async () => {
      await http.post(`/bureaus/me/trips/${tripId}/images`).set(auth(biroToken)).field('imageType', 'RUNDOWN').attach('files', png(1), 'a.png').attach('files', png(2), 'b.png').expect(201);
      await http.post(`/bureaus/me/trips/${tripId}/images`).set(auth(biroToken)).field('imageType', 'RUNDOWN').attach('files', png(3), 'c.png').expect(409);
    });

    it('unggah tanpa file / jenis salah / bukan gambar -> ditolak, tidak ada file tersisa', async () => {
      const filesBefore = filesOnDisk();
      await http.post(`/bureaus/me/trips/${tripId}/images`).set(auth(biroToken)).field('imageType', 'GALLERY').expect(400);
      await http.post(`/bureaus/me/trips/${tripId}/images`).set(auth(biroToken)).field('imageType', 'LAIN').attach('files', png(), 'a.png').expect(400);
      await http.post(`/bureaus/me/trips/${tripId}/images`).set(auth(biroToken)).field('imageType', 'GALLERY').attach('files', pdf(), 'a.png').expect(415);
      expect(filesOnDisk()).toBe(filesBefore);
    });

    it('ROLLBACK unggah foto: gagal tulis file -> tidak ada baris foto baru, file bersih', async () => {
      const n = async () => Number((await ds.query('SELECT COUNT(*) c FROM trip_images WHERE trip_id=$1', [tripId]))[0].c);
      const rowsBefore = await n();
      const filesBefore = filesOnDisk();
      const original = storageSvc.writeAll.bind(storageSvc);
      const spy = vi.spyOn(storageSvc, 'writeAll').mockImplementation(async (p: any) => { await original(p); throw new Error('simulasi'); });
      const res = await http.post(`/bureaus/me/trips/${tripId}/images`).set(auth(biroToken)).field('imageType', 'VEHICLE').attach('files', png(7), 'v.png');
      spy.mockRestore();
      expect(res.status).toBe(500);
      expect(await n()).toBe(rowsBefore);
      expect(filesOnDisk()).toBe(filesBefore);
    });

    it('file foto: Biro pemilik boleh; Wisatawan boleh untuk trip publik; trip DRAFT hanya pemilik/Admin', async () => {
      const draft = (await createTrip(biroToken, tripBody({ title: 'Draft Foto' }), { gallery: 1 }).expect(201)).body.data.trip;
      const draftImg = draft.images.gallery[0].url;
      const pubImg = (await http.get(`/bureaus/me/trips/${tripId}`).set(auth(biroToken))).body.data.images.gallery[0].url;

      const ok = await http.get(pubImg).set(auth(wisToken)).expect(200);
      expect(ok.headers['content-type']).toBe('image/png');
      await http.get(draftImg).set(auth(biroToken)).expect(200);
      await http.get(draftImg).set(auth(adminToken)).expect(200);
      await http.get(draftImg).set(auth(wisToken)).expect(404);
      await http.get(draftImg).set(auth(biro2Token)).expect(404);
      await http.get(pubImg).expect(401);
    });
  });

  // ---------------------------------------------------------------- wisatawan
  describe('Wisatawan: daftar & detail', () => {
    let a: string, b: string, c: string; // tiga trip terbit uji

    beforeAll(async () => {
      await ds.query(`UPDATE trips SET status='CANCELLED' WHERE status='PUBLISHED'`); // mulai dari daftar bersih
      const mk = async (token: string, over: Record<string, unknown>) =>
        (await createTrip(token, tripBody({ status: 'PUBLISHED', ...over }), { gallery: 1, rundown: 1 }).expect(201)).body.data.trip.id as string;
      a = await mk(biroToken, { title: 'Bromo Murah', price: 500000, departureDate: addDays(todayStr, 30), returnDate: addDays(todayStr, 31), registrationCloseDate: addDays(todayStr, 25), categoryIds: [ids.cat1] });
      b = await mk(biroToken, { title: 'Kuta Santai', destinationId: ids.destBali, price: 1500000, departureDate: addDays(todayStr, 40), returnDate: addDays(todayStr, 42), registrationCloseDate: addDays(todayStr, 35), categoryIds: [ids.cat2] });
      c = await mk(biro2Token, { title: 'Bromo Premium', price: 1000000, departureDate: addDays(todayStr, 50), returnDate: addDays(todayStr, 51), registrationCloseDate: addDays(todayStr, 45), categoryIds: [ids.cat1, ids.cat2] });
      await createTrip(biroToken, tripBody({ title: 'Masih Draft' })).expect(201);
    });

    const list = (qs = '') => http.get(`/trips${qs}`).set(auth(wisToken));
    const titles = (res: any) => res.body.data.items.map((i: any) => i.title);

    it('hanya trip PUBLISHED yang tampil, dengan paginasi', async () => {
      const res = await list().expect(200);
      expect(titles(res).sort()).toEqual(['Bromo Murah', 'Bromo Premium', 'Kuta Santai']);
      expect(res.body.data.meta).toEqual({ page: 1, limit: 10, totalItems: 3, totalPages: 1 });
      expect(res.body.data.items[0].coverImageUrl).toMatch(/^\/trips\/.+\/images\/.+/);
    });

    it('cari: judul, nama destinasi, nama Biro; huruf besar/kecil tidak berpengaruh; wildcard % dibaca biasa', async () => {
      expect(titles(await list('?search=bromo'))).toHaveLength(2);
      expect(titles(await list('?search=KUTA'))).toEqual(['Kuta Santai']); // judul DAN nama destinasi
      expect(titles(await list('?search=wirawan'))).toHaveLength(2); // nama Biro
      expect(titles(await list('?search=%25'))).toHaveLength(0); // "%" bukan wildcard
    });

    it('filter destinasi, provinsi, kategori (tanpa data dobel), harga, tanggal', async () => {
      expect(titles(await list(`?destinationId=${ids.destBali}`))).toEqual(['Kuta Santai']);
      expect(titles(await list('?province=bali'))).toEqual(['Kuta Santai']);
      const cat = await list(`?categoryId=${ids.cat2}`);
      expect(titles(cat).sort()).toEqual(['Bromo Premium', 'Kuta Santai']);
      expect(cat.body.data.meta.totalItems).toBe(2);
      expect(titles(await list('?minPrice=800000&maxPrice=1200000'))).toEqual(['Bromo Premium']);
      expect(titles(await list(`?dateFrom=${addDays(todayStr, 35)}&dateTo=${addDays(todayStr, 45)}`))).toEqual(['Kuta Santai']);
    });

    it('urut: termurah, terbaru, terlama', async () => {
      expect(titles(await list('?sort=CHEAPEST'))).toEqual(['Bromo Murah', 'Bromo Premium', 'Kuta Santai']);
      expect(titles(await list('?sort=NEWEST'))).toEqual(['Bromo Premium', 'Kuta Santai', 'Bromo Murah']);
      expect(titles(await list('?sort=OLDEST'))).toEqual(['Bromo Murah', 'Kuta Santai', 'Bromo Premium']);
    });

    it('paginasi: limit=2 memberi 2 halaman tanpa data hilang/dobel', async () => {
      const p1 = await list('?sort=CHEAPEST&limit=2&page=1');
      const p2 = await list('?sort=CHEAPEST&limit=2&page=2');
      expect(p1.body.data.meta).toMatchObject({ totalItems: 3, totalPages: 2 });
      expect([...titles(p1), ...titles(p2)]).toEqual(['Bromo Murah', 'Bromo Premium', 'Kuta Santai']);
    });

    it('masukan tidak valid -> 400 (sort salah, harga min > max, tanggal bukan nyata, limit 0, UUID salah)', async () => {
      await list('?sort=RATING').expect(400);
      await list('?minPrice=2000&maxPrice=1000').expect(400);
      await list('?dateFrom=2026-02-31').expect(400);
      await list('?limit=0').expect(400);
      await list('?categoryId=bukan-uuid').expect(400);
      await list('?foo=bar').expect(400);
    });

    it('detail: lengkap (Biro, kendaraan, foto, titik jemput, benefit) dan tidak membocorkan data internal', async () => {
      const res = await http.get(`/trips/${a}`).set(auth(wisToken)).expect(200);
      const t = res.body.data;
      expect(t).toMatchObject({ title: 'Bromo Murah', status: 'PUBLISHED', vehicle: { seatCount: 32 }, bureau: { companyName: 'PT Wirawan Tour' } });
      expect(t.images.rundown).toHaveLength(1);
      expect(t.pickupPoints[0].name).toBe('Terminal Purabaya');
      expect(t.moderation).toBeUndefined();
      expect(JSON.stringify(t)).not.toMatch(/hiddenReason|ownerUserId|sourceOfferId|imagePath/);
    });

    it('detail DRAFT / tidak ada / Trip Custom -> 404', async () => {
      const draftId = (await ds.query(`SELECT id FROM trips WHERE title='Masih Draft'`))[0].id;
      await http.get(`/trips/${draftId}`).set(auth(wisToken)).expect(404);
      await http.get(`/trips/11111111-1111-4111-8111-111111111111`).set(auth(wisToken)).expect(404);
      await http.get(`/trips/bukan-uuid`).set(auth(wisToken)).expect(400);
    });

    it('trip CLOSED tetap bisa dibuka di detail tetapi hilang dari daftar', async () => {
      await http.patch(`/bureaus/me/trips/${b}/close`).set(auth(biroToken)).expect(200);
      expect(titles(await list())).not.toContain('Kuta Santai');
      await http.get(`/trips/${b}`).set(auth(wisToken)).expect(200);
    });

    it('Biro dinonaktifkan -> tripnya hilang dari daftar dan detail (BR-12)', async () => {
      await ds.query(`UPDATE users SET is_active=false WHERE email='biro2@mail.com'`);
      expect(titles(await list())).not.toContain('Bromo Premium');
      await http.get(`/trips/${c}`).set(auth(wisToken)).expect(404);
      await ds.query(`UPDATE users SET is_active=true WHERE email='biro2@mail.com'`);
      expect(titles(await list())).toContain('Bromo Premium');
    });

    it('Biro tidak lagi VERIFIED -> tripnya hilang dari daftar', async () => {
      await ds.query(`UPDATE bureaus SET verification_status='REJECTED' WHERE company_name='CV Lain Tour'`);
      expect(titles(await list())).not.toContain('Bromo Premium');
      await ds.query(`UPDATE bureaus SET verification_status='VERIFIED' WHERE company_name='CV Lain Tour'`);
    });
  });

  // ---------------------------------------------------------------- admin
  describe('Admin: lihat semua & sembunyikan', () => {
    let tripId: string;

    beforeAll(async () => {
      tripId = (await ds.query(`SELECT id FROM trips WHERE title='Bromo Murah'`))[0].id;
    });

    it('Admin melihat semua trip (draft, batal, terbit) dan bisa memfilter', async () => {
      const all = await http.get('/admin/trips?limit=100').set(auth(adminToken)).expect(200);
      const statuses = new Set(all.body.data.items.map((i: any) => i.status));
      expect(statuses).toEqual(expect.objectContaining(new Set(['DRAFT', 'PUBLISHED', 'CANCELLED'])));
      const total = Number((await ds.query('SELECT COUNT(*) c FROM trips'))[0].c);
      expect(all.body.data.meta.totalItems).toBe(total);
      expect(all.body.data.items[0].moderation).toEqual({ isHidden: false, hiddenReason: null, hiddenAt: null });

      const draft = await http.get('/admin/trips?status=DRAFT&search=draft').set(auth(adminToken)).expect(200);
      expect(draft.body.data.items.every((i: any) => i.status === 'DRAFT')).toBe(true);
      await http.get('/admin/trips?isHidden=true').set(auth(adminToken)).expect(200);
      await http.get('/admin/trips?isHidden=abc').set(auth(adminToken)).expect(400);
    });

    it('sembunyikan: alasan wajib; trip hilang untuk Wisatawan; Biro dapat notifikasi & melihat alasannya', async () => {
      await http.patch(`/admin/trips/${tripId}/hide`).set(auth(adminToken)).send({}).expect(400);
      const res = await http.patch(`/admin/trips/${tripId}/hide`).set(auth(adminToken)).send({ reason: 'Foto tidak sesuai destinasi' }).expect(200);
      expect(res.body.data.trip.moderation.isHidden).toBe(true);
      expect(res.body.data.trip.status).toBe('PUBLISHED'); // status asli tidak berubah

      const wis = await http.get('/trips').set(auth(wisToken)).expect(200);
      expect(wis.body.data.items.map((i: any) => i.id)).not.toContain(tripId);
      await http.get(`/trips/${tripId}`).set(auth(wisToken)).expect(404);

      const own = await http.get(`/bureaus/me/trips/${tripId}`).set(auth(biroToken)).expect(200);
      expect(own.body.data.moderation.hiddenReason).toBe('Foto tidak sesuai destinasi');
      const notif = await http.get('/notifications').set(auth(biroToken)).expect(200);
      expect(notif.body.data.items.some((n: any) => n.type === 'TRIP_HIDDEN' && n.refId === tripId)).toBe(true);

      await http.patch(`/admin/trips/${tripId}/hide`).set(auth(adminToken)).send({ reason: 'lagi' }).expect(409);
    });

    it('trip tersembunyi: foto tidak bisa dibuka Wisatawan', async () => {
      const img = (await http.get(`/bureaus/me/trips/${tripId}`).set(auth(biroToken))).body.data.coverImageUrl;
      await http.get(img).set(auth(wisToken)).expect(404);
      await http.get(img).set(auth(biroToken)).expect(200);
    });

    it('pulihkan: tampil lagi persis seperti semula; memulihkan dua kali 409', async () => {
      await http.patch(`/admin/trips/${tripId}/unhide`).set(auth(adminToken)).expect(200);
      await http.get(`/trips/${tripId}`).set(auth(wisToken)).expect(200);
      await http.patch(`/admin/trips/${tripId}/unhide`).set(auth(adminToken)).expect(409);
      const notif = await http.get('/notifications').set(auth(biroToken)).expect(200);
      expect(notif.body.data.items.some((n: any) => n.type === 'TRIP_UNHIDDEN')).toBe(true);
    });

    it('ROLLBACK sembunyikan: notifikasi gagal disimpan -> trip TIDAK jadi tersembunyi', async () => {
      const spy = vi.spyOn(notifSvc, 'create').mockRejectedValue(new Error('notifikasi gagal (simulasi)'));
      const res = await http.patch(`/admin/trips/${tripId}/hide`).set(auth(adminToken)).send({ reason: 'uji rollback' });
      spy.mockRestore();
      expect(res.status).toBe(500);
      const row = (await ds.query('SELECT is_hidden, hidden_reason, hidden_by FROM trips WHERE id=$1', [tripId]))[0];
      expect(row).toEqual({ is_hidden: false, hidden_reason: null, hidden_by: null });
      await http.get(`/trips/${tripId}`).set(auth(wisToken)).expect(200);
    });

    it('trip tidak ada -> 404; Biro tidak boleh moderasi', async () => {
      await http.patch(`/admin/trips/11111111-1111-4111-8111-111111111111/hide`).set(auth(adminToken)).send({ reason: 'x' }).expect(404);
      await http.patch(`/admin/trips/${tripId}/hide`).set(auth(biroToken)).send({ reason: 'x' }).expect(403);
    });
  });

  describe('Dokumentasi Swagger', () => {
    it('dokumen /docs bisa dibuat dan memuat endpoint trip', async () => {
      const { DocumentBuilder, SwaggerModule } = await import('@nestjs/swagger');
      const doc = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
      expect(Object.keys(doc.paths)).toEqual(
        expect.arrayContaining(['/trips', '/trips/{id}', '/bureaus/me/trips', '/bureaus/me/trips/{id}/publish', '/admin/trips/{id}/hide']),
      );
    });
  });

  // ---------------------------------------------------------------- database
  describe('Aturan di level database', () => {
    it('CHECK menolak data yang salah walaupun lolos aplikasi', async () => {
      const t = (await ds.query('SELECT id FROM trips LIMIT 1'))[0].id;
      await expect(ds.query(`UPDATE trips SET capacity=0 WHERE id=$1`, [t])).rejects.toThrow(/CHK_trips_capacity_positive/);
      await expect(ds.query(`UPDATE trips SET return_date = departure_date - 1 WHERE id=$1`, [t])).rejects.toThrow(/CHK_trips_return_after_departure/);
      await expect(ds.query(`UPDATE trips SET status='ANEH' WHERE id=$1`, [t])).rejects.toThrow(/CHK_trips_status/);
      await expect(ds.query(`UPDATE trips SET is_custom=true WHERE id=$1`, [t])).rejects.toThrow(/CHK_trips_custom_consistency/);
      await expect(ds.query(`UPDATE trips SET is_hidden=true WHERE id=$1`, [t])).rejects.toThrow(/CHK_trips_hidden_consistency/);
    });

    it('hanya satu sampul per trip dijaga unique index parsial', async () => {
      const row = (await ds.query(`SELECT trip_id FROM trip_images WHERE is_primary LIMIT 1`))[0].trip_id;
      await expect(
        ds.query(`INSERT INTO trip_images (trip_id,image_type,image_path,is_primary) VALUES ($1,'GALLERY','/x.png',true)`, [row]),
      ).rejects.toThrow(/UQ_trip_images_one_primary/);
      await expect(
        ds.query(`INSERT INTO trip_images (trip_id,image_type,image_path,is_primary) VALUES ($1,'RUNDOWN','/x.png',true)`, [row]),
      ).rejects.toThrow();
    });
  });
});
