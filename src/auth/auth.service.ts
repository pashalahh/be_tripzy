import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, MoreThan, Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { randomInt } from 'crypto';
import { RegisterDto } from './dto/register.dto.js';
import { RegisterBureauDto } from './dto/register-bureau.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { PasswordResetToken } from './entities/password-reset-token.entity.js';
import type { JwtPayload } from './interfaces/jwt-payload.interface.js';
import type { ClientMeta } from './decorators/client-info.decorator.js';
import { UserService } from '../user/user.service.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import { RefreshTokensService } from '../refresh-tokens/refresh-tokens.service.js';
import { LoginLogsService } from '../login-logs/login-logs.service.js';
import { MailService } from '../mail/mail.service.js';
import { LoginFailReason } from '../login-logs/enums/login-fail-reason.enum.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { User } from '../user/entities/user.entity.js';
import { RefreshToken } from '../refresh-tokens/entities/refresh-token.entity.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import {
  LOGIN_LOCK_MINUTES,
  LOGIN_MAX_FAILURES,
} from '../common/constants/security.constant.js';
import { getDummyHash, hashSecret, verifySecret } from '../common/security/password-hash.js';

// Setelah login, client (Flutter) diarahkan ke halaman sesuai role
const ROLE_HOME: Record<UserRole, string> = {
  [UserRole.ADMIN]: '/admin',
  [UserRole.WISATAWAN]: '/wisatawan',
  [UserRole.BIRO]: '/biro',
};

