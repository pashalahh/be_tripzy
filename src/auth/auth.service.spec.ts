import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { UserService } from '../user/user.service.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import { RefreshTokensService } from '../refresh-tokens/refresh-tokens.service.js';
import { LoginLogsService } from '../login-logs/login-logs.service.js';
import { MailService } from '../mail/mail.service.js';
import { PasswordResetToken } from './entities/password-reset-token.entity.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { hashSecret } from '../common/security/password-hash.js';
import { LoginFailReason } from '../login-logs/enums/login-fail-reason.enum.js';

describe('AuthService', () => {
  let service: AuthService;

  const userService = {
    create: vi.fn(),
    findByEmail: vi.fn(),
    findByEmailWithPassword: vi.fn(),
    findById: vi.fn(),
    findByIdWithPassword: vi.fn(),
    update: vi.fn(),
  };
  const bureausService = { createInitialProfile: vi.fn() };
  const refreshTokens = {
    issue: vi.fn(),
    rotate: vi.fn(),
    revoke: vi.fn(),
    revokeAllForUser: vi.fn(),
  };
  const loginLogs = { record: vi.fn(), countRecentFailures: vi.fn() };
  const mailService = { sendResetOtp: vi.fn() };
  const jwtService = { signAsync: vi.fn() };
  
  const resetTokenQb = {
  update: vi.fn().mockReturnThis(),
  set: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  execute: vi.fn().mockResolvedValue({ affected: 1 }),
  };

  const resetTokenRepository = {
    create: vi.fn((data) => data),
    save: vi.fn((data) => Promise.resolve(data)),
    findOne: vi.fn(),
    count: vi.fn(),
    createQueryBuilder: vi.fn().mockReturnValue(resetTokenQb),
  };

  // Transaction palsu: langsung menjalankan isi callback
  const repoMock = { update: vi.fn(), findOne: vi.fn(), save: vi.fn((data) => Promise.resolve(data)) };
  const manager = { getRepository: vi.fn(() => repoMock) };
  const dataSource = { transaction: vi.fn((callback) => callback(manager)) };

  let nodeEnv: string | undefined = 'development';
  const config = {
    get: vi.fn((key: string) => (key === 'NODE_ENV' ? nodeEnv : undefined)),
  };

  const client = { ip: '114.122.10.5', userAgent: 'Vitest' };
  const kataSandi = 'Tripzy#2026';

  const dataRegister = {
    name: 'Rani',
    email: 'rani@email.com',
    phone: '081234567890',
    password: kataSandi,
    confirmPassword: kataSandi,
  };

  // Argon2id sungguhan dihitung SEKALI saja (bukan di setiap tes) supaya test tetap cepat
  let hashKataSandi: string;
  beforeAll(async () => {
    hashKataSandi = await hashSecret(kataSandi);
  });

  // user contoh dengan hash Argon2id sungguhan
  const buatUser = (overrides = {}) => ({
    id: 'user-1',
    name: 'Rani',
    email: 'rani@email.com',
    phone: '081234567890',
    role: UserRole.WISATAWAN,
    isActive: true,
    city: null,
    province: null,
    bureau: null,
    passwordHash: hashKataSandi,
    ...overrides,
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    nodeEnv = 'development';
    dataSource.transaction.mockImplementation((callback) => callback(manager));
    loginLogs.countRecentFailures.mockResolvedValue(0);
    refreshTokens.issue.mockResolvedValue({ token: 'refresh-baru', expiresAt: new Date() });
    jwtService.signAsync.mockResolvedValue('access-token');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UserService, useValue: userService },
        { provide: JwtService, useValue: jwtService },
        { provide: BureausService, useValue: bureausService },
        { provide: RefreshTokensService, useValue: refreshTokens },
        { provide: LoginLogsService, useValue: loginLogs },
        { provide: MailService, useValue: mailService },
        { provide: DataSource, useValue: dataSource },
        { provide: ConfigService, useValue: config },
        { provide: getRepositoryToken(PasswordResetToken), useValue: resetTokenRepository },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ---------- register ----------
  it('register gagal (400) jika password dan confirm password tidak sama', async () => {
    await expect(
      service.register({ ...dataRegister, confirmPassword: 'Beda#2026' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('register membuat akun dengan role WISATAWAN', async () => {
    userService.create.mockResolvedValue({ id: '1' });

    await service.register(dataRegister);

    expect(userService.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: UserRole.WISATAWAN }),
    );
  });

  it('registerBureau membuat akun BIRO + profil Biro dalam satu transaction', async () => {
    userService.create.mockResolvedValue({ id: 'user-biro' });

    await service.registerBureau({ ...dataRegister, name: 'PT Wirawan Tour', phone: '031555123' });

    expect(userService.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: UserRole.BIRO }),
      manager,
    );
    expect(bureausService.createInitialProfile).toHaveBeenCalledWith(
      { userId: 'user-biro', companyName: 'PT Wirawan Tour', companyPhone: '031555123' },
      manager,
    );
  });

  // ---------- login ----------
  it('login gagal (401) jika email tidak terdaftar, dan dicatat di login_logs', async () => {
    userService.findByEmailWithPassword.mockResolvedValue(null);

    await expect(
      service.login({ email: 'tidak@ada.com', password: 'apa-saja' }, client),
    ).rejects.toMatchObject({ status: 401 });

    expect(loginLogs.record).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, reason: LoginFailReason.EMAIL_NOT_FOUND }),
    );
  });

  it('login gagal (401) jika password salah', async () => {
    userService.findByEmailWithPassword.mockResolvedValue(buatUser());

    await expect(
      service.login({ email: 'rani@email.com', password: 'Salah#1234' }, client),
    ).rejects.toMatchObject({ status: 401 });

    expect(loginLogs.record).toHaveBeenCalledWith(
      expect.objectContaining({ reason: LoginFailReason.WRONG_PASSWORD }),
    );
  });

  it('login ditolak (429) setelah 5 kali gagal, tanpa memeriksa password', async () => {
    loginLogs.countRecentFailures.mockResolvedValue(5);

    await expect(
      service.login({ email: 'rani@email.com', password: kataSandi }, client),
    ).rejects.toMatchObject({ status: 429 });

    expect(userService.findByEmailWithPassword).not.toHaveBeenCalled();
  });

  it('login ditolak (403) jika akun dinonaktifkan', async () => {
    userService.findByEmailWithPassword.mockResolvedValue(buatUser({ isActive: false }));

    await expect(
      service.login({ email: 'rani@email.com', password: kataSandi }, client),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('login berhasil: mengembalikan access & refresh token dan mencatat log sukses', async () => {
    userService.findByEmailWithPassword.mockResolvedValue(buatUser());

    const result = await service.login({ email: 'rani@email.com', password: kataSandi }, client);

    expect(result.accessToken).toBe('access-token');
    expect(result.refreshToken).toBe('refresh-baru');
    expect(result.redirectTo).toBe('/wisatawan');
    expect(result.verificationStatus).toBeNull();
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(loginLogs.record).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  // ---------- refresh & logout ----------
  it('refresh mengeluarkan token baru untuk user aktif', async () => {
    refreshTokens.rotate.mockResolvedValue({ userId: 'user-1', token: 'refresh-2', expiresAt: new Date() });
    userService.findById.mockResolvedValue(buatUser());

    const result = await service.refresh({ refreshToken: 'refresh-lama' });

    expect(result.refreshToken).toBe('refresh-2');
    expect(result.accessToken).toBe('access-token');
  });

  it('refresh ditolak dan semua sesi dicabut jika user sudah dinonaktifkan', async () => {
    refreshTokens.rotate.mockResolvedValue({ userId: 'user-1', token: 'refresh-2', expiresAt: new Date() });
    userService.findById.mockResolvedValue(buatUser({ isActive: false }));

    await expect(service.refresh({ refreshToken: 'refresh-lama' })).rejects.toMatchObject({
      status: 401,
    });
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith('user-1');
  });

  it('logout mencabut refresh token', async () => {
    await service.logout({ refreshToken: 'refresh-lama' });

    expect(refreshTokens.revoke).toHaveBeenCalledWith('refresh-lama');
  });

  // ---------- ganti password ----------
  it('changePassword gagal (400) jika password lama salah', async () => {
    userService.findByIdWithPassword.mockResolvedValue(buatUser());

    await expect(
      service.changePassword('user-1', {
        oldPassword: 'Salah#1234',
        newPassword: 'Baru#2026x',
        confirmNewPassword: 'Baru#2026x',
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('changePassword gagal jika password baru sama dengan yang lama', async () => {
    userService.findByIdWithPassword.mockResolvedValue(buatUser());

    await expect(
      service.changePassword('user-1', {
        oldPassword: kataSandi,
        newPassword: kataSandi,
        confirmNewPassword: kataSandi,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('changePassword berhasil memanggil update password', async () => {
    userService.findByIdWithPassword.mockResolvedValue(buatUser());

    await service.changePassword('user-1', {
      oldPassword: kataSandi,
      newPassword: 'Baru#2026x',
      confirmNewPassword: 'Baru#2026x',
    });

    // Password baru dan pencabutan refresh token terjadi dalam SATU transaksi
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(repoMock.update).toHaveBeenCalledTimes(2);
    expect(repoMock.update).toHaveBeenNthCalledWith(1, { id: 'user-1' }, { passwordHash: expect.any(String) });
    expect(repoMock.update).toHaveBeenNthCalledWith(2, { userId: 'user-1', revoked: false }, { revoked: true });
  });

  it('changePassword: jika pencabutan token gagal, transaksi dibatalkan (error diteruskan)', async () => {
    userService.findByIdWithPassword.mockResolvedValue(buatUser());
    repoMock.update.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('db down'));

    await expect(
      service.changePassword('user-1', {
        oldPassword: kataSandi,
        newPassword: 'Baru#2026x',
        confirmNewPassword: 'Baru#2026x',
      }),
    ).rejects.toThrow('db down');
  });

  // ---------- lupa password ----------
  it('forgotPassword: respons sama untuk email yang tidak terdaftar', async () => {
    userService.findByEmail.mockResolvedValue(null);

    const result = await service.forgotPassword({ email: 'tidak@ada.com' });

    expect(result.message).toContain('Jika email terdaftar');
    expect(resetTokenRepository.save).not.toHaveBeenCalled();
  });

  it('forgotPassword: devOtp hanya muncul saat NODE_ENV=development', async () => {
    userService.findByEmail.mockResolvedValue(buatUser());
    resetTokenRepository.count.mockResolvedValue(0);

    const dev = await service.forgotPassword({ email: 'rani@email.com' });
    expect(dev.devOtp).toMatch(/^\d{6}$/);

    nodeEnv = 'production';
    const prod = await service.forgotPassword({ email: 'rani@email.com' });
    expect(prod.devOtp).toBeUndefined();
  });

  it('forgotPassword: OTP dikirim lewat email (juga saat production)', async () => {
    userService.findByEmail.mockResolvedValue(buatUser());
    resetTokenRepository.count.mockResolvedValue(0);
    nodeEnv = 'production';

    await service.forgotPassword({ email: 'rani@email.com' });

    expect(mailService.sendResetOtp).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'rani@email.com', name: 'Rani', expiresMinutes: 15 }),
    );
  });

  it('forgotPassword: email tidak terdaftar tidak memicu pengiriman email', async () => {
    userService.findByEmail.mockResolvedValue(null);

    await service.forgotPassword({ email: 'tidak@ada.com' });

    expect(mailService.sendResetOtp).not.toHaveBeenCalled();
  });

  it('forgotPassword: permintaan OTP berlebihan tidak membuat OTP baru', async () => {
    userService.findByEmail.mockResolvedValue(buatUser());
    resetTokenRepository.count.mockResolvedValue(3);

    await service.forgotPassword({ email: 'rani@email.com' });

    expect(resetTokenRepository.save).not.toHaveBeenCalled();
  });

  it('resetPassword gagal dengan kode OTP_INVALID jika OTP tidak ada', async () => {
    userService.findByEmail.mockResolvedValue(buatUser());
    resetTokenRepository.findOne.mockResolvedValue(null);

    await expect(
      service.resetPassword({
        email: 'rani@email.com',
        otp: '123456',
        newPassword: 'Baru#2026x',
        confirmNewPassword: 'Baru#2026x',
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('resetPassword berhasil jika OTP benar', async () => {
    userService.findByEmail.mockResolvedValue(buatUser());
    resetTokenRepository.findOne.mockResolvedValue({
      id: 'otp-1',
      otpHash: await hashSecret('123456'),
      expiresAt: new Date(Date.now() + 60000),
      attempts: 0,
      usedAt: null,
    });
    // Baca ulang OTP di dalam transaksi (dengan kunci): masih belum dipakai
    repoMock.findOne.mockResolvedValue({ id: 'otp-1', usedAt: null });

    const result = await service.resetPassword({
      email: 'rani@email.com',
      otp: '123456',
      newPassword: 'Baru#2026x',
      confirmNewPassword: 'Baru#2026x',
    });

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    // OTP ditandai terpakai + password diganti + refresh token dicabut, semuanya satu transaksi
    expect(repoMock.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'otp-1', usedAt: expect.any(Date) }));
    expect(repoMock.update).toHaveBeenCalledWith({ id: 'user-1' }, { passwordHash: expect.any(String) });
    expect(repoMock.update).toHaveBeenCalledWith({ userId: 'user-1', revoked: false }, { revoked: true });
    expect(result.message).toBe('Password berhasil direset');
  });

  it('resetPassword: OTP yang sama dipakai permintaan lain lebih dulu -> ditolak, password tidak berubah', async () => {
    userService.findByEmail.mockResolvedValue(buatUser());
    resetTokenRepository.findOne.mockResolvedValue({
      id: 'otp-1',
      otpHash: await hashSecret('123456'),
      expiresAt: new Date(Date.now() + 60000),
      attempts: 0,
      usedAt: null,
    });
    // Di dalam transaksi ternyata OTP sudah ditandai terpakai oleh request yang lebih dulu masuk
    repoMock.findOne.mockResolvedValue({ id: 'otp-1', usedAt: new Date() });

    await expect(
      service.resetPassword({
        email: 'rani@email.com',
        otp: '123456',
        newPassword: 'Baru#2026x',
        confirmNewPassword: 'Baru#2026x',
      }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ errorCode: 'OTP_INVALID' }) });
    expect(repoMock.update).not.toHaveBeenCalled();
  });
});
