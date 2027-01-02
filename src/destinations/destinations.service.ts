import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Not, Repository } from 'typeorm';
import { Destination } from './entities/destination.entity.js';
import { CreateDestinationDto } from './dto/create-destination.dto.js';
import { UpdateDestinationDto } from './dto/update-destination.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import {
  CACHE_NOT_FOUND,
  safeCacheDel,
  safeCacheGet,
  safeCacheSet,
  ttlWithJitter,
} from '../common/utils/cache.util.js';

const DEST_ALL_KEY = 'tripzy:destinations:all';
const destProvKey = (prov: string) => `tripzy:destinations:prov:${prov.toLowerCase()}`;
const destDetailKey = (id: string) => `tripzy:destinations:detail:${id}`;
const DEST_TTL_MS = 300_000; // 5 menit
const NOT_FOUND_TTL_MS = 30_000; // 30 detik (anti Cache Penetration)

@Injectable()
export class DestinationsService {
  constructor(
    @InjectRepository(Destination)
    private readonly destinationRepository: Repository<Destination>,
    @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
  ) {}

  // Mengambil daftar destinasi aktif (Cache-Aside Redis), opsional difilter provinsi
  async findAll(province?: string): Promise<Destination[]> {
    const cleanProvince = province?.trim();
    const cacheKey = cleanProvince ? destProvKey(cleanProvince) : DEST_ALL_KEY;

    const cached = await safeCacheGet<Destination[]>(this.cacheManager, cacheKey);
    if (cached) return cached;

    const destinations = await this.destinationRepository.find({
      where: cleanProvince ? { province: ILike(escapeLike(cleanProvince)) } : {},
      order: { name: 'ASC' },
    });

    await safeCacheSet(this.cacheManager, cacheKey, destinations, ttlWithJitter(DEST_TTL_MS));
    return destinations;
  }

  // Menyimpan destinasi baru lalu menghapus cache daftar & provinsi terkait (Active Invalidation)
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
      const saved = await this.destinationRepository.save(newDestination);
      await this.invalidateCaches(saved.id, saved.province);
      return saved;
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Mengambil detail satu destinasi (Cache-Aside + sentinel __NOT_FOUND__ anti Cache Penetration)
  async findOne(id: string): Promise<Destination> {
    const cacheKey = destDetailKey(id);
    const cached = await safeCacheGet<Destination | string>(this.cacheManager, cacheKey);

    if (cached === CACHE_NOT_FOUND) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Destinasi tidak ditemukan');
    }
    if (cached) return cached as Destination;

    const destination = await this.destinationRepository.findOneBy({ id });
    if (!destination) {
      await safeCacheSet(this.cacheManager, cacheKey, CACHE_NOT_FOUND, NOT_FOUND_TTL_MS);
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Destinasi tidak ditemukan');
    }

    await safeCacheSet(this.cacheManager, cacheKey, destination, ttlWithJitter(DEST_TTL_MS));
    return destination;
  }

  // Memperbarui data destinasi lalu menghapus cache lama (termasuk provinsi lama & baru)
  async updateData(id: string, updateDestinationDto: UpdateDestinationDto): Promise<Destination> {
    const destination = await this.findOne(id);
    const oldProvince = destination.province;

    if (updateDestinationDto.name !== undefined) {
      await this.pastikanNamaBelumDipakai(updateDestinationDto.name, id);
    }
    if (updateDestinationDto.lensClassName) {
      await this.pastikanLensClassBelumDipakai(updateDestinationDto.lensClassName, id);
    }

    const updatedDestination = this.destinationRepository.merge(destination, updateDestinationDto);

    try {
      const saved = await this.destinationRepository.save(updatedDestination);
      await this.invalidateCaches(id, oldProvince, saved.province);
      return saved;
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Melakukan soft-delete destinasi setelah cek relasi trip, lalu hapus cache terkait
  async hapusData(id: string): Promise<{ message: string; deletedId: string }> {
    const destination = await this.findOne(id);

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
    await this.invalidateCaches(id, destination.province);

    return {
      message: 'Destinasi berhasil dihapus',
      deletedId: id,
    };
  }

  // Menghapus cache daftar, detail, dan filter provinsi terkait di Redis
  private async invalidateCaches(id: string, ...provinces: Array<string | undefined>): Promise<void> {
    const keys = new Set<string>([DEST_ALL_KEY, destDetailKey(id)]);
    for (const prov of provinces) {
      const clean = prov?.trim();
      if (clean) keys.add(destProvKey(clean));
    }
    await safeCacheDel(this.cacheManager, ...keys);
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
