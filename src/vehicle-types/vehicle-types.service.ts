import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Not, Repository } from 'typeorm';
import { VehicleType } from './entities/vehicle-type.entity.js';
import { CreateVehicleTypeDto } from './dto/create-vehicle-type.dto.js';
import { UpdateVehicleTypeDto } from './dto/update-vehicle-type.dto.js';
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

const VEHICLE_ALL_KEY = 'tripzy:vehicle-types:all';
const vehicleDetailKey = (id: string) => `tripzy:vehicle-types:detail:${id}`;
const VEHICLE_TTL_MS = 300_000; // 5 menit
const NOT_FOUND_TTL_MS = 30_000; // 30 detik

@Injectable()
export class VehicleTypesService {
  constructor(
    @InjectRepository(VehicleType)
    private readonly vehicleTypeRepository: Repository<VehicleType>,
    @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
  ) {}

  // Mengambil daftar tipe kendaraan aktif secara alfabetis (Cache-Aside Redis)
  async findAll(): Promise<VehicleType[]> {
    const cached = await safeCacheGet<VehicleType[]>(this.cacheManager, VEHICLE_ALL_KEY);
    if (cached) return cached;

    const vehicles = await this.vehicleTypeRepository.find({
      order: { name: 'ASC' },
    });

    await safeCacheSet(this.cacheManager, VEHICLE_ALL_KEY, vehicles, ttlWithJitter(VEHICLE_TTL_MS));
    return vehicles;
  }

  // Menyimpan tipe kendaraan baru lalu menghapus cache daftar (Active Invalidation)
  async simpanData(createVehicleTypeDto: CreateVehicleTypeDto): Promise<VehicleType> {
    await this.pastikanNamaBelumDipakai(createVehicleTypeDto.name);

    const newVehicleType = this.vehicleTypeRepository.create(createVehicleTypeDto);

    try {
      const saved = await this.vehicleTypeRepository.save(newVehicleType);
      await safeCacheDel(this.cacheManager, VEHICLE_ALL_KEY, vehicleDetailKey(saved.id));
      return saved;
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Mengambil detail satu tipe kendaraan (Cache-Aside + anti Cache Penetration)
  async findOne(id: string): Promise<VehicleType> {
    const cacheKey = vehicleDetailKey(id);
    const cached = await safeCacheGet<VehicleType | string>(this.cacheManager, cacheKey);

    if (cached === CACHE_NOT_FOUND) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Tipe kendaraan tidak ditemukan');
    }
    if (cached) return cached as VehicleType;

    const vehicleType = await this.vehicleTypeRepository.findOneBy({ id });
    if (!vehicleType) {
      await safeCacheSet(this.cacheManager, cacheKey, CACHE_NOT_FOUND, NOT_FOUND_TTL_MS);
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Tipe kendaraan tidak ditemukan');
    }

    await safeCacheSet(this.cacheManager, cacheKey, vehicleType, ttlWithJitter(VEHICLE_TTL_MS));
    return vehicleType;
  }

  // Memperbarui tipe kendaraan lalu menghapus cache daftar dan cache detail
  async updateData(id: string, updateVehicleTypeDto: UpdateVehicleTypeDto): Promise<VehicleType> {
    const vehicleType = await this.findOne(id);

    if (updateVehicleTypeDto.name !== undefined) {
      await this.pastikanNamaBelumDipakai(updateVehicleTypeDto.name, id);
    }

    const updatedVehicleType = this.vehicleTypeRepository.merge(vehicleType, updateVehicleTypeDto);

    try {
      const saved = await this.vehicleTypeRepository.save(updatedVehicleType);
      await safeCacheDel(this.cacheManager, VEHICLE_ALL_KEY, vehicleDetailKey(id));
      return saved;
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Melakukan soft-delete tipe kendaraan setelah cek relasi trip, lalu hapus cache terkait
  async hapusData(id: string): Promise<{ message: string; deletedId: string }> {
    await this.findOne(id);

    const used: { exists: boolean }[] = await this.vehicleTypeRepository.manager.query(
      `SELECT EXISTS (
         SELECT 1 FROM trips
          WHERE vehicle_type_id = $1 AND deleted_at IS NULL
       ) AS exists`,
      [id],
    );
    if (used[0]?.exists) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Tipe kendaraan masih digunakan oleh trip aktif dan tidak dapat dihapus',
      );
    }

    await this.vehicleTypeRepository.softDelete(id);
    await safeCacheDel(this.cacheManager, VEHICLE_ALL_KEY, vehicleDetailKey(id));

    return {
      message: 'Tipe kendaraan berhasil dihapus',
      deletedId: id,
    };
  }

  // Memeriksa keunikan nama tipe kendaraan (case-insensitive), termasuk baris yang sudah di-soft-delete
  private async pastikanNamaBelumDipakai(name: string, ignoreId?: string) {
    const exists = await this.vehicleTypeRepository.findOne({
      where: ignoreId
        ? { name: ILike(escapeLike(name)), id: Not(ignoreId) }
        : { name: ILike(escapeLike(name)) },
      withDeleted: true,
    });

    if (exists) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        `Tipe kendaraan "${name}" sudah ada`,
      );
    }
  }
}
