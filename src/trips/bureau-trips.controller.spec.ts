import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { BureauTripsController } from './bureau-trips.controller.js';
import { BureauTripsService } from './bureau-trips.service.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import { UserRole } from '../user/enums/user-role.enum.js';

describe('BureauTripsController', () => {
  let controller: BureauTripsController;
  const service = { create: vi.fn(), update: vi.fn(), cancel: vi.fn() };
  const user = { sub: 'user-biro', email: 'b@mail.com', role: UserRole.BIRO };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [BureauTripsController],
      providers: [
        { provide: BureauTripsService, useValue: service },
        { provide: BureausService, useValue: {} }, // dipakai VerifiedBureauGuard
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
      ],
    }).compile();

    controller = module.get<BureauTripsController>(BureauTripsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('create membaca JSON dari field "data" lalu memanggil service dengan file-nya', () => {
    const json = JSON.stringify({
      destinationId: '11111111-1111-4111-8111-111111111111',
      vehicleTypeId: '22222222-2222-4222-8222-222222222222',
      categoryIds: ['33333333-3333-4333-8333-333333333333'],
      title: 'Bromo',
      price: 850000,
      capacity: 10,
      departureDate: '2027-01-10',
      returnDate: '2027-01-11',
      registrationOpenDate: '2026-12-01',
      registrationCloseDate: '2027-01-05',
    });
    const files = { gallery: [] };

    controller.create(user, { data: json }, files);

    expect(service.create).toHaveBeenCalledWith(
      'user-biro',
      expect.objectContaining({ title: 'Bromo', price: 850000 }),
      files,
    );
  });

  it('create menolak 400 jika isi "data" tidak valid (validasi sama seperti body JSON biasa)', () => {
    expect(() => controller.create(user, { data: JSON.stringify({ title: 'x' }) })).toThrow();
    expect(() => controller.create(user, { data: '{rusak' })).toThrow();
    expect(service.create).not.toHaveBeenCalled();
  });

  it('cancel meneruskan id user dan id trip', () => {
    controller.cancel(user, 'trip-1');
    expect(service.cancel).toHaveBeenCalledWith('user-biro', 'trip-1');
  });
});
