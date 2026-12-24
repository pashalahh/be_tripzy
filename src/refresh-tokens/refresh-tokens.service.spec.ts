import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RefreshTokensService } from './refresh-tokens.service.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { AppException } from '../common/exceptions/app.exception.js';

describe('RefreshTokensService', () => {
  let service: RefreshTokensService;
  let lockQb: {
    setLock: ReturnType<typeof vi.fn>;
    where: ReturnType<typeof vi.fn>;
    getOne: ReturnType<typeof vi.fn>;
  };
  let repository: {
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    createQueryBuilder: ReturnType<typeof vi.fn>;
    manager: {
      transaction: ReturnType<typeof vi.fn>;
    };
  };

  beforeEach(async () => {
    lockQb = {
      setLock: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue(null),
    };

    repository = {
      create: vi.fn((data) => data),
      save: vi.fn(async (data) => data),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: vi.fn(() => lockQb),
      manager: {
        transaction: vi.fn(async (cb: (manager: { getRepository: () => typeof repository }) => unknown) =>
          cb({ getRepository: () => repository }),
        ),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RefreshTokensService,
        { provide: getRepositoryToken(RefreshToken), useValue: repository },
        { provide: ConfigService, useValue: { get: vi.fn(() => '30') } },
      ],
    }).compile();

    service = module.get(RefreshTokensService);
  });

  // Memastikan service berhasil diinisialisasi
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Memastikan token mentah dikirim ke client, sedangkan yang disimpan ke DB hanya hash SHA-256
  it('issue: menyimpan HASH token, bukan token aslinya', async () => {
    const issued = await service.issue('user-1');

    expect(issued.token).toBeTruthy();
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    );
    const saved = repository.save.mock.calls[0][0];
    expect(saved.tokenHash).not.toBe(issued.token);
  });

  // Memastikan token yang tidak ada di DB ditolak dengan AppException 401
  it('rotate: gagal jika token tidak dikenal', async () => {
    lockQb.getOne.mockResolvedValueOnce(null);

    await expect(service.rotate('token-tidak-ada')).rejects.toThrow(AppException);
    expect(lockQb.setLock).toHaveBeenCalledWith('pessimistic_write');
  });

  // Memastikan pemakaian ulang token yang sudah dicabut memicu pencabutan seluruh sesi user sebelum throw 401
  it('rotate: token yang sudah dicabut dipakai lagi -> semua sesi user dicabut', async () => {
    lockQb.getOne.mockResolvedValueOnce({
      id: 'rt-1',
      userId: 'user-1',
      revoked: true,
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(service.rotate('token-lama')).rejects.toThrow(AppException);
    expect(repository.update).toHaveBeenCalledWith(
      { userId: 'user-1', revoked: false },
      { revoked: true },
    );
  });

  // Memastikan token yang sudah kedaluwarsa ditolak dengan AppException 401
  it('rotate: gagal jika sudah kedaluwarsa', async () => {
    lockQb.getOne.mockResolvedValueOnce({
      id: 'rt-1',
      userId: 'user-1',
      revoked: false,
      expiresAt: new Date(Date.now() - 60_000),
    });

    await expect(service.rotate('token-expired')).rejects.toThrow(AppException);
    expect(repository.save).not.toHaveBeenCalled();
  });

  // Memastikan rotasi mencabut token lama dengan row lock lalu menerbitkan token baru dalam transaksi yang sama
  it('rotate: token lama dicabut dan token baru dibuat', async () => {
    const existing = {
      id: 'rt-1',
      userId: 'user-1',
      revoked: false,
      expiresAt: new Date(Date.now() + 60_000),
    };
    lockQb.getOne.mockResolvedValueOnce(existing);

    const next = await service.rotate('token-valid');

    expect(existing.revoked).toBe(true);
    expect(next.userId).toBe('user-1');
    expect(next.token).toBeTruthy();
    expect(repository.save).toHaveBeenCalledTimes(2);
  });

  // Memastikan revokeAllForUser menandai seluruh token aktif milik user sebagai revoked
  it('revokeAllForUser mencabut semua token aktif milik user', async () => {
    await service.revokeAllForUser('user-1');

    expect(repository.update).toHaveBeenCalledWith(
      { userId: 'user-1', revoked: false },
      { revoked: true },
    );
  });
});