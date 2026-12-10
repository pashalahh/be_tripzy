import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { unlink, writeFile } from 'fs/promises';
import { vi } from 'vitest';
import { UserAvatarService } from './avatar.service.js';
import { User } from './entities/user.entity.js';

vi.mock('fs/promises', () => ({
  access: vi.fn(),
  mkdir: vi.fn(),
  unlink: vi.fn(),
  writeFile: vi.fn(),
}));

const png = (extra = 10) => ({
  buffer: Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(extra),
  ]),
  size: 8 + extra,
});

describe('UserAvatarService', () => {
  let service: UserAvatarService;
  let user: { id: string; avatarPath: string | null };

  const userRepository = {
    findOneBy: vi.fn(),
    save: vi.fn((data) => Promise.resolve(data)),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    user = { id: 'user-1', avatarPath: null };
    userRepository.findOneBy.mockResolvedValue(user);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserAvatarService,
        { provide: getRepositoryToken(User), useValue: userRepository },
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();

    service = module.get<UserAvatarService>(UserAvatarService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('upload gagal (400) jika tidak ada file', async () => {
    await expect(service.upload('user-1', undefined)).rejects.toMatchObject({ status: 400 });
  });

  it('upload menolak foto lebih dari 2 MB (413)', async () => {
    const besar = { buffer: Buffer.from([0x89]), size: 3 * 1024 * 1024 };

    await expect(service.upload('user-1', besar)).rejects.toMatchObject({ status: 413 });
  });

  it('upload menolak PDF dan file lain (415)', async () => {
    const pdf = { buffer: Buffer.from('%PDF-1.7 isi'), size: 12 };
    const teks = { buffer: Buffer.from('bukan gambar'), size: 12 };

    await expect(service.upload('user-1', pdf)).rejects.toMatchObject({ status: 415 });
    await expect(service.upload('user-1', teks)).rejects.toMatchObject({ status: 415 });
  });

  it('upload menyimpan file dengan nama acak dan mengisi avatarPath', async () => {
    const result = await service.upload('user-1', png());

    expect(writeFile).toHaveBeenCalled();
    expect(user.avatarPath).toMatch(/^\/uploads\/avatars\/[0-9a-f-]{36}\.png$/);
    expect(result.avatarUrl).toBe('/users/user-1/avatar');
  });

  it('upload foto baru menghapus foto lama dari disk', async () => {
    user.avatarPath = '/uploads/avatars/lama.jpg';

    await service.upload('user-1', png());

    expect(unlink).toHaveBeenCalledWith(expect.stringContaining('lama.jpg'));
  });

  it('remove mengosongkan avatarPath dan menghapus file', async () => {
    user.avatarPath = '/uploads/avatars/foto.jpg';

    await service.remove('user-1');

    expect(user.avatarPath).toBeNull();
    expect(unlink).toHaveBeenCalled();
  });

  it('getFile: 404 jika user belum punya foto', async () => {
    await expect(service.getFile('user-1')).rejects.toMatchObject({ status: 404 });
  });

  it('getFile: path berbahaya di database tidak keluar dari folder avatars', async () => {
    user.avatarPath = '/uploads/avatars/../../../etc/passwd';

    const result = await service.getFile('user-1');

    expect(result.absolutePath).not.toContain('..');
    expect(result.absolutePath.endsWith('passwd')).toBe(true);
  });

  it('removeFileQuietly tidak melempar error walau file tidak ada', async () => {
    vi.mocked(unlink).mockRejectedValueOnce(new Error('ENOENT'));

    await expect(service.removeFileQuietly('/uploads/avatars/x.jpg')).resolves.toBeUndefined();
  });
});
