import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { TripsService } from './trips.service.js';
import { Trip } from './entities/trip.entity.js';
import { TripImage } from './entities/trip-image.entity.js';
import { TripStatus } from './enums/trip-status.enum.js';
import { TripSort } from './enums/trip-sort.enum.js';
import { TripViewService } from './trip-view.service.js';
import { TripImageStorageService } from './trip-image-storage.service.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { UserRole } from '../user/enums/user-role.enum.js';

describe('TripsService', () => {
  let service: TripsService;

  const tripRepository = { createQueryBuilder: vi.fn() };
  const imageRepository = { findOne: vi.fn() };
  const viewService = { toCards: vi.fn(), toDetail: vi.fn() };
  const storage = { resolveFile: vi.fn() };

  // Query builder palsu yang bisa dirangkai (setiap method mengembalikan dirinya sendiri)
  function fakeQb(result: { many?: [unknown[], number]; one?: unknown } = {}) {
    const qb: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const name of [
      'innerJoinAndSelect', 'innerJoin', 'where', 'andWhere', 'orderBy', 'addOrderBy', 'skip', 'take',
    ]) {
      qb[name] = vi.fn(() => qb);
    }
    qb.getManyAndCount = vi.fn().mockResolvedValue(result.many ?? [[], 0]);
    qb.getOne = vi.fn().mockResolvedValue(result.one ?? null);
    return qb;
  }

  const query = (over: Record<string, unknown> = {}) =>
    ({ page: 1, limit: 10, sort: TripSort.NEWEST, ...over }) as never;

  const publicTrip = (over: Record<string, unknown> = {}) => ({
    id: 't1',
    status: TripStatus.PUBLISHED,
    isHidden: false,
    isCustom: false,
    ownerUserId: null,
    bureau: { userId: 'u-biro', verificationStatus: VerificationStatus.VERIFIED, user: { isActive: true } },
    ...over,
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TripsService,
        { provide: getRepositoryToken(Trip), useValue: tripRepository },
        { provide: getRepositoryToken(TripImage), useValue: imageRepository },
        { provide: TripViewService, useValue: viewService },
        { provide: TripImageStorageService, useValue: storage },
      ],
    }).compile();
    service = module.get<TripsService>(TripsService);
    viewService.toCards.mockResolvedValue([]);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('hanya memuat trip PUBLISHED yang tidak tersembunyi, bukan custom, Biro VERIFIED dan aktif', async () => {
      const qb = fakeQb();
      tripRepository.createQueryBuilder.mockReturnValue(qb);

      await service.findAll(query());

      const conditions = qb.where.mock.calls.concat(qb.andWhere.mock.calls).map((c) => String(c[0]));
      expect(qb.where).toHaveBeenCalledWith('trip.status IN (:...statuses)', { statuses: [TripStatus.PUBLISHED] });
      expect(conditions).toEqual(
        expect.arrayContaining([
          'trip.isHidden = false',
          'trip.isCustom = false',
          'bureau.verificationStatus = :verified',
          'bureauUser.isActive = true',
        ]),
      );
    });

    it('pencarian memakai ILIKE dan mengamankan karakter wildcard', async () => {
      const qb = fakeQb();
      tripRepository.createQueryBuilder.mockReturnValue(qb);

      await service.findAll(query({ search: '50%_off' }));

      expect(qb.andWhere).toHaveBeenCalledWith(expect.stringContaining('ILIKE :search'), {
        search: '%50\\%\\_off%',
      });
    });

    it.each([
      [TripSort.NEWEST, 'trip.createdAt', 'DESC'],
      [TripSort.OLDEST, 'trip.createdAt', 'ASC'],
      [TripSort.CHEAPEST, 'trip.price', 'ASC'],
    ])('urutan %s -> %s %s, lalu id sebagai pembeda', async (sort, column, direction) => {
      const qb = fakeQb();
      tripRepository.createQueryBuilder.mockReturnValue(qb);

      await service.findAll(query({ sort }));

      expect(qb.orderBy).toHaveBeenCalledWith(column, direction);
      expect(qb.addOrderBy).toHaveBeenLastCalledWith('trip.id', 'ASC');
    });

    it('rentang harga terbalik ditolak 400 sebelum query dijalankan', async () => {
      await expect(service.findAll(query({ minPrice: 2000, maxPrice: 1000 }))).rejects.toMatchObject({ status: 400 });
      await expect(service.findAll(query({ dateFrom: '2027-02-01', dateTo: '2027-01-01' }))).rejects.toMatchObject({ status: 400 });
      expect(tripRepository.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('menghitung halaman dari total data', async () => {
      tripRepository.createQueryBuilder.mockReturnValue(fakeQb({ many: [[{ id: 't1' }], 25] }));
      const result = await service.findAll(query({ page: 2, limit: 10 }));
      expect(result.meta).toEqual({ page: 2, limit: 10, totalItems: 25, totalPages: 3 });
    });
  });

  describe('findOne', () => {
    it('404 jika trip tidak memenuhi aturan tampil publik', async () => {
      tripRepository.createQueryBuilder.mockReturnValue(fakeQb({ one: null }));
      await expect(service.findOne('t-x')).rejects.toMatchObject({ status: 404 });
    });

    it('mengembalikan detail jika ada', async () => {
      tripRepository.createQueryBuilder.mockReturnValue(fakeQb({ one: publicTrip() }));
      viewService.toDetail.mockResolvedValue({ id: 't1' });
      await expect(service.findOne('t1')).resolves.toEqual({ id: 't1' });
    });
  });

  describe('getImageFile (siapa boleh melihat foto)', () => {
    const wisatawan = { sub: 'u-wis', email: 'w@mail.com', role: UserRole.WISATAWAN };
    const biro = { sub: 'u-biro', email: 'b@mail.com', role: UserRole.BIRO };
    const admin = { sub: 'u-admin', email: 'a@mail.com', role: UserRole.ADMIN };
    const withTrip = (trip: unknown) =>
      imageRepository.findOne.mockResolvedValue({ id: 'i1', imagePath: '/uploads/trips/a.png', trip });

    beforeEach(() => storage.resolveFile.mockResolvedValue({ absolutePath: '/x/a.png', mime: 'image/png' }));

    it('404 jika foto tidak ada', async () => {
      imageRepository.findOne.mockResolvedValue(null);
      await expect(service.getImageFile('t1', 'i1', wisatawan)).rejects.toMatchObject({ status: 404 });
    });

    it('Wisatawan boleh melihat foto trip publik', async () => {
      withTrip(publicTrip());
      await expect(service.getImageFile('t1', 'i1', wisatawan)).resolves.toMatchObject({ mime: 'image/png' });
    });

    it.each([
      ['DRAFT', { status: TripStatus.DRAFT }],
      ['tersembunyi', { isHidden: true }],
      ['CANCELLED', { status: TripStatus.CANCELLED }],
      ['Trip Custom milik orang lain', { isCustom: true, ownerUserId: 'orang-lain' }],
      ['Biro tidak VERIFIED', { bureau: { userId: 'u-biro', verificationStatus: VerificationStatus.PENDING, user: { isActive: true } } }],
      ['Biro nonaktif', { bureau: { userId: 'u-biro', verificationStatus: VerificationStatus.VERIFIED, user: { isActive: false } } }],
    ])('Wisatawan TIDAK boleh melihat foto trip %s (404)', async (_nama, over) => {
      withTrip(publicTrip(over));
      await expect(service.getImageFile('t1', 'i1', wisatawan)).rejects.toMatchObject({ status: 404 });
    });

    it('Biro pemilik boleh melihat foto DRAFT-nya; Biro lain tidak', async () => {
      withTrip(publicTrip({ status: TripStatus.DRAFT }));
      await expect(service.getImageFile('t1', 'i1', biro)).resolves.toBeDefined();
      await expect(service.getImageFile('t1', 'i1', { ...biro, sub: 'biro-lain' })).rejects.toMatchObject({ status: 404 });
    });

    it('Admin boleh melihat semua, termasuk yang tersembunyi', async () => {
      withTrip(publicTrip({ isHidden: true, status: TripStatus.DRAFT }));
      await expect(service.getImageFile('t1', 'i1', admin)).resolves.toBeDefined();
    });

    it('pemilik Trip Custom boleh melihat tripnya sendiri', async () => {
      withTrip(publicTrip({ isCustom: true, ownerUserId: 'u-wis' }));
      await expect(service.getImageFile('t1', 'i1', wisatawan)).resolves.toBeDefined();
    });
  });
});
