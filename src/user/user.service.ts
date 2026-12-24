import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, FindOptionsWhere, ILike, QueryFailedError, Repository } from 'typeorm';
import { User } from './entities/user.entity.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UserQueryDto } from './dto/user-query.dto.js';
import { UserAvatarService } from './avatar.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { UserRole } from './enums/user-role.enum.js';
import { RefreshTokensService } from '../refresh-tokens/refresh-tokens.service.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { hashSecret, verifySecret } from '../common/security/password-hash.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';

// User tanpa passwordHash (aman dikirim ke client)
export type SafeUser = Omit<User, 'passwordHash'>;

// Kode error PostgreSQL untuk pelanggaran kolom UNIQUE
const PG_UNIQUE_VIOLATION = '23505';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly refreshTokens: RefreshTokensService,
    private readonly avatarService: UserAvatarService,
  ) {}

  // Daftar user (Admin): paginasi + filter role + cari nama/email
  async findAll(query: UserQueryDto) {
    const base: FindOptionsWhere<User> = query.role ? { role: query.role } : {};
    const pattern = query.search ? ILike(`%${escapeLike(query.search)}%`) : null;
    const where = pattern
      ? [
          { ...base, name: pattern },
          { ...base, email: pattern },
        ]
      : base;

    const [items, total] = await this.userRepository.findAndCount({
      where,
      relations: { bureau: true },
      order: { createdAt: 'DESC' },
      ...toSkipTake(query),
    });

    return paginate(items, total, query.page, query.limit);
  }

  // Dipanggil oleh UserController (POST /users) oleh Admin
  async createByAdmin(createUserDto: CreateUserDto): Promise<SafeUser> {
    if (createUserDto.role === UserRole.BIRO) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Akun Biro wajib didaftarkan melalui /auth/register-bureau agar profil Biro terbuat lengkap',
        [{ field: 'role', message: 'Gunakan /auth/register-bureau untuk mendaftarkan Biro' }],
      );
    }
    return this.create(createUserDto);
  }

  // Fungsi untuk menyimpan user baru (dipakai register, register-bureau, seeder, dan createByAdmin)
  async create(createUserDto: CreateUserDto, manager?: EntityManager): Promise<SafeUser> {
    const repo = manager ? manager.getRepository(User) : this.userRepository;

    const existing = await repo.findOneBy({ email: createUserDto.email });
    if (existing) {
      throw this.emailTaken();
    }

    const newUser = repo.create({
      name: createUserDto.name,
      email: createUserDto.email,
      phone: createUserDto.phone,
      passwordHash: await hashSecret(createUserDto.password),
      role: createUserDto.role ?? UserRole.WISATAWAN,
    });

    try {
      const saved = await repo.save(newUser);
      return this.removePassword(saved);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw this.emailTaken();
      }
      throw error;
    }
  }

  async findOne(id: string): Promise<User> {
    const user = await this.userRepository.findOne({
      where: { id },
      relations: { bureau: true },
    });

    if (!user) {
      throw new NotFoundException(`User dengan id ${id} tidak ditemukan`);
    }
    return user;
  }

  async findById(id: string): Promise<User | null> {
    return await this.userRepository.findOneBy({ id });
  }

  async findByIdWithPassword(id: string): Promise<User | null> {
    return await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id })
      .getOne();
  }

  // Fungsi update. actorId = Admin yang melakukan perubahan (untuk mencegah blokir diri sendiri).
  async update(id: string, updateUserDto: UpdateUserDto, actorId?: string): Promise<SafeUser> {
    if (actorId && actorId === id && updateUserDto.isActive === false) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Anda tidak dapat menonaktifkan akun Anda sendiri',
      );
    }

    const user = await this.findOne(id);

    // 1. Cegah menonaktifkan Admin aktif terakhir
    if (updateUserDto.isActive === false && user.isActive) {
      await this.assertNotLastActiveAdmin(user);
    }

    // 2. Jika email diganti, pastikan belum dipakai orang lain (dikembalikan lagi)
    if (updateUserDto.email && updateUserDto.email !== user.email) {
      const existing = await this.findByEmail(updateUserDto.email);
      if (existing) {
        throw this.emailTaken();
      }
    }

    const { password, ...rest } = updateUserDto;
    this.userRepository.merge(user, rest);

    if (password) {
      user.passwordHash = await hashSecret(password);
    }

    let saved: User;
    try {
      saved = await this.userRepository.save(user);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw this.emailTaken();
      }
      throw error;
    }

    if (password || updateUserDto.isActive === false) {
      await this.refreshTokens.revokeAllForUser(id);
    }

    return this.removePassword(saved);
  }

  async updateProfile(id: string, updateProfileDto: UpdateProfileDto): Promise<User> {
    const user = await this.findOne(id);
    this.userRepository.merge(user, updateProfileDto);
    return await this.userRepository.save(user);
  }

  // Fungsi hapus user (Admin)
  async delete(
    id: string,
    actorId?: string,
  ): Promise<{ message: string; deletedId: string }> {
    if (actorId && actorId === id) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Anda tidak dapat menghapus akun Anda sendiri',
      );
    }

    const user = await this.findOne(id);
    await this.assertNotLastActiveAdmin(user);

    await this.userRepository.manager.transaction(async (manager) => {
      await manager.softDelete(User, { id });
      if (user.role === UserRole.BIRO) {
        await manager.softDelete(Bureau, { userId: id });
      }
    });

    await this.refreshTokens.revokeAllForUser(id);
    await this.avatarService.removeFileQuietly(user.avatarPath);

    return {
      message: `User dengan id ${id} berhasil dihapus`,
      deletedId: id,
    };
  }

  // Hapus akun SENDIRI (FR-A12). Wajib memasukkan password. Data tidak hilang (soft delete).
  async deleteOwnAccount(userId: string, password: string): Promise<{ message: string }> {
    const user = await this.findByIdWithPassword(userId);
    if (!user) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'User tidak ditemukan');
    }

    // Akun Admin dikelola Admin lain lewat DELETE /users/:id
    if (user.role === UserRole.ADMIN) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.FORBIDDEN,
        'Akun Admin tidak dapat dihapus sendiri',
      );
    }

    // 1. WAJIB verifikasi password DULU sebelum mengecek data transaksi/trip
    const passwordMatch = await verifySecret(user.passwordHash, password);
    if (!passwordMatch) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Password salah',
        [{ field: 'password', message: 'Password salah' }],
      );
    }

    // 2. BR-12: Tolak hapus akun jika masih ada transaksi / perjalanan aktif
    if (user.role === UserRole.WISATAWAN) {
      const activeBookings: { exists: boolean }[] = await this.userRepository.manager.query(
        `SELECT EXISTS (
           SELECT 1
             FROM bookings b
             JOIN trips t ON t.id = b.trip_id
            WHERE b.user_id = $1
              AND b.deleted_at IS NULL
              AND (
                (b.status = 'PENDING_PAYMENT' AND b.expires_at > NOW())
                OR (b.status = 'PAID' AND t.status NOT IN ('COMPLETED', 'CANCELLED'))
                OR b.refund_status = 'PENDING'
              )
         ) AS exists`,
        [userId],
      );
      if (activeBookings[0]?.exists) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          'Akun tidak dapat dihapus karena masih ada pesanan aktif atau refund yang sedang diproses',
        );
      }
    }

    if (user.role === UserRole.BIRO) {
      const activeTrips: { exists: boolean }[] = await this.userRepository.manager.query(
        `SELECT EXISTS (
           SELECT 1
             FROM trips t
             JOIN bureaus br ON br.id = t.bureau_id
            WHERE br.user_id = $1
              AND t.deleted_at IS NULL
              AND t.status IN ('PUBLISHED', 'CLOSED')
         ) AS exists`,
        [userId],
      );
      if (activeTrips[0]?.exists) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.CONFLICT,
          'Akun Biro tidak dapat dihapus karena masih ada trip yang sedang tayang atau berjalan',
        );
      }
    }

    // 3. User dan profil Biro dihapus bersamaan dalam satu transaction
    await this.userRepository.manager.transaction(async (manager) => {
      await manager.softDelete(User, { id: userId });
      if (user.role === UserRole.BIRO) {
        await manager.softDelete(Bureau, { userId });
      }
    });

    await this.refreshTokens.revokeAllForUser(userId);
    await this.avatarService.removeFileQuietly(user.avatarPath);

    return { message: 'Akun Anda berhasil dihapus' };
  }

  async findByEmail(email: string): Promise<User | null> {
    return await this.userRepository.findOneBy({ email });
  }

  async findByEmailWithPassword(email: string): Promise<User | null> {
    return await this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .leftJoinAndSelect('user.bureau', 'bureau')
      .where('user.email = :email', { email })
      .getOne();
  }

  private emailTaken(): AppException {
    return new AppException(HttpStatus.CONFLICT, ErrorCode.EMAIL_TAKEN, 'Email sudah digunakan');
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string } | undefined)?.code === PG_UNIQUE_VIOLATION
    );
  }

  private removePassword(user: User): SafeUser {
    const { passwordHash, ...safe } = user;
    void passwordHash;
    return safe;
  }

  private async assertNotLastActiveAdmin(targetUser: User): Promise<void> {
    if (targetUser.role !== UserRole.ADMIN) return;

    const activeAdmins = await this.userRepository.count({
      where: { role: UserRole.ADMIN, isActive: true },
    });
    if (activeAdmins <= 1) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Admin aktif terakhir tidak dapat dinonaktifkan atau dihapus',
      );
    }
  }
}