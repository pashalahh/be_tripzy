import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { BureausService } from './bureaus.service.js';
import { Bureau } from './entities/bureau.entity.js';
import { VerificationStatus } from './enums/verification-status.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';

describe('BureausService', () => {
  let service: BureausService;

  const bureauRepository = {
    findOneBy: vi.fn(),
    create: vi.fn((data) => data),
    save: vi.fn((data) => Promise.resolve(data)),
    merge: vi.fn((target, data) => ({ ...target, ...data })),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BureausService,
        { provide: getRepositoryToken(Bureau), useValue: bureauRepository },
      ],
    }).compile();

    service = module.get<BureausService>(BureausService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('createInitialProfile: status awal UNVERIFIED', async () => {
    const result = await service.createInitialProfile({
      userId: 'user-1',
      companyName: 'PT Wirawan Tour',
      companyPhone: '031555123',
    });

    expect(result.verificationStatus).toBe(VerificationStatus.UNVERIFIED);
    expect(result.companyName).toBe('PT Wirawan Tour');
  });

  it('createInitialProfile memakai repository dari manager jika ada transaction', async () => {
    const managerRepo = {
      create: vi.fn((data) => data),
      save: vi.fn((data) => Promise.resolve(data)),
    };
    const manager = { getRepository: vi.fn(() => managerRepo) };

    await service.createInitialProfile(
      { userId: 'user-1', companyName: 'PT A', companyPhone: '031555123' },
      manager as never,
    );

    expect(managerRepo.save).toHaveBeenCalled();
    expect(bureauRepository.save).not.toHaveBeenCalled();
  });

  it('findMyProfile: profileComplete false jika biro belum punya profil', async () => {
    bureauRepository.findOneBy.mockResolvedValue(null);

    const result = await service.findMyProfile('user-1');

    expect(result.profileComplete).toBe(false);
    expect(result.verificationStatus).toBe(VerificationStatus.UNVERIFIED);
  });

  it('findMyProfile: belum lengkap jika alamat dan kota kosong', async () => {
    bureauRepository.findOneBy.mockResolvedValue({ id: 'b1', address: null, city: null });

    const result = await service.findMyProfile('user-1');

    expect(result.profileComplete).toBe(false);
  });

  it('saveMyProfile: menolak pembuatan pertama jika data wajib belum lengkap', async () => {
    bureauRepository.findOneBy.mockResolvedValue(null);

    await expect(
      service.saveMyProfile('user-1', { companyName: 'PT Wirawan Tour' }),
    ).rejects.toThrow(AppException);
  });

  it('saveMyProfile: membuat profil baru (akun lama) dengan status UNVERIFIED', async () => {
    bureauRepository.findOneBy.mockResolvedValue(null);

    const result = await service.saveMyProfile('user-1', {
      companyName: 'PT Wirawan Tour',
      companyPhone: '031555123',
    });

    expect(result.userId).toBe('user-1');
    expect(result.verificationStatus).toBe(VerificationStatus.UNVERIFIED);
  });

  it('saveMyProfile: mengubah profil yang sudah ada', async () => {
    bureauRepository.findOneBy.mockResolvedValue({ id: 'b1', city: 'Surabaya' });

    const result = await service.saveMyProfile('user-1', { city: 'Malang' });

    expect(result.city).toBe('Malang');
  });
});
