import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AdminTripsService } from './admin-trips.service.js';
import { Trip } from './entities/trip.entity.js';
import { TripViewService } from './trip-view.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';

describe('AdminTripsService', () => {
  let service: AdminTripsService;
  let trip: Record<string, unknown>;

  const tripRepository = { createQueryBuilder: vi.fn() };
  const viewService = { toDetail: vi.fn(), toCards: vi.fn() };
  const notificationsService = { create: vi.fn() };

  const tripRepoInTx = { findOne: vi.fn(), save: vi.fn() };
  const bureauRepoInTx = { findOne: vi.fn() };
  const manager = {
    getRepository: vi.fn((entity: unknown) => (entity === Trip ? tripRepoInTx : bureauRepoInTx)),
  };
  // Transaksi palsu: menjalankan isi callback; jika callback melempar error, error diteruskan (= ROLLBACK)
  const dataSource = { transaction: vi.fn((callback) => callback(manager)) };

  function fakeDetailQb(found: unknown) {
    const qb: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const name of ['withDeleted', 'innerJoinAndSelect', 'where', 'andWhere']) qb[name] = vi.fn(() => qb);
    qb.getOne = vi.fn().mockResolvedValue(found);
    return qb;
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    notificationsService.create.mockReset(); // clearAllMocks tidak menghapus mockRejectedValue tes sebelumnya
    notificationsService.create.mockResolvedValue({});
    trip = { id: 't1', title: 'Bromo', bureauId: 'b1', isHidden: false, hiddenReason: null, hiddenBy: null, hiddenAt: null };
    tripRepoInTx.findOne.mockResolvedValue(trip);
    bureauRepoInTx.findOne.mockResolvedValue({ id: 'b1', userId: 'user-biro' });
    dataSource.transaction.mockImplementation((callback) => callback(manager));
    tripRepository.createQueryBuilder.mockReturnValue(fakeDetailQb({ id: 't1' }));
    viewService.toDetail.mockResolvedValue({ id: 't1' });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminTripsService,
        { provide: getRepositoryToken(Trip), useValue: tripRepository },
        { provide: DataSource, useValue: dataSource },
        { provide: TripViewService, useValue: viewService },
        { provide: NotificationsService, useValue: notificationsService },
      ],
    }).compile();
    service = module.get<AdminTripsService>(AdminTripsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('hide', () => {
    it('menandai trip tersembunyi (status tidak disentuh) dan mengirim notifikasi dalam transaksi yang sama', async () => {
      const result = await service.hide('t1', 'admin-1', { reason: '  Foto tidak sesuai  ' });

      expect(trip).toMatchObject({ isHidden: true, hiddenReason: 'Foto tidak sesuai', hiddenBy: 'admin-1' });
      expect(trip.hiddenAt).toBeInstanceOf(Date);
      expect(trip).not.toHaveProperty('status');
      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-biro',
          type: NotificationType.TRIP_HIDDEN,
          refType: NotificationRefType.TRIP,
          refId: 't1',
        }),
        manager, // manager yang sama = ikut transaksi
      );
      expect(result.message).toBe('Trip disembunyikan');
    });

    it('409 jika sudah tersembunyi, dan tidak ada notifikasi', async () => {
      trip.isHidden = true;
      await expect(service.hide('t1', 'admin-1', { reason: 'x' })).rejects.toMatchObject({ status: 409 });
      expect(notificationsService.create).not.toHaveBeenCalled();
    });

    it('404 jika trip tidak ada', async () => {
      tripRepoInTx.findOne.mockResolvedValue(null);
      await expect(service.hide('t-x', 'admin-1', { reason: 'x' })).rejects.toMatchObject({ status: 404 });
    });

    it('ROLLBACK: jika notifikasi gagal, error diteruskan sehingga transaksi dibatalkan (trip tidak final tersembunyi)', async () => {
      notificationsService.create.mockRejectedValue(new Error('gagal simpan notifikasi'));

      await expect(service.hide('t1', 'admin-1', { reason: 'x' })).rejects.toThrow('gagal simpan notifikasi');
      // save dipanggil DI DALAM transaksi; karena callback melempar, transaksi asli me-rollback-nya
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    });

    it('tidak mengirim notifikasi jika Biro sudah tidak ada sama sekali', async () => {
      bureauRepoInTx.findOne.mockResolvedValue(null);
      await service.hide('t1', 'admin-1', { reason: 'x' });
      expect(notificationsService.create).not.toHaveBeenCalled();
    });
  });

  describe('unhide', () => {
    it('membersihkan semua penanda dan memberi notifikasi TRIP_UNHIDDEN', async () => {
      Object.assign(trip, { isHidden: true, hiddenReason: 'x', hiddenBy: 'a', hiddenAt: new Date() });

      await service.unhide('t1');

      expect(trip).toMatchObject({ isHidden: false, hiddenReason: null, hiddenBy: null, hiddenAt: null });
      expect(notificationsService.create).toHaveBeenCalledWith(
        expect.objectContaining({ type: NotificationType.TRIP_UNHIDDEN }),
        manager,
      );
    });

    it('409 jika trip memang tidak tersembunyi', async () => {
      await expect(service.unhide('t1')).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('findOne', () => {
    it('404 jika tidak ada', async () => {
      tripRepository.createQueryBuilder.mockReturnValue(fakeDetailQb(null));
      await expect(service.findOne('t-x')).rejects.toMatchObject({ status: 404 });
    });

    it('detail untuk Admin memuat info moderasi', async () => {
      await service.findOne('t1');
      expect(viewService.toDetail).toHaveBeenCalledWith({ id: 't1' }, { moderation: true });
    });
  });
});
