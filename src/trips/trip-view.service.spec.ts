import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { TripViewService } from './trip-view.service.js';
import { TripSeatsService } from './trip-seats.service.js';
import { TripCategory } from './entities/trip-category.entity.js';
import { TripImage } from './entities/trip-image.entity.js';
import { TripPickupPoint } from './entities/trip-pickup-point.entity.js';
import { PackageBenefit } from './entities/package-benefit.entity.js';
import { TripImageType } from './enums/trip-image-type.enum.js';
import { TripStatus } from './enums/trip-status.enum.js';

describe('TripViewService', () => {
  let service: TripViewService;

  const categoryRepository = { find: vi.fn() };
  const imageRepository = { find: vi.fn() };
  const pickupRepository = { find: vi.fn() };
  const benefitRepository = { find: vi.fn() };
  const seats = { countReserved: vi.fn(), countReservedBulk: vi.fn() };

  const trip = (id: string, over: Record<string, unknown> = {}) =>
    ({
      id,
      title: `Trip ${id}`,
      price: 850000,
      capacity: 30,
      departureDate: '2027-01-10',
      returnDate: '2027-01-11',
      departureTime: '19:30:00',
      registrationOpenDate: '2026-12-01',
      registrationCloseDate: '2027-01-05',
      status: TripStatus.PUBLISHED,
      isHidden: true,
      hiddenReason: 'alasan internal',
      hiddenAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      description: 'desk',
      accommodationName: 'Homestay',
      accommodationDetail: null,
      destination: { id: 'd1', name: 'Gunung Bromo', province: 'Jawa Timur', city: 'Probolinggo' },
      bureau: { id: 'b1', companyName: 'PT Wirawan', city: 'Surabaya', description: 'biro' },
      vehicleType: { id: 'v1', name: 'Bus', seatLayout: '2-2', seatCount: 32 },
      ...over,
    }) as never;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TripViewService,
        { provide: getRepositoryToken(TripCategory), useValue: categoryRepository },
        { provide: getRepositoryToken(TripImage), useValue: imageRepository },
        { provide: getRepositoryToken(TripPickupPoint), useValue: pickupRepository },
        { provide: getRepositoryToken(PackageBenefit), useValue: benefitRepository },
        { provide: TripSeatsService, useValue: seats },
      ],
    }).compile();
    service = module.get<TripViewService>(TripViewService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('toCards', () => {
    it('daftar kosong tidak menjalankan query apa pun', async () => {
      await expect(service.toCards([])).resolves.toEqual([]);
      expect(categoryRepository.find).not.toHaveBeenCalled();
    });

    it('mengambil data tambahan SEKALI untuk seluruh halaman (bukan per trip) dan menghitung sisa kursi', async () => {
      categoryRepository.find.mockResolvedValue([
        { tripId: 't1', category: { id: 'c1', name: 'Pegunungan', slug: 'pegunungan' } },
        { tripId: 't2', category: null }, // kategori yang sudah dihapus tidak ikut tampil
      ]);
      imageRepository.find.mockResolvedValue([{ id: 'img1', tripId: 't1', imagePath: '/uploads/trips/rahasia.png' }]);
      seats.countReservedBulk.mockResolvedValue(new Map([['t1', 12]]));

      const cards = await service.toCards([trip('t1'), trip('t2')]);

      expect(categoryRepository.find).toHaveBeenCalledTimes(1);
      expect(imageRepository.find).toHaveBeenCalledTimes(1);
      expect(seats.countReservedBulk).toHaveBeenCalledTimes(1);
      expect(cards[0]).toMatchObject({ seatsLeft: 18, coverImageUrl: '/trips/t1/images/img1' });
      expect(cards[0].categories).toEqual([{ id: 'c1', name: 'Pegunungan', slug: 'pegunungan' }]);
      expect(cards[1]).toMatchObject({ seatsLeft: 30, coverImageUrl: null, categories: [] });
      expect(cards[0].destination.label).toBe('Gunung Bromo (Jawa Timur)');
    });

    it('sisa kursi tidak pernah negatif', async () => {
      categoryRepository.find.mockResolvedValue([]);
      imageRepository.find.mockResolvedValue([]);
      seats.countReservedBulk.mockResolvedValue(new Map([['t1', 99]]));
      const [card] = await service.toCards([trip('t1')]);
      expect(card.seatsLeft).toBe(0);
    });

    it('info moderasi HANYA ikut jika diminta (Biro pemilik / Admin), tidak untuk Wisatawan', async () => {
      categoryRepository.find.mockResolvedValue([]);
      imageRepository.find.mockResolvedValue([]);
      seats.countReservedBulk.mockResolvedValue(new Map());

      const [publik] = await service.toCards([trip('t1')]);
      const [admin] = await service.toCards([trip('t1')], { moderation: true });

      expect(publik.moderation).toBeUndefined();
      expect(JSON.stringify(publik)).not.toContain('alasan internal');
      expect(admin.moderation).toMatchObject({ isHidden: true, hiddenReason: 'alasan internal' });
    });
  });

  describe('toDetail', () => {
    it('mengelompokkan foto per jenis, memakai URL endpoint, dan tidak membocorkan lokasi file', async () => {
      categoryRepository.find.mockResolvedValue([]);
      imageRepository.find.mockResolvedValue([
        { id: 'g1', tripId: 't1', imageType: TripImageType.GALLERY, imagePath: '/uploads/trips/a.png', isPrimary: true, sortOrder: 0 },
        { id: 'r1', tripId: 't1', imageType: TripImageType.RUNDOWN, imagePath: '/uploads/trips/b.png', isPrimary: false, sortOrder: 0 },
      ]);
      pickupRepository.find.mockResolvedValue([{ id: 'p1', type: 'PICKUP', name: 'Terminal', address: null, mapUrl: null, pickupTime: '19:30:00' }]);
      benefitRepository.find.mockResolvedValue([{ name: 'Jeep' }, { name: 'Makan' }]);
      seats.countReserved.mockResolvedValue(0);

      const detail = await service.toDetail(trip('t1'));

      expect(detail.images.gallery).toEqual([{ id: 'g1', url: '/trips/t1/images/g1', isPrimary: true, sortOrder: 0 }]);
      expect(detail.images.rundown).toHaveLength(1);
      expect(detail.images.vehicle).toEqual([]);
      expect(detail.coverImageUrl).toBe('/trips/t1/images/g1');
      expect(detail.benefits).toEqual(['Jeep', 'Makan']);
      expect(detail.vehicle).toMatchObject({ seatCount: 32 });
      expect(JSON.stringify(detail)).not.toContain('/uploads/');
    });
  });
});
