import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import { MailService } from './mail.service.js';

// nodemailer palsu: test tidak mengirim email sungguhan
const sendMail = vi.fn();
vi.mock('nodemailer', () => ({
  default: { createTransport: vi.fn(() => ({ sendMail })) },
}));

describe('MailService', () => {
  let service: MailService;
  let env: Record<string, string | undefined>;

  const input = { to: 'rani@email.com', name: 'Rani', otp: '123456', expiresMinutes: 15 };

  async function buat() {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MailService,
        { provide: ConfigService, useValue: { get: vi.fn((key: string) => env[key]) } },
      ],
    }).compile();
    service = module.get<MailService>(MailService);
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    env = { MAIL_HOST: 'localhost', MAIL_PORT: '1025', MAIL_FROM: 'Tripzy <no-reply@tripzy.id>' };
    await buat();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('mengirim email OTP lewat SMTP', async () => {
    sendMail.mockResolvedValue({});

    expect(await service.sendResetOtp(input)).toBe(true);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'rani@email.com',
        from: 'Tripzy <no-reply@tripzy.id>',
        subject: expect.stringContaining('OTP'),
      }),
    );
  });

  it('tidak melempar error jika SMTP gagal (return false)', async () => {
    sendMail.mockRejectedValue(new Error('SMTP down'));

    await expect(service.sendResetOtp(input)).resolves.toBe(false);
  });

  it('tidak mengirim apa pun jika MAIL_HOST kosong', async () => {
    env = {};
    await buat();

    expect(service.isConfigured).toBe(false);
    expect(await service.sendResetOtp(input)).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
