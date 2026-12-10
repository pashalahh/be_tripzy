import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { NotificationsService } from './notifications.service.js';
import { Notification } from './entities/notification.entity.js';
import { NotificationType } from './enums/notification-type.enum.js';

describe('NotificationsService', () => {
  let service: NotificationsService;

  const notificationRepository = {
    create: vi.fn((data) => data),
    save: vi.fn((data) => Promise.resolve(data)),
    findAndCount: vi.fn(),
    findOneBy: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: getRepositoryToken(Notification), useValue: notificationRepository },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('create menyimpan notifikasi dengan nilai kosong menjadi null', async () => {
    const result = await service.create({
      userId: 'user-1',
      type: NotificationType.BIRO_VERIFIED,
      title: 'Biro Anda terverifikasi',
    });

    expect(result.body).toBeNull();
    expect(result.refType).toBeNull();
  });

  it('create memakai repository dari manager jika dipanggil di dalam transaction', async () => {
    const managerRepo = {
      create: vi.fn((data) => data),
      save: vi.fn((data) => Promise.resolve(data)),
    };
    const manager = { getRepository: vi.fn(() => managerRepo) };

    await service.create(
      { userId: 'user-1', type: NotificationType.BIRO_REJECTED, title: 'Ditolak' },
      manager as never,
    );

    expect(managerRepo.save).toHaveBeenCalled();
    expect(notificationRepository.save).not.toHaveBeenCalled();
  });

  it('findMine hanya mengambil notifikasi milik user dan berpaginasi', async () => {
    notificationRepository.findAndCount.mockResolvedValue([[{ id: '1' }], 1]);

    const result = await service.findMine('user-1', { page: 1, limit: 10, unreadOnly: true });

    expect(notificationRepository.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1', isRead: false } }),
    );
    expect(result.meta.totalItems).toBe(1);
  });

  it('markAsRead melempar 404 jika notifikasi bukan milik user', async () => {
    notificationRepository.findOneBy.mockResolvedValue(null);

    await expect(service.markAsRead('notif-1', 'user-lain')).rejects.toMatchObject({ status: 404 });
  });

  it('markAsRead mengubah isRead menjadi true', async () => {
    notificationRepository.findOneBy.mockResolvedValue({ id: 'notif-1', isRead: false });

    const result = await service.markAsRead('notif-1', 'user-1');

    expect(result.isRead).toBe(true);
  });

  it('countUnread mengembalikan jumlah belum dibaca', async () => {
    notificationRepository.count.mockResolvedValue(3);

    expect(await service.countUnread('user-1')).toEqual({ unreadCount: 3 });
  });
});
