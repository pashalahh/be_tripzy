import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { Bureau } from './entities/bureau.entity.js';
import { UpdateBureauDto } from './dto/update-bureau.dto.js';
import { VerificationStatus } from './enums/verification-status.enum.js';

// Data yang WAJIB ada jika profil dibuat lewat PATCH (khusus akun Biro lama yang
// mendaftar sebelum profil dibuat otomatis saat register).
const REQUIRED_ON_CREATE = ['companyName', 'companyPhone'] as const;

export interface InitialBureauProfile {
  userId: string;
  companyName: string;
  companyPhone: string;
}

@Injectable()
export class BureausService {
  constructor(
    @InjectRepository(Bureau)
    private readonly bureauRepository: Repository<Bureau>,
  ) {}

  // Dipanggil saat Biro mendaftar (di dalam transaction yang sama dengan pembuatan akun):
  // nama perusahaan = users.name, no perusahaan = users.phone (PRD FR-A02).
  async createInitialProfile(
    data: InitialBureauProfile,
    manager?: EntityManager,
  ): Promise<Bureau> {
    const repo = manager ? manager.getRepository(Bureau) : this.bureauRepository;

    return await repo.save(
      repo.create({ ...data, verificationStatus: VerificationStatus.UNVERIFIED }),
    );
  }

  // Menampilkan profil biro milik user yang login
  async findMyProfile(userId: string) {
    const bureau = await this.bureauRepository.findOneBy({ userId });

    // Akun Biro lama yang belum punya profil -> arahkan UI ke form "Lengkapi Profil"
    if (!bureau) {
      return {
        profileComplete: false,
        verificationStatus: VerificationStatus.UNVERIFIED,
      };
    }

    // Profil dianggap lengkap jika alamat dan kota sudah diisi
    return { profileComplete: !!bureau.address && !!bureau.city, ...bureau };
  }

  // Mengubah profil perusahaan (atau membuatnya untuk akun Biro lama)
  async saveMyProfile(userId: string, updateBureauDto: UpdateBureauDto): Promise<Bureau> {
    const existing = await this.bureauRepository.findOneBy({ userId });

    // Sudah punya profil -> ubah sebagian
    if (existing) {
      const updated = this.bureauRepository.merge(existing, updateBureauDto);
      return await this.bureauRepository.save(updated);
    }

    // Belum punya profil -> buat baru, pastikan data wajib lengkap
    const missing = REQUIRED_ON_CREATE.filter((field) => !updateBureauDto[field]);
    if (missing.length > 0) {
      throw new BadRequestException(
        `Lengkapi data perusahaan terlebih dahulu: ${missing.join(', ')}`,
      );
    }

    const newBureau = this.bureauRepository.create({
      ...updateBureauDto,
      userId,
      verificationStatus: VerificationStatus.UNVERIFIED,
    });

    return await this.bureauRepository.save(newBureau);
  }

  async findByUserId(userId: string): Promise<Bureau | null> {
    return await this.bureauRepository.findOneBy({ userId });
  }
}
