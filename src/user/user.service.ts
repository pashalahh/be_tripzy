import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, FindOptionsWhere, ILike, QueryFailedError, Repository } from 'typeorm';
import bcrypt from 'bcrypt';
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
import { BCRYPT_ROUNDS } from '../common/constants/security.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';

// User tanpa passwordHash (aman dikirim ke client)
export type SafeUser = Omit<User, 'passwordHash'>;

// Kode error PostgreSQL untuk pelanggaran kolom UNIQUE
const PG_UNIQUE_VIOLATION = '23505';

@Injectable()
export class UserService {
  // Fungsi untuk akses ke database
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

  // Fungsi untuk menyimpan user baru
  // manager (opsional) dipakai jika create dipanggil di dalam transaction
  async create(createUserDto: CreateUserDto, manager?: EntityManager): Promise<SafeUser> {
    const repo = manager ? manager.getRepository(User) : this.userRepository;

    const existing = await this.findByEmail(createUserDto.email);
    if (existing) {
      throw this.emailTaken();
    }

    const newUser = repo.create({
      name: createUserDto.name,
      email: createUserDto.email,
      phone: createUserDto.phone,
      passwordHash: await bcrypt.hash(createUserDto.password, BCRYPT_ROUNDS),
      role: createUserDto.role ?? UserRole.WISATAWAN,
    });

    try {
      const saved = await repo.save(newUser);
      return this.removePassword(saved);
    } catch (error) {
      // Dua orang mendaftar dengan email sama di detik yang sama, atau email milik akun
      // yang sudah di-soft-delete: yang menolak adalah database (UNIQUE), bukan pengecekan di atas.
      if (this.isUniqueViolation(error)) {
        throw this.emailTaken();
      }
      throw error;
    }
  }

  // Fungsi findOne (pencarian berdasarkan id)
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

  // Versi yang tidak melempar error (dipakai AuthService saat refresh token)
  async findById(id: string): Promise<User | null> {
    return await this.userRepository.findOneBy({ id });
  }

  // Ambil user + passwordHash (select:false) untuk verifikasi password lama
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

    // Jika email diganti, pastikan belum dipakai orang lain
    if (updateUserDto.email && updateUserDto.email !== user.email) {
      const existing = await this.findByEmail(updateUserDto.email);
      if (existing) {
        throw this.emailTaken();
      }
    }

    // password dipisah karena harus di-hash dulu, sisanya langsung digabung
    const { password, ...rest } = updateUserDto;
    this.userRepository.merge(user, rest);

    if (password) {
      user.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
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

    // Password berubah atau akun diblokir -> semua sesi (refresh token) langsung dicabut,
    // jadi akun yang diblokir tidak bisa memperpanjang login.
    if (password || updateUserDto.isActive === false) {
      await this.refreshTokens.revokeAllForUser(id);
    }

    return this.removePassword(saved);
  }

  // Fungsi melengkapi profil sendiri (nama, HP, kota, provinsi)
  async updateProfile(id: string, updateProfileDto: UpdateProfileDto): Promise<User> {
    const user = await this.findOne(id);

    this.userRepository.merge(user, updateProfileDto);

    return await this.userRepository.save(user);
  }

  // Fungsi delete (soft delete -> isi kolom deleted_at, data tidak hilang)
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

    await this.findOne(id);
    await this.userRepository.softDelete(id);
    await this.refreshTokens.revokeAllForUser(id);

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

    const passwordMatch = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatch) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Password salah',
        [{ field: 'password', message: 'Password salah' }],
      );
    }

    // TODO (setelah modul Booking/Trip ada, BR-12): tolak dengan 409 jika masih ada
    // booking aktif (wisatawan) atau trip yang masih berjalan (biro).

    // User dan profil Biro dihapus bersamaan (satu transaction): keduanya sukses atau keduanya batal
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

  // Fungsi cari email
  async findByEmail(email: string): Promise<User | null> {
    return await this.userRepository.findOneBy({ email });
  }

  // Khusus login: ambil user + passwordHash (karena select:false) + data biro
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
}
