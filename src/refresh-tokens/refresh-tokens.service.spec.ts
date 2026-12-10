import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { RefreshTokensService } from './refresh-tokens.service.js';
import { RefreshToken } from './entities/refresh-token.entity.js';

describe('RefreshTokensService', () => {
  let service: RefreshTokensService;

  const repository = {
    findOneBy: vi.fn(),
    create: vi.fn((data) => data),
    save: vi.fn((data) => Promise.resolve(data)),
    update: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RefreshTokensService,
        { provide: getRepositoryToken(RefreshToken), useValue: repository },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();

    service = module.get<RefreshTokensService>(RefreshTokensService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('issue: menyimpan HASH token, bukan token aslinya', async () => {
    const result = await service.issue('user-1');

    const saved = repository.save.mock.calls[0][0];
    expect(saved.tokenHash).not.toBe(result.token);
    expect(saved.tokenHash).toHaveLength(64); // sha256 hex
    expect(result.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('rotate: gagal jika token tidak dikenal', async () => {
    repository.findOneBy.mockResolvedValue(null);

    await expect(service.rotate('token-palsu')).rejects.toThrow();
  });

  it('rotate: token yang sudah dicabut dipakai lagi -> semua sesi user dicabut', async () => {
    repository.findOneBy.mockResolvedValue({ userId: 'user-1', revoked: true });

    await expect(service.rotate('token-lama')).rejects.toThrow();
    expect(repository.update).toHaveBeenCalledWith(
      { userId: 'user-1', revoked: false },
      { revoked: true },
    );
  });

  it('rotate: gagal jika sudah kedaluwarsa', async () => {
    repository.findOneBy.mockResolvedValue({
      userId: 'user-1',
      revoked: false,
      expiresAt: new Date(Date.now() - 1000),
    });

    await expect(service.rotate('token-kedaluwarsa')).rejects.toThrow();
  });

  it('rotate: token lama dicabut dan token baru dibuat', async () => {
    const record = { userId: 'user-1', revoked: false, expiresAt: new Date(Date.now() + 100000) };
    repository.findOneBy.mockResolvedValue(record);

    const result = await service.rotate('token-valid');

    expect(record.revoked).toBe(true);
    expect(result.userId).toBe('user-1');
    expect(result.token).toBeTruthy();
  });

  it('revokeAllForUser mencabut semua token aktif milik user', async () => {
    await service.revokeAllForUser('user-1');

    expect(repository.update).toHaveBeenCalledWith(
      { userId: 'user-1', revoked: false },
      { revoked: true },
    );
  });
});
