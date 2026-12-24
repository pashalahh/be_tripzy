import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Not, Repository } from 'typeorm';
import { Destination } from './entities/destination.entity.js';
import { CreateDestinationDto } from './dto/create-destination.dto.js';
import { UpdateDestinationDto } from './dto/update-destination.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';

@Injectable()
export class DestinationsService {
  constructor(
    @InjectRepository(Destination)
    private readonly destinationRepository: Repository<Destination>,
  ) {}

  // Mengambil daftar destinasi aktif, opsional difilter berdasarkan nama provinsi (case-insensitive)
  async findAll(province?: string): Promise<Destination[]> {
    const cleanProvince = province?.trim();
    return await this.destinationRepository.find({
      where: cleanProvince ? { province: ILike(escapeLike(cleanProvince)) } : {},
      order: { name: 'ASC' },
    });
  }

  // Menyimpan destinasi baru setelah memvalidasi keunikan nama dan lensClassName
  async simpanData(createDestinationDto: CreateDestinationDto): Promise<Destination> {
    await this.pastikanNamaBelumDipakai(createDestinationDto.name);
    if (createDestinationDto.lensClassName) {
      await this.pastikanLensClassBelumDipakai(createDestinationDto.lensClassName);
    }

    const newDestination = this.destinationRepository.create({
      ...createDestinationDto,
      city: createDestinationDto.city ?? null,
      weatherStationCity: createDestinationDto.weatherStationCity ?? null,
      lensClassName: createDestinationDto.lensClassName ?? null,
    });

    try {
      return await this.destinationRepository.save(newDestination);
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Mengambil satu destinasi berdasarkan UUID; melempar 404 jika tidak ditemukan
  async findOne(id: string): Promise<Destination> {
    const destination = await this.destinationRepository.findOneBy({ id });

    if (!destination) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Destinasi tidak ditemukan');
    }

    return destination;
  }

  // Memperbarui data destinasi dan memvalidasi ulang keunikan nama/lensClassName bila diubah
  async updateData(id: string, updateDestinationDto: UpdateDestinationDto): Promise<Destination> {
    const destination = await this.findOne(id);

    if (updateDestinationDto.name !== undefined) {
      await this.pastikanNamaBelumDipakai(updateDestinationDto.name, id);
    }
    if (updateDestinationDto.lensClassName) {
      await this.pastikanLensClassBelumDipakai(updateDestinationDto.lensClassName, id);
    }

    const updatedDestination = this.destinationRepository.merge(destination, updateDestinationDto);

    try {
      return await this.destinationRepository.save(updatedDestination);
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Melakukan soft-delete destinasi setelah memastikan tidak masih dipakai oleh trip aktif
  async hapusData(id: string): Promise<{ message: string; deletedId: string }> {
    await this.findOne(id);

    const used: { exists: boolean }[] = await this.destinationRepository.manager.query(
      `SELECT EXISTS (
         SELECT 1 FROM trips
          WHERE destination_id = $1 AND deleted_at IS NULL
       ) AS exists`,
      [id],
    );
    if (used[0]?.exists) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Destinasi masih digunakan oleh trip aktif dan tidak dapat dihapus',
      );
    }

    await this.destinationRepository.softDelete(id);

    return {
      message: 'Destinasi berhasil dihapus',
      deletedId: id,
    };
  }

  // Memeriksa keunikan nama destinasi (case-insensitive), termasuk data yang sudah di-soft-delete
  private async pastikanNamaBelumDipakai(name: string, ignoreId?: string) {
    const exists = await this.destinationRepository.findOne({
      where: ignoreId
        ? { name: ILike(escapeLike(name)), id: Not(ignoreId) }
        : { name: ILike(escapeLike(name)) },
      withDeleted: true,
    });

    if (exists) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, `Destinasi "${name}" sudah ada`);
    }
  }

  // Memeriksa keunikan lensClassName agar constraint UNIQUE DB tidak memicu error 500
  private async pastikanLensClassBelumDipakai(lensClassName: string, ignoreId?: string) {
    const exists = await this.destinationRepository.findOne({
      where: ignoreId
        ? { lensClassName: ILike(escapeLike(lensClassName)), id: Not(ignoreId) }
        : { lensClassName: ILike(escapeLike(lensClassName)) },
      withDeleted: true,
    });

    if (exists) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        `lensClassName "${lensClassName}" sudah digunakan destinasi lain`,
      );
    }
  }
}