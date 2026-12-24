import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { BureauTripsService } from './bureau-trips.service.js';
import { Trip } from './entities/trip.entity.js';
import { TripImage } from './entities/trip-image.entity.js';
import { TripCategory } from './entities/trip-category.entity.js';
import { TripPickupPoint } from './entities/trip-pickup-point.entity.js';
import { TripStatus } from './enums/trip-status.enum.js';
import { TripImageType } from './enums/trip-image-type.enum.js';
import { TripImageStorageService } from './trip-image-storage.service.js';
import { TripSeatsService } from './trip-seats.service.js';
import { TripViewService } from './trip-view.service.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { VehicleType } from '../vehicle-types/entities/vehicle-type.entity.js';
import { Category } from '../categories/entities/category.entity.js';
import { addDaysWib } from '../common/utils/wib-date.util.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Booking } from '../bookings/entities/booking.entity.js';
import { BookingStatus } from '../bookings/enums/booking.enums.js';
import { BureauTripImagesService } from './bureau-trip-images.service.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]);
const file = () => ({ buffer: PNG, size: PNG.length, originalname: 'a.png' });

describe('BureauTripsService', () => {
  let service: BureauTripsService;
  let trip: Record<string, unknown>;

  const bureausService = { findByUserId: vi.fn() };
  const viewService = { toCards: vi.fn(), toDetail: vi.fn(), listImages: vi.fn() };
  const seatsService = { countReserved: vi.fn() };
  const notifications = { create: vi.fn() };
  const storage = {
    prepare: vi.fn(),
    plan: vi.fn(),
    compressAll: vi.fn(async (planned: unknown) => planned),
    writeAll: vi.fn(),
    removeQuietly: vi.fn(),
  };

  // Repository palsu per entity, dipakai di dalam transaksi palsu
  const repos = new Map<unknown, Record<string, ReturnType<typeof vi.fn>>>();
  const repo = (entity: unknown) => {
    if (!repos.has(entity)) {
      repos.set(entity, {
        findOne: vi.fn(), findOneBy: vi.fn(), findBy: vi.fn().mockResolvedValue([]), find: vi.fn().mockResolvedValue([]),
        save: vi.fn(async (x) => x), create: vi.fn((x) => x), insert: vi.fn(), delete: vi.fn(), remove: vi.fn(),
        update: vi.fn(), countBy: vi.fn().mockResolvedValue(0),
        createQueryBuilder: vi.fn(() => {
          const qb: Record<string, ReturnType<typeof vi.fn>> = {};
          for (const n of ['update', 'set', 'where']) qb[n] = vi.fn(() => qb);
          qb.execute = vi.fn();
          return qb;
        }),
      });
    }
    return repos.get(entity)!;
  };
  const manager = { getRepository: vi.fn((entity: unknown) => repo(entity)) };
  const dataSource = { transaction: vi.fn((callback) => callback(manager)) };

  const tomorrow = addDaysWib(1);
  const validDto = (over: Record<string, unknown> = {}) =>
    ({
      destinationId: 'd1',
      vehicleTypeId: 'v1',
      categoryIds: ['c1'],
      title: ' Bromo ',
      price: 850000,
      capacity: 30,
      departureDate: addDaysWib(10),
      returnDate: addDaysWib(11),
      registrationOpenDate: addDaysWib(0),
      registrationCloseDate: addDaysWib(5),
      pickupPoints: [{ type: 'PICKUP', name: 'Terminal' }],
      ...over,
    }) as never;

  beforeEach(async () => {
    vi.clearAllMocks();
    repos.clear();
    seatsService.countReserved.mockReset();
    seatsService.countReserved.mockResolvedValue(0);
    storage.removeQuietly.mockReset();
    storage.writeAll.mockReset();
    storage.writeAll.mockResolvedValue(undefined);
    dataSource.transaction.mockImplementation((callback) => callback(manager));

    trip = {
      id: 't1', bureauId: 'b1', status: TripStatus.DRAFT, title: 'Lama', capacity: 30, vehicleTypeId: 'v1',
      destinationId: 'd1', departureDate: addDaysWib(10), returnDate: addDaysWib(11),
      registrationOpenDate: addDaysWib(0), registrationCloseDate: addDaysWib(5),
    };
    bureausService.findByUserId.mockResolvedValue({ id: 'b1', userId: 'user-biro' });
    viewService.toDetail.mockResolvedValue({ id: 't1' });
    viewService.listImages.mockResolvedValue([]);
    repo(Trip).findOne.mockResolvedValue(trip);
    repo(Destination).findOneBy.mockResolvedValue({ id: 'd1' });
    repo(VehicleType).findOne.mockResolvedValue({ id: 'v1', seatCount: 32 });
    repo(Category).findBy.mockResolvedValue([{ id: 'c1' }]);
    // findMineOne (dipakai di akhir create/update) membaca lewat repository utama
    storage.prepare.mockReturnValue([]);
    storage.plan.mockReturnValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BureauTripsService,
        BureauTripImagesService,
        {
          provide: getRepositoryToken(Trip),
          useValue: {
            createQueryBuilder: vi.fn(() => {
              const qb: Record<string, ReturnType<typeof vi.fn>> = {};
              for (const n of ['innerJoinAndSelect', 'where', 'andWhere']) qb[n] = vi.fn(() => qb);
              qb.getOne = vi.fn().mockResolvedValue({ id: 't1' });
              return qb;
            }),
          },
        },
        { provide: DataSource, useValue: dataSource },
        { provide: BureausService, useValue: bureausService },
        { provide: TripViewService, useValue: viewService },
        { provide: TripImageStorageService, useValue: storage },
        { provide: TripSeatsService, useValue: seatsService },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get<BureauTripsService>(BureauTripsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('404 jika akun Biro belum punya profil', async () => {
    bureausService.findByUserId.mockResolvedValue(null);
    await expect(service.cancel('user-x', 't1')).rejects.toMatchObject({ status: 404 });
  });

  describe('create', () => {
    it('menyimpan trip, kategori, titik jemput, dan menulis file di langkah TERAKHIR', async () => {
      const order: string[] = [];
      repo(Trip).save.mockImplementation(async (x) => { order.push('trip'); return { ...x, id: 't1' }; });
      repo(TripCategory).insert.mockImplementation(async () => { order.push('kategori'); });
      repo(TripPickupPoint).insert.mockImplementation(async () => { order.push('titik'); });
      repo(TripImage).save.mockImplementation(async (x) => { order.push('foto-db'); return x; });
      const planned = [{ imageType: TripImageType.GALLERY, imagePath: '/uploads/trips/a.png', fileName: 'a.png', buffer: PNG, ext: 'png' }];
      storage.plan.mockReturnValue(planned);
      storage.writeAll.mockImplementation(async () => { order.push('file'); });

      const result = await service.create('user-biro', validDto(), { gallery: [file()] });

      expect(order).toEqual(['trip', 'kategori', 'titik', 'foto-db', 'file']);
      expect(repo(Trip).create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Bromo', status: TripStatus.DRAFT, bureauId: 'b1' }));
      expect(result.message).toBe('Trip berhasil disimpan sebagai draft');
      expect(storage.removeQuietly).not.toHaveBeenCalled();
    });

    it('ROLLBACK: transaksi gagal -> file yang direncanakan dibersihkan dan error dilempar', async () => {
      const planned = [{ imageType: TripImageType.GALLERY, imagePath: '/uploads/trips/a.png' }];
      storage.plan.mockReturnValue(planned);
      storage.writeAll.mockRejectedValue(new Error('disk penuh'));

      await expect(service.create('user-biro', validDto(), { gallery: [file()] })).rejects.toThrow('disk penuh');
      expect(storage.removeQuietly).toHaveBeenCalledWith(['/uploads/trips/a.png']);
    });

    it('terbitkan langsung tanpa foto ditolak TRIP_NOT_PUBLISHABLE dan tidak ada yang tersimpan', async () => {
      const promise = service.create('user-biro', validDto({ status: TripStatus.PUBLISHED }));
      await expect(promise).rejects.toMatchObject({ status: 400 });
      await expect(promise).rejects.toMatchObject({
        response: expect.objectContaining({ errorCode: 'TRIP_NOT_PUBLISHABLE' }),
      });
      expect(repo(Trip).save).not.toHaveBeenCalled();
    });

    it('terbitkan langsung lengkap berhasil', async () => {
      repo(Trip).save.mockImplementation(async (x) => ({ ...x, id: 't1' }));
      storage.plan.mockReturnValue([
        { imageType: TripImageType.GALLERY, imagePath: '/a.png' },
        { imageType: TripImageType.RUNDOWN, imagePath: '/b.png' },
      ]);
      const result = await service.create('user-biro', validDto({ status: TripStatus.PUBLISHED }));
      expect(result.message).toBe('Trip berhasil diterbitkan');
    });

    it('kapasitas melebihi kursi kendaraan ditolak (BR-03)', async () => {
      repo(VehicleType).findOne.mockResolvedValue({ id: 'v1', seatCount: 14 });
      await expect(service.create('user-biro', validDto({ capacity: 15 }))).rejects.toMatchObject({ status: 400 });
    });

    it('semua pelanggaran tanggal dilaporkan sekaligus', async () => {
      try {
        await service.create('user-biro', validDto({
          departureDate: addDaysWib(0), returnDate: addDaysWib(-1), registrationCloseDate: addDaysWib(3),
        }));
        expect.unreachable();
      } catch (error) {
        const fields = (error as { getResponse(): { errors: { field: string }[] } }).getResponse().errors.map((e) => e.field);
        expect(fields).toEqual(expect.arrayContaining(['returnDate', 'registrationCloseDate', 'departureDate']));
      }
    });

    it('tanggal berangkat BESOK (menurut jam Jakarta) diterima', async () => {
      repo(Trip).save.mockImplementation(async (x) => ({ ...x, id: 't1' }));
      await expect(
        service.create('user-biro', validDto({ departureDate: tomorrow, returnDate: tomorrow, registrationCloseDate: tomorrow })),
      ).resolves.toBeDefined();
    });

    it('destinasi / kategori yang tidak ada ditolak 400', async () => {
      repo(Destination).findOneBy.mockResolvedValue(null);
      await expect(service.create('user-biro', validDto())).rejects.toMatchObject({ status: 400 });
      repo(Destination).findOneBy.mockResolvedValue({ id: 'd1' });
      repo(Category).findBy.mockResolvedValue([]);
      await expect(service.create('user-biro', validDto())).rejects.toMatchObject({ status: 400 });
    });

    it('jumlah foto per jenis melebihi batas ditolak sebelum menyentuh database', async () => {
      const many = Array.from({ length: 4 }, file);
      await expect(service.create('user-biro', validDto(), { rundown: many })).rejects.toMatchObject({ status: 400 });
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('body kosong ditolak; kolom wajib berisi null ditolak', async () => {
      await expect(service.update('user-biro', 't1', {} as never)).rejects.toMatchObject({ status: 400 });
      await expect(service.update('user-biro', 't1', { title: null } as never)).rejects.toMatchObject({ status: 400 });
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('trip yang dibatalkan/selesai tidak bisa diubah (409 TRIP_STATUS_INVALID)', async () => {
      for (const status of [TripStatus.CANCELLED, TripStatus.COMPLETED]) {
        trip.status = status;
        await expect(service.update('user-biro', 't1', { price: 1 })).rejects.toMatchObject({ status: 409 });
      }
    });

    it('BR-03: kapasitas di bawah kursi yang sudah dipesan ditolak 409 CAPACITY_BELOW_BOOKED', async () => {
      seatsService.countReserved.mockResolvedValue(12);
      const promise = service.update('user-biro', 't1', { capacity: 10 });
      await expect(promise).rejects.toMatchObject({ status: 409 });
      await expect(promise).rejects.toMatchObject({
        response: expect.objectContaining({ errorCode: 'CAPACITY_BELOW_BOOKED' }),
      });
      expect(repo(Trip).save).not.toHaveBeenCalled();
    });

    it('kapasitas tepat sama dengan kursi terpakai masih boleh (nilai batas)', async () => {
      seatsService.countReserved.mockResolvedValue(12);
      await expect(service.update('user-biro', 't1', { capacity: 12 })).resolves.toBeDefined();
    });

    it('perubahan memakai gabungan data lama + baru: capacity vs kursi kendaraan', async () => {
      repo(VehicleType).findOne.mockResolvedValue({ id: 'v1', seatCount: 20 });
      // capacity lama 30 > 20 kursi: mengubah kendaraan harus ikut memperbaiki kapasitas
      await expect(service.update('user-biro', 't1', { vehicleTypeId: 'v2' })).rejects.toMatchObject({ status: 400 });
    });

    it('trip PUBLISHED tidak boleh kehilangan titik jemput PICKUP', async () => {
      trip.status = TripStatus.PUBLISHED;
      await expect(
        service.update('user-biro', 't1', { pickupPoints: [{ type: 'DROPOFF', name: 'Stasiun' }] as never }),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('baris trip DIKUNCI (FOR UPDATE) saat diubah', async () => {
      await service.update('user-biro', 't1', { price: 900000 });
      expect(repo(Trip).findOne).toHaveBeenCalledWith(
        expect.objectContaining({ lock: { mode: 'pessimistic_write' }, where: { id: 't1', bureauId: 'b1' } }),
      );
    });

    it('trip milik Biro lain -> 404 (bukan 403)', async () => {
      repo(Trip).findOne.mockResolvedValue(null);
      await expect(service.update('user-biro', 't-lain', { price: 1 })).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('publish / close / cancel (perpindahan status)', () => {
    it('publish hanya dari DRAFT', async () => {
      trip.status = TripStatus.PUBLISHED;
      await expect(service.publish('user-biro', 't1')).rejects.toMatchObject({ status: 409 });
    });

    it('publish ditolak jika belum ada foto/titik jemput, dan status TIDAK berubah', async () => {
      await expect(service.publish('user-biro', 't1')).rejects.toMatchObject({ status: 400 });
      expect(trip.status).toBe(TripStatus.DRAFT);
      expect(repo(Trip).save).not.toHaveBeenCalled();
    });

    it('publish berhasil jika lengkap', async () => {
      repo(TripImage).findBy.mockResolvedValue([
        { imageType: TripImageType.GALLERY }, { imageType: TripImageType.RUNDOWN },
      ]);
      repo(TripPickupPoint).countBy.mockResolvedValue(1);
      await service.publish('user-biro', 't1');
      expect(trip.status).toBe(TripStatus.PUBLISHED);
    });

    it('close hanya dari PUBLISHED', async () => {
      await expect(service.close('user-biro', 't1')).rejects.toMatchObject({ status: 409 }); // masih DRAFT
      trip.status = TripStatus.PUBLISHED;
      await service.close('user-biro', 't1');
      expect(trip.status).toBe(TripStatus.CLOSED);
    });

    it.each([TripStatus.DRAFT, TripStatus.PUBLISHED, TripStatus.CLOSED])('cancel dari %s berhasil', async (status) => {
      trip.status = status;
      await service.cancel('user-biro', 't1');
      expect(trip.status).toBe(TripStatus.CANCELLED);
    });

    it('cancel: pesanan LUNAS refund 100% dan pesanan belum bayar dibatalkan, semua di transaksi yang sama (BR-06)', async () => {
      trip.status = TripStatus.PUBLISHED;
      const paid = { id: 'b1', userId: 'u1', status: BookingStatus.PAID, totalAmount: 1700000, refundStatus: 'NONE' };
      const waiting = { id: 'b2', userId: 'u2', status: BookingStatus.PENDING_PAYMENT, totalAmount: 850000, refundStatus: 'NONE' };
      repo(Booking).find.mockResolvedValue([paid, waiting]);

      const result = await service.cancel('user-biro', 't1');

      expect(trip.status).toBe(TripStatus.CANCELLED);
      expect(paid.status).toBe(BookingStatus.CANCELLED);
      expect(paid).toMatchObject({ refundAmount: 1700000, refundStatus: 'PENDING' });
      expect(waiting.status).toBe(BookingStatus.CANCELLED);
      expect(waiting.refundStatus).toBe('NONE');
      // satu notifikasi untuk setiap Wisatawan, memakai manager transaksi yang sama
      expect(notifications.create).toHaveBeenCalledTimes(2);
      expect(notifications.create.mock.calls[0][1]).toBe(manager);
      expect(result.message).toContain('2 pesanan');
    });

    it.each([TripStatus.CANCELLED, TripStatus.COMPLETED])('cancel dari %s ditolak 409', async (status) => {
      trip.status = status;
      await expect(service.cancel('user-biro', 't1')).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('foto', () => {
    it('addImages tanpa file ditolak sebelum database', async () => {
      await expect(service.addImages('user-biro', 't1', { imageType: TripImageType.GALLERY }, [])).rejects.toMatchObject({ status: 400 });
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('addImages: melebihi batas per jenis ditolak 409 dan file rencana dibersihkan', async () => {
      storage.plan.mockReturnValue([{ imageType: TripImageType.RUNDOWN, imagePath: '/x.png' }]);
      repo(TripImage).findBy.mockResolvedValue(Array.from({ length: 3 }, () => ({ imageType: TripImageType.RUNDOWN, sortOrder: 0 })));

      await expect(
        service.addImages('user-biro', 't1', { imageType: TripImageType.RUNDOWN }, [file()]),
      ).rejects.toMatchObject({ status: 409 });
      expect(storage.removeQuietly).toHaveBeenCalledWith(['/x.png']);
    });

    it('addImages: GALLERY pertama otomatis jadi sampul bila belum ada', async () => {
      storage.plan.mockReturnValue([
        { imageType: TripImageType.GALLERY, imagePath: '/1.png' },
        { imageType: TripImageType.GALLERY, imagePath: '/2.png' },
      ]);
      await service.addImages('user-biro', 't1', { imageType: TripImageType.GALLERY }, [file(), file()]);

      const rows = repo(TripImage).save.mock.calls[0][0] as { isPrimary: boolean; sortOrder: number }[];
      expect(rows.map((r) => r.isPrimary)).toEqual([true, false]);
      expect(rows.map((r) => r.sortOrder)).toEqual([0, 1]);
    });

    it('removeImage: file dihapus SETELAH commit, bukan sebelumnya', async () => {
      const order: string[] = [];
      const image = { id: 'i1', imageType: TripImageType.VEHICLE, imagePath: '/v.png', isPrimary: false };
      repo(TripImage).findOneBy.mockResolvedValue(image);
      repo(TripImage).find.mockResolvedValue([image]);
      repo(TripImage).remove.mockImplementation(async () => { order.push('hapus-db'); });
      storage.removeQuietly.mockImplementation(async () => { order.push('hapus-file'); });
      dataSource.transaction.mockImplementation(async (cb) => { const r = await cb(manager); order.push('commit'); return r; });

      await service.removeImage('user-biro', 't1', 'i1');

      expect(order).toEqual(['hapus-db', 'commit', 'hapus-file']);
    });

    it('removeImage: transaksi gagal -> file TIDAK dihapus (tidak ada foto "hilang")', async () => {
      const image = { id: 'i1', imageType: TripImageType.VEHICLE, imagePath: '/v.png', isPrimary: false };
      repo(TripImage).findOneBy.mockResolvedValue(image);
      repo(TripImage).find.mockResolvedValue([image]);
      repo(TripImage).remove.mockRejectedValue(new Error('db gagal'));

      await expect(service.removeImage('user-biro', 't1', 'i1')).rejects.toThrow('db gagal');
      expect(storage.removeQuietly).not.toHaveBeenCalled();
    });

    it('removeImage: RUNDOWN/GALLERY terakhir di trip terbit tidak boleh dihapus', async () => {
      trip.status = TripStatus.PUBLISHED;
      const image = { id: 'i1', imageType: TripImageType.RUNDOWN, imagePath: '/r.png', isPrimary: false };
      repo(TripImage).findOneBy.mockResolvedValue(image);
      repo(TripImage).find.mockResolvedValue([image]);

      await expect(service.removeImage('user-biro', 't1', 'i1')).rejects.toMatchObject({ status: 409 });
      expect(repo(TripImage).remove).not.toHaveBeenCalled();
    });

    it('removeImage: menghapus sampul menaikkan foto GALLERY berikutnya', async () => {
      const primary = { id: 'i1', imageType: TripImageType.GALLERY, imagePath: '/1.png', isPrimary: true };
      const next = { id: 'i2', imageType: TripImageType.GALLERY, imagePath: '/2.png', isPrimary: false };
      repo(TripImage).findOneBy.mockResolvedValue(primary);
      repo(TripImage).find.mockResolvedValue([primary, next]);

      await service.removeImage('user-biro', 't1', 'i1');
      expect(next.isPrimary).toBe(true);
    });

    it('removeImage: menghapus sampul yang URUTAN PERTAMA tidak menghidupkan lagi foto itu (remove() mengosongkan id)', async () => {
      const primary = { id: 'i1', imageType: TripImageType.GALLERY, imagePath: '/1.png', isPrimary: true };
      const next = { id: 'i2', imageType: TripImageType.GALLERY, imagePath: '/2.png', isPrimary: false };
      // find() mengembalikan objek TERPISAH untuk foto yang sama, seperti database sungguhan
      repo(TripImage).findOneBy.mockResolvedValue({ ...primary });
      repo(TripImage).find.mockResolvedValue([{ ...primary }, next]);
      // TypeORM sungguhan: setelah remove(), id objek yang dihapus menjadi undefined
      repo(TripImage).remove.mockImplementation(async (entity: { id?: string }) => {
        entity.id = undefined;
        return entity;
      });

      await service.removeImage('user-biro', 't1', 'i1');

      expect(next.isPrimary).toBe(true);
      // satu-satunya save() adalah untuk foto berikutnya, BUKAN foto yang sudah dihapus
      const saved = repo(TripImage).save.mock.calls.map((c: unknown[]) => (c[0] as { id: string }).id);
      expect(saved).toEqual(['i2']);
    });

    it('updateImage: tanpa isian ditolak; RUNDOWN tidak bisa jadi sampul; sampul tidak bisa dimatikan', async () => {
      await expect(service.updateImage('user-biro', 't1', 'i1', {})).rejects.toMatchObject({ status: 400 });

      repo(TripImage).findOneBy.mockResolvedValue({ id: 'i1', imageType: TripImageType.RUNDOWN, isPrimary: false });
      await expect(service.updateImage('user-biro', 't1', 'i1', { isPrimary: true })).rejects.toMatchObject({ status: 400 });

      repo(TripImage).findOneBy.mockResolvedValue({ id: 'i2', imageType: TripImageType.GALLERY, isPrimary: true });
      await expect(service.updateImage('user-biro', 't1', 'i2', { isPrimary: false })).rejects.toMatchObject({ status: 400 });
    });

    it('updateImage: sampul lama diturunkan SEBELUM yang baru dinaikkan', async () => {
      const order: string[] = [];
      const image = { id: 'i2', imageType: TripImageType.GALLERY, isPrimary: false };
      repo(TripImage).findOneBy.mockResolvedValue(image);
      repo(TripImage).update.mockImplementation(async () => { order.push('turunkan-lama'); });
      repo(TripImage).save.mockImplementation(async (x) => { order.push(`naikkan-baru:${x.isPrimary}`); return x; });

      await service.updateImage('user-biro', 't1', 'i2', { isPrimary: true });
      expect(order).toEqual(['turunkan-lama', 'naikkan-baru:true']);
    });
  });
});
