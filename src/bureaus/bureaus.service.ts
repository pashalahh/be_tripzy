import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { Bureau } from './entities/bureau.entity.js';
import { UpdateBureauDto } from './dto/update-bureau.dto.js';
import { VerificationStatus } from './enums/verification-status.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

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

  async createInitialProfile(
    data: InitialBureauProfile,
    manager?: EntityManager,
  ): Promise<Bureau> {
    const repo = manager ? manager.getRepository(Bureau) : this.bureauRepository;

    return await repo.save(
      repo.create({ ...data, verificationStatus: VerificationStatus.UNVERIFIED }),
    );
  }

  async findMyProfile(userId: string) {
    const bureau = await this.bureauRepository.findOneBy({ userId });

    if (!bureau) {
      return {
        profileComplete: false,
        verificationStatus: VerificationStatus.UNVERIFIED,
      };
    }

    return {
      profileComplete: !!bureau.address?.trim() && !!bureau.city?.trim(),
      ...bureau,
    };
  }

  async saveMyProfile(userId: string, updateBureauDto: UpdateBureauDto): Promise<Bureau> {
    const existing = await this.bureauRepository.findOneBy({ userId });

    if (existing) {
      const updated = this.bureauRepository.merge(existing, updateBureauDto);
      return await this.bureauRepository.save(updated);
    }

    const missing = REQUIRED_ON_CREATE.filter((field) => !updateBureauDto[field]);
    if (missing.length > 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        `Lengkapi data perusahaan terlebih dahulu: ${missing.join(', ')}`,
        missing.map((field) => ({ field, message: `${field} wajib diisi` })),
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