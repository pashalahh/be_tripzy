import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { vi } from 'vitest';
import { UserService } from './user.service.js';
import { User } from './entities/user.entity.js';
import { RefreshTokensService } from '../refresh-tokens/refresh-tokens.service.js';
import { UserAvatarService } from './avatar.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { UserRole } from './enums/user-role.enum.js';
import { hashSecret } from '../common/security/password-hash.js';

describe('UserService', () => {
  let service: UserService;

  // Repository palsu: tidak menyentuh database sungguhan
  const userRepository = {
    find: vi.fn(),
    findAndCount: vi.fn(),
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    count: vi.fn().mockResolvedValue(2),
    create: vi.fn((data) => data),
    save: vi.fn((data) => Promise.resolve(data)),
    merge: vi.fn((target, data) => Object.assign(target, data)),
    softDelete: vi.fn(),
    createQueryBuilder: vi.fn(),
  };
  const refreshTokens = { revokeAllForUser: vi.fn() };
  const avatarService = { removeFileQuietly: vi.fn() };

  // Transaction palsu: langsung menjalankan isi callback
  const manager = { softDelete: vi.fn() };
 const repoManager = {
    transaction: vi.fn((callback) => callback(manager)),
    query: vi.fn().mockResolvedValue([{ exists: false }]), // <-- BARU: untuk cek booking/trip aktif (BR-12)
  };
  Object.assign(userRepository, { manager: repoManager });

  const dataUser = {
    name: 'Rani',
    email: 'rani@email.com',
    phone: '081234567890',
    password: 'Tripzy#2026',
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    repoManager.query.mockResolvedValue([{ exists: false }]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: getRepositoryToken(User), useValue: userRepository },
        { provide: RefreshTokensService, useValue: refreshTokens },
        { provide: UserAvatarService, useValue: avatarService },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('findOne melempar NotFoundException jika user tidak ditemukan', async () => {
    userRepository.findOne.mockResolvedValue(null);

    await expect(service.findOne('id-tidak-ada')).rejects.toThrow(NotFoundException);
  });

  it('findAll mengembalikan data berpaginasi', async () => {
    userRepository.findAndCount.mockResolvedValue([[{ id: '1' }], 11]);

    const result = await service.findAll({ page: 1, limit: 10, search: 'rani' });

    expect(result.meta.totalPages).toBe(2);
    expect(userRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 10 }),
    );
  });

  it('create: password disimpan sebagai hash Argon2id, bukan teks asli', async () => {
    userRepository.findOneBy.mockResolvedValue(null);

    const result = await service.create(dataUser);

    const saved = userRepository.save.mock.calls[0][0];
    expect(saved.passwordHash).not.toBe(dataUser.password);
    expect(saved.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('create: 409 EMAIL_TAKEN jika email sudah dipakai', async () => {
    userRepository.findOneBy.mockResolvedValue({ id: 'ada' });

    await expect(service.create(dataUser)).rejects.toMatchObject({ status: 409 });
  });

  it('create: pelanggaran UNIQUE dari database (race / akun terhapus) menjadi 409, bukan 500', async () => {
    userRepository.findOneBy.mockResolvedValue(null);
    const dbError = new QueryFailedError('INSERT', [], { code: '23505' } as never);
    userRepository.save.mockRejectedValueOnce(dbError);

    await expect(service.create(dataUser)).rejects.toMatchObject({ status: 409 });
  });

  it('update: Admin tidak boleh menonaktifkan akunnya sendiri', async () => {
    await expect(
      service.update('admin-1', { isActive: false }, 'admin-1'),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('update: akun yang dinonaktifkan langsung dicabut semua sesinya', async () => {
    userRepository.findOne.mockResolvedValue({ id: 'user-1', email: 'a@a.com' });

    await service.update('user-1', { isActive: false }, 'admin-1');

    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith('user-1');
  });

  it('update: ganti password mencabut semua sesi', async () => {
    userRepository.findOne.mockResolvedValue({ id: 'user-1', email: 'a@a.com' });

    await service.update('user-1', { password: 'Baru#2026x' });

    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith('user-1');
  });

  it('delete: Admin tidak boleh menghapus akunnya sendiri', async () => {
    await expect(service.delete('admin-1', 'admin-1')).rejects.toMatchObject({ status: 409 });
  });

  it('delete: soft delete + cabut semua sesi', async () => {
    userRepository.findOne.mockResolvedValue({ id: 'user-1' });

    await service.delete('user-1', 'admin-1');

    expect(manager.softDelete).toHaveBeenCalledWith(User, { id: 'user-1' });
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith('user-1');
  });

  // ---------- hapus akun sendiri ----------
  describe('deleteOwnAccount', () => {
    let hashSandi: string;
    beforeAll(async () => {
      hashSandi = await hashSecret('Tripzy#2026');
    });

    const buatUser = (overrides = {}) => ({
      id: 'user-1',
      role: UserRole.WISATAWAN,
      avatarPath: '/uploads/avatars/foto.jpg',
      passwordHash: hashSandi,
      ...overrides,
    });

    function stubFindByIdWithPassword(user: unknown) {
      userRepository.createQueryBuilder.mockReturnValue({
        addSelect: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getOne: vi.fn().mockResolvedValue(user),
      });
    }

    it('password salah ditolak (400) dan tidak ada yang dihapus', async () => {
      stubFindByIdWithPassword(buatUser());

      await expect(service.deleteOwnAccount('user-1', 'Salah#1234')).rejects.toMatchObject({
        status: 400,
      });
      expect(manager.softDelete).not.toHaveBeenCalled();
    });

    it('Admin tidak boleh menghapus dirinya sendiri (403)', async () => {
      stubFindByIdWithPassword(buatUser({ role: UserRole.ADMIN }));

      await expect(service.deleteOwnAccount('user-1', 'Tripzy#2026')).rejects.toMatchObject({
        status: 403,
      });
    });

    it('Wisatawan: soft delete user, cabut semua sesi, hapus foto', async () => {
      stubFindByIdWithPassword(buatUser());

      const result = await service.deleteOwnAccount('user-1', 'Tripzy#2026');

      expect(manager.softDelete).toHaveBeenCalledWith(User, { id: 'user-1' });
      expect(manager.softDelete).toHaveBeenCalledTimes(1);
      expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith('user-1');
      expect(avatarService.removeFileQuietly).toHaveBeenCalledWith('/uploads/avatars/foto.jpg');
      expect(result.message).toBe('Akun Anda berhasil dihapus');
    });

    it('Biro: profil perusahaan ikut dihapus dalam transaction yang sama', async () => {
      stubFindByIdWithPassword(buatUser({ role: UserRole.BIRO }));

      await service.deleteOwnAccount('user-1', 'Tripzy#2026');

      expect(manager.softDelete).toHaveBeenCalledWith(Bureau, { userId: 'user-1' });
    });
  });
});