const OTP_EXPIRES_MINUTES = 15;
const OTP_MAX_ATTEMPTS = 5;
// Permintaan OTP per akun dibatasi agar OTP tidak bisa dimintakan terus-menerus
const OTP_MAX_REQUESTS_PER_WINDOW = 3;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly userservice: UserService,
    private readonly jwtService: JwtService,
    private readonly bureausService: BureausService,
    private readonly refreshTokens: RefreshTokensService,
    private readonly loginLogs: LoginLogsService,
    private readonly mailService: MailService,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    @InjectRepository(PasswordResetToken)
    private readonly resetTokenRepository: Repository<PasswordResetToken>,
  ) {}

  // ===================== REGISTER =====================
  // Role ditentukan oleh endpoint yang dipanggil, BUKAN oleh input user.

  // Tab "Daftar sebagai Wisatawan"  -> POST /auth/register
  async register(registerdto: RegisterDto) {
    this.assertPasswordConfirmed(registerdto.password, registerdto.confirmPassword);

    const user = await this.userservice.create({
      name: registerdto.name,
      email: registerdto.email,
      phone: registerdto.phone,
      password: registerdto.password,
      role: UserRole.WISATAWAN,
    });

    return { message: 'Registrasi berhasil, silakan login', user };
  }

  // Tab "Daftar sebagai Biro"  -> POST /auth/register-bureau
  // Akun (users) dan profil Biro (bureaus) dibuat dalam SATU transaction:
  // jika salah satu gagal, keduanya dibatalkan (tidak ada akun Biro tanpa profil).
  async registerBureau(registerdto: RegisterBureauDto) {
    this.assertPasswordConfirmed(registerdto.password, registerdto.confirmPassword);

    return await this.dataSource.transaction(async (manager) => {
      const user = await this.userservice.create(
        {
          name: registerdto.name,
          email: registerdto.email,
          phone: registerdto.phone,
          password: registerdto.password,
          role: UserRole.BIRO,
        },
        manager,
      );

      await this.bureausService.createInitialProfile(
        {
          userId: user.id,
          companyName: registerdto.name,
          companyPhone: registerdto.phone,
        },
        manager,
      );

      return {
        message: 'Registrasi berhasil, silakan login lalu unggah dokumen verifikasi',
        user,
      };
    });
  }

  // ===================== LOGIN =====================
  async login(logindto: LoginDto, client: ClientMeta) {
    const email = logindto.email;
    const meta = { ipAddress: client.ip, userAgent: client.userAgent };

    // 1. Terlalu banyak gagal -> tahan sementara (PRD FR-A10)
    const failures = await this.loginLogs.countRecentFailures(email, LOGIN_LOCK_MINUTES);
    if (failures >= LOGIN_MAX_FAILURES) {
      await this.loginLogs.record({
        email,
        success: false,
        reason: LoginFailReason.LOCKED,
        ...meta,
      });
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.TOO_MANY_REQUESTS,
        `Terlalu banyak percobaan login. Coba lagi dalam ${LOGIN_LOCK_MINUTES} menit`,
      );
    }

    // 2. Cek email & password. Argon2 SELALU dijalankan (pakai hash umpan jika email tidak ada).
    const user = await this.userservice.findByEmailWithPassword(email);
    // Hash umpan (lihat getDummyHash) dipakai jika email tidak ada: waktu respons tetap sama
    const passwordMatch = await verifySecret(
      user?.passwordHash ?? (await getDummyHash()),
      logindto.password,
    );

    if (!user || !passwordMatch) {
      await this.loginLogs.record({
        userId: user?.id,
        email,
        role: user?.role,
        success: false,
        reason: user ? LoginFailReason.WRONG_PASSWORD : LoginFailReason.EMAIL_NOT_FOUND,
        ...meta,
      });
      // Pesan sengaja disamakan agar penyerang tidak tahu email mana yang terdaftar
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_CREDENTIALS,
        'Email atau password salah',
      );
    }

    // 3. Akun dinonaktifkan Admin
    if (!user.isActive) {
      await this.loginLogs.record({
        userId: user.id,
        email,
        role: user.role,
        success: false,
        reason: LoginFailReason.ACCOUNT_INACTIVE,
        ...meta,
      });
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.ACCOUNT_INACTIVE,
        'Akun Anda dinonaktifkan, hubungi admin',
      );
    }

    // 4. Berhasil
    await this.loginLogs.record({
      userId: user.id,
      email,
      role: user.role,
      success: true,
      ...meta,
    });

    return {
      message: 'Login berhasil',
      ...(await this.issueTokens(user)),
      // Client membaca ini untuk menentukan halaman beranda
      redirectTo: ROLE_HOME[user.role],
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        city: user.city,
        province: user.province,
      },
      // false -> UI menampilkan ajakan "Lengkapi Profil"
      profileComplete: this.isProfileComplete(user),
      // Hanya untuk BIRO (UNVERIFIED / PENDING / VERIFIED / REJECTED)
      verificationStatus:
        user.role === UserRole.BIRO
          ? (user.bureau?.verificationStatus ?? VerificationStatus.UNVERIFIED)
          : null,
    };
  }

  // Access token (pendek, default 15 menit) + refresh token (panjang, disimpan sebagai hash)
  private async issueTokens(user: Pick<User, 'id' | 'email' | 'role'>) {
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role };
    const refresh = await this.refreshTokens.issue(user.id);

    return {
      accessToken: await this.jwtService.signAsync(payload),
      refreshToken: refresh.token,
      tokenType: 'Bearer',
      expiresIn: this.config.get<string>('JWT_EXPIRES_IN') ?? '15m',
    };
  }

  // WISATAWAN: kota & provinsi sudah diisi. BIRO: alamat & kota perusahaan sudah diisi.
  private isProfileComplete(user: User): boolean {
    switch (user.role) {
      case UserRole.WISATAWAN:
        return !!user.city && !!user.province;
      case UserRole.BIRO:
        return !!user.bureau?.address && !!user.bureau?.city;
      default:
        return true;
    }
  }

  // ===================== REFRESH & LOGOUT =====================
  // Menukar refresh token dengan access token baru (+ refresh token baru, yang lama hangus)
  async refresh(dto: RefreshTokenDto) {
    const rotated = await this.refreshTokens.rotate(dto.refreshToken);

    const user = await this.userservice.findById(rotated.userId);
    if (!user || !user.isActive) {
      await this.refreshTokens.revokeAllForUser(rotated.userId);
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.REFRESH_TOKEN_INVALID,
        'Sesi berakhir, silakan login kembali',
      );
    }

    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role };

    return {
      message: 'Token berhasil diperbarui',
      accessToken: await this.jwtService.signAsync(payload),
      refreshToken: rotated.token,
      tokenType: 'Bearer',
      expiresIn: this.config.get<string>('JWT_EXPIRES_IN') ?? '15m',
    };
  }

  async logout(dto: RefreshTokenDto) {
    await this.refreshTokens.revoke(dto.refreshToken);
    return { message: 'Logout berhasil' };
  }

  // ===================== GANTI PASSWORD (sudah login) =====================
  async changePassword(userId: string, dto: ChangePasswordDto) {
    this.assertPasswordConfirmed(dto.newPassword, dto.confirmNewPassword, 'confirmNewPassword');

    const user = await this.userservice.findByIdWithPassword(userId);
    if (!user) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'User tidak ditemukan');
    }

    const oldMatch = await verifySecret(user.passwordHash, dto.oldPassword);
    if (!oldMatch) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Password lama salah',
        [{ field: 'oldPassword', message: 'Password lama salah' }],
      );
    }

    if (dto.oldPassword === dto.newPassword) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Password baru tidak boleh sama dengan password lama',
        [{ field: 'newPassword', message: 'Password baru tidak boleh sama dengan password lama' }],
      );
    }

    // Ganti password + cabut semua refresh token = SATU transaksi (perangkat lain ikut logout).
    // Kalau salah satu gagal, keduanya dibatalkan: tidak ada kondisi "password berubah tapi sesi lama masih hidup".
    await this.applyNewPassword(userId, dto.newPassword);

    return { message: 'Password berhasil diubah, silakan login kembali' };
  }

  // ===================== LUPA PASSWORD (OTP 6 digit) =====================
  async forgotPassword(forgotpassworddto: ForgotPasswordDto) {
    const user = await this.userservice.findByEmail(forgotpassworddto.email);

    // Respon selalu sama, baik email ada maupun tidak (anti-enumerasi email)
    const response: { message: string; devOtp?: string } = {
      message: `Jika email terdaftar, kode OTP berlaku ${OTP_EXPIRES_MINUTES} menit telah dikirim`,
    };

    if (!user || !user.isActive) {
      // Tetap menjalankan satu hash Argon2 agar waktu respons sama dengan email yang terdaftar
      // (jika tidak, respons yang jauh lebih cepat membocorkan bahwa email itu tidak ada).
      await hashSecret('tripzy-dummy-otp');
      return response;
    }

    // Batasi jumlah permintaan OTP per akun (diam-diam, respons tetap sama)
    const recentRequests = await this.resetTokenRepository.count({
      where: {
        userId: user.id,
        createdAt: MoreThan(new Date(Date.now() - OTP_EXPIRES_MINUTES * 60 * 1000)),
      },
    });
    if (recentRequests >= OTP_MAX_REQUESTS_PER_WINDOW) {
      return response;
    }

    const otp = randomInt(100000, 1000000).toString(); // 6 digit

    await this.resetTokenRepository.save(
      this.resetTokenRepository.create({
        userId: user.id,
        otpHash: await hashSecret(otp),
        expiresAt: new Date(Date.now() + OTP_EXPIRES_MINUTES * 60 * 1000),
      }),
    );

    // Kirim OTP lewat email. Sengaja TIDAK di-await: respons tetap cepat dan sama untuk email
    // terdaftar maupun tidak (jika menunggu SMTP, waktu respons membocorkan email mana yang ada).
    // MailService tidak pernah melempar error, kegagalan kirim hanya masuk log.
    void this.mailService.sendResetOtp({
      to: user.email,
      name: user.name,
      otp,
      expiresMinutes: OTP_EXPIRES_MINUTES,
    });

    // OTP TIDAK BOLEH tampil di log/response selain saat development (memudahkan tes tanpa SMTP).
    if (this.config.get<string>('NODE_ENV') === 'development') {
      this.logger.debug(`OTP reset password untuk ${user.email}: ${otp}`);
      response.devOtp = otp;
    }

    return response;
  }

  async resetPassword(resetpassworddto: ResetPasswordDto) {
    this.assertPasswordConfirmed(
      resetpassworddto.newPassword,
      resetpassworddto.confirmNewPassword,
      'confirmNewPassword',
    );

    const invalidOtp = this.otpInvalid();

    const user = await this.userservice.findByEmail(resetpassworddto.email);
    if (!user || !user.isActive) {
      throw invalidOtp;
    }

    // Ambil OTP terbaru yang belum dipakai
    const record = await this.resetTokenRepository.findOne({
      where: { userId: user.id, usedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });

    if (!record || record.expiresAt < new Date()) {
      throw invalidOtp;
    }

    // Increment attempts secara ATOMIK di PostgreSQL SEBELUM verifikasi Argon2.
    // Jika 20 request paralel masuk bersamaan, PostgreSQL menjamin maksimal 5 yang bisa lolos.
    const claimed = await this.resetTokenRepository
      .createQueryBuilder()
      .update(PasswordResetToken)
      .set({ attempts: () => 'attempts + 1' })
      .where('id = :id AND used_at IS NULL AND expires_at > NOW() AND attempts < :max', {
        id: record.id,
        max: OTP_MAX_ATTEMPTS,
      })
      .execute();

    if (!claimed.affected) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.OTP_TOO_MANY_ATTEMPTS,
        'Terlalu banyak percobaan, silakan minta OTP baru',
      );
    }

    const otpMatch = await verifySecret(record.otpHash, resetpassworddto.otp);
    if (!otpMatch) {
      throw invalidOtp;
    }

    await this.applyNewPassword(user.id, resetpassworddto.newPassword, record.id);
    return { message: 'Password berhasil direset' };
  }

  private otpInvalid(): AppException {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.OTP_INVALID,
      'OTP tidak valid atau sudah kedaluwarsa',
    );
  }

  // Menyimpan password baru secara atomik (ACID: semua berhasil atau semua dibatalkan).
  // Hash Argon2 (lambat, memakai CPU) dihitung SEBELUM transaksi dimulai supaya kunci baris
  // tidak ditahan lama. resetTokenId diisi hanya pada alur lupa password.
  private async applyNewPassword(
    userId: string,
    newPassword: string,
    resetTokenId?: string,
  ): Promise<void> {
    const passwordHash = await hashSecret(newPassword);

    await this.dataSource.transaction(async (manager) => {
      if (resetTokenId) {
        const record = await manager
          .getRepository(PasswordResetToken)
          .findOne({ where: { id: resetTokenId }, lock: { mode: 'pessimistic_write' } });
        // Sudah dipakai permintaan lain yang lebih dulu masuk -> OTP dianggap tidak valid
        if (!record || record.usedAt) throw this.otpInvalid();

        record.usedAt = new Date();
        await manager.getRepository(PasswordResetToken).save(record);
      }

      await manager.getRepository(User).update({ id: userId }, { passwordHash });
      await manager
        .getRepository(RefreshToken)
        .update({ userId, revoked: false }, { revoked: true });
    });
  }

  private assertPasswordConfirmed(
    password: string,
    confirmation: string,
    field = 'confirmPassword',
  ) {
    if (password !== confirmation) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Password dan confirm password tidak sama',
        [{ field, message: 'Password dan confirm password tidak sama' }],
      );
    }
  }
}
