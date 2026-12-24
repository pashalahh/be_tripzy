import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { BureauDocumentsService } from './bureau-documents.service.js';
import { Bureau } from './entities/bureau.entity.js';
import { BureauDocument } from './entities/bureau-document.entity.js';
import { DocumentType } from './enums/document-type.enum.js';
import { VerificationStatus } from './enums/verification-status.enum.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { DataSource } from 'typeorm';

// File system palsu: test tidak menulis file sungguhan
vi.mock('fs/promises', () => ({
  access: vi.fn(),
  mkdir: vi.fn(),
  unlink: vi.fn(),
  writeFile: vi.fn(),
}));

const pdf = (size = 100) => ({
  buffer: Buffer.concat([Buffer.from('%PDF-1.7'), Buffer.alloc(size)]),
  size: size + 8,
});

describe('BureauDocumentsService', () => {
  let service: BureauDocumentsService;
  let bureau: { id: string; userId: string; verificationStatus: VerificationStatus; verifiedBy: string | null; verifiedAt: Date | null };

  const documentRepository = {
    find: vi.fn(),
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    count: vi.fn(),
    create: vi.fn((data) => data),
    save: vi.fn((data) => Promise.resolve({ id: 'doc-1', createdAt: new Date(), updatedAt: new Date(), ...data })),
    remove: vi.fn(),
  };
  const bureauRepository = {
    findOneBy: vi.fn(),
    findOne: vi.fn((...args: unknown[]) => bureauRepository.findOneBy(...args)),
    save: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    bureau = {
      id: 'bureau-1',
      userId: 'user-1',
      verificationStatus: VerificationStatus.UNVERIFIED,
      verifiedBy: null,
      verifiedAt: null,
    };
    bureauRepository.findOneBy.mockResolvedValue(bureau);
    documentRepository.find.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BureauDocumentsService,
        { provide: getRepositoryToken(BureauDocument), useValue: documentRepository },
        { provide: getRepositoryToken(Bureau), useValue: bureauRepository },
        { provide: ConfigService, useValue: { get: () => undefined } },
        { provide: DataSource, useValue: { transaction: vi.fn((cb: (manager: unknown) => unknown) =>
          cb({getRepository: (entity: unknown) =>entity === Bureau ? bureauRepository : documentRepository,}),
        ),},
        },
      ],
    }).compile();

    service = module.get<BureauDocumentsService>(BureauDocumentsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('upload gagal jika tidak ada file (400)', async () => {
    await expect(service.upload('user-1', DocumentType.NIB, undefined)).rejects.toMatchObject({
      status: 400,
    });
  });

  it('upload menolak file yang bukan PDF/JPG/PNG (415)', async () => {
    const fake = { buffer: Buffer.from('<?php echo 1; ?>'), size: 16 };

    await expect(service.upload('user-1', DocumentType.NIB, fake)).rejects.toMatchObject({
      status: 415,
    });
  });

  it('upload menolak file lebih dari 5 MB (413)', async () => {
    const big = { buffer: Buffer.from('%PDF-1.7'), size: 6 * 1024 * 1024 };

    await expect(service.upload('user-1', DocumentType.NIB, big)).rejects.toMatchObject({
      status: 413,
    });
  });

  it('upload pertama mengubah status Biro UNVERIFIED -> PENDING', async () => {
    const result = await service.upload('user-1', DocumentType.NIB, pdf());

    expect(result.verificationStatus).toBe(VerificationStatus.PENDING);
    expect(bureauRepository.save).toHaveBeenCalled();
    // lokasi file di server tidak boleh ikut ke client
    expect(JSON.stringify(result)).not.toContain('/private/docs');
  });

  it('upload ulang setelah REJECTED mengubah status menjadi PENDING lagi', async () => {
    bureau.verificationStatus = VerificationStatus.REJECTED;

    const result = await service.upload('user-1', DocumentType.NPWP, pdf());

    expect(result.verificationStatus).toBe(VerificationStatus.PENDING);
  });

  it('upload ditolak jika Biro sudah VERIFIED (409)', async () => {
    bureau.verificationStatus = VerificationStatus.VERIFIED;

    await expect(service.upload('user-1', DocumentType.NIB, pdf())).rejects.toMatchObject({
      status: 409,
    });
  });

  it('upload jenis yang sama menggantikan dokumen lama', async () => {
    const lama = { id: 'doc-lama', filePath: '/private/docs/lama.pdf' };
    documentRepository.find.mockResolvedValue([lama]);

    await service.upload('user-1', DocumentType.NIB, pdf());

    expect(documentRepository.remove).toHaveBeenCalledWith([lama]);
  });

  it('upload LAINNYA dibatasi maksimal 5 file (409)', async () => {
    documentRepository.find.mockResolvedValue(Array.from({ length: 5 }, () => ({ id: 'x', filePath: '/private/docs/x.pdf' })));

    await expect(service.upload('user-1', DocumentType.LAINNYA, pdf())).rejects.toMatchObject({
      status: 409,
    });
  });

  it('remove: menghapus semua dokumen saat PENDING mengembalikan status ke UNVERIFIED', async () => {
    bureau.verificationStatus = VerificationStatus.PENDING;
    documentRepository.findOneBy.mockResolvedValue({ id: 'doc-1', filePath: '/private/docs/a.pdf' });
    documentRepository.count.mockResolvedValue(0);

    await service.remove('user-1', 'doc-1');

    expect(bureau.verificationStatus).toBe(VerificationStatus.UNVERIFIED);
  });

  it('remove: 404 jika dokumen bukan milik Biro ini', async () => {
    documentRepository.findOneBy.mockResolvedValue(null);

    await expect(service.remove('user-1', 'doc-orang-lain')).rejects.toMatchObject({ status: 404 });
  });

  it('getFileForDownload: Biro lain mendapat 404 (BR-14)', async () => {
    documentRepository.findOne.mockResolvedValue({
      id: 'doc-1',
      docType: DocumentType.NIB,
      filePath: '/private/docs/a.pdf',
      bureau: { userId: 'pemilik-asli' },
    });

    await expect(
      service.getFileForDownload('doc-1', { sub: 'biro-lain', email: 'x@x.com', role: UserRole.BIRO }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('getFileForDownload: Admin boleh membuka dokumen siapa pun', async () => {
    documentRepository.findOne.mockResolvedValue({
      id: 'doc-1234567890',
      docType: DocumentType.NIB,
      filePath: '/private/docs/a.pdf',
      bureau: { userId: 'pemilik-asli' },
    });

    const result = await service.getFileForDownload('doc-1234567890', {
      sub: 'admin-1',
      email: 'admin@tripzy.com',
      role: UserRole.ADMIN,
    });

    expect(result.mime).toBe('application/pdf');
    expect(result.downloadName).toBe('NIB-doc-1234.pdf');
  });

  it('getFileForDownload: path traversal di database tidak keluar dari folder dokumen', async () => {
    documentRepository.findOne.mockResolvedValue({
      id: 'doc-1234567890',
      docType: DocumentType.NIB,
      filePath: '/private/docs/../../../etc/passwd',
      bureau: { userId: 'u' },
    });

    const result = await service.getFileForDownload('doc-1234567890', {
      sub: 'admin-1',
      email: 'a@a.com',
      role: UserRole.ADMIN,
    });

    expect(result.absolutePath.endsWith('passwd')).toBe(true);
    expect(result.absolutePath).not.toContain('..');
  });
});
