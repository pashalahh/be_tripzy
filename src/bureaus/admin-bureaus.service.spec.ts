import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AdminBureausService } from './admin-bureaus.service.js';
import { Bureau } from './entities/bureau.entity.js';
import { BureauDocumentsService } from './bureau-documents.service.js';
import { VerificationStatus } from './enums/verification-status.enum.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationType } from '../notifications/enums/notification-type.enum.js';

describe('AdminBureausService', () => {
  let service: AdminBureausService;
  let bureau: Record<string, unknown>;

  const bureauRepository = {
    findOne: vi.fn(),
    findOneBy: vi.fn(),
  };
  const notificationsService = { create: vi.fn() };
  const documentsService = { listByBureauId: vi.fn() };

  // Repo palsu di dalam transaksi: findOne meneruskan ke bureauRepository.findOneBy agar test lama tetap jalan
  const txBureauRepo = {
    findOne: vi.fn((...args: unknown[]) => bureauRepository.findOneBy(...args)),
    save: vi.fn(),
  };
  const manager = { getRepository: vi.fn(() => txBureauRepo) };
  const dataSource = { transaction: vi.fn((callback) => callback(manager)) };

  beforeEach(async () => {
    vi.clearAllMocks();
    bureau = { id: 'b1', userId: 'user-biro', verificationStatus: VerificationStatus.PENDING };
    bureauRepository.findOneBy.mockResolvedValue(bureau);
    documentsService.listByBureauId.mockResolvedValue([{ id: 'd1' }]);
    manager.getRepository.mockReturnValue(txBureauRepo);
    dataSource.transaction.mockImplementation((callback) => callback(manager));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminBureausService,
        { provide: getRepositoryToken(Bureau), useValue: bureauRepository },
        { provide: BureauDocumentsService, useValue: documentsService },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<AdminBureausService>(AdminBureausService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('verify menyetujui Biro PENDING dan mengirim notifikasi BIRO_VERIFIED', async () => {
    const result = await service.verify('b1', 'admin-1', { status: VerificationStatus.VERIFIED });

    expect(bureau.verificationStatus).toBe(VerificationStatus.VERIFIED);
    expect(bureau.verifiedBy).toBe('admin-1');
    expect(notificationsService.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-biro', type: NotificationType.BIRO_VERIFIED }),
      manager,
    );
    expect(result.message).toBe('Biro berhasil diverifikasi');
  });

  it('verify menolak Biro dan menyimpan catatan', async () => {
    await service.verify('b1', 'admin-1', {
      status: VerificationStatus.REJECTED,
      note: '  NPWP buram  ',
    });

    expect(bureau.verificationStatus).toBe(VerificationStatus.REJECTED);
    expect(bureau.verificationNote).toBe('NPWP buram');
    expect(notificationsService.create).toHaveBeenCalledWith(
      expect.objectContaining({ type: NotificationType.BIRO_REJECTED }),
      manager,
    );
  });

  it('verify: REJECTED tanpa catatan ditolak (400)', async () => {
    await expect(
      service.verify('b1', 'admin-1', { status: VerificationStatus.REJECTED }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('verify: hanya Biro PENDING yang bisa diverifikasi (409)', async () => {
    bureau.verificationStatus = VerificationStatus.VERIFIED;

    await expect(
      service.verify('b1', 'admin-1', { status: VerificationStatus.REJECTED, note: 'apa saja' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('verify: 404 jika Biro tidak ada', async () => {
    bureauRepository.findOneBy.mockResolvedValue(null);

    await expect(
      service.verify('tidak-ada', 'admin-1', { status: VerificationStatus.VERIFIED }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('findOne menggabungkan data Biro dengan daftar dokumennya', async () => {
    bureauRepository.findOne.mockResolvedValue({ id: 'b1' });
    documentsService.listByBureauId.mockResolvedValue([{ id: 'd1' }]);

    const result = await service.findOne('b1');

    expect(result.documents).toHaveLength(1);
  });
});