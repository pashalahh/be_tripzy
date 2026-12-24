import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Not, Repository } from 'typeorm';
import { VehicleType } from './entities/vehicle-type.entity.js';
import { CreateVehicleTypeDto } from './dto/create-vehicle-type.dto.js';
import { UpdateVehicleTypeDto } from './dto/update-vehicle-type.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';

@Injectable()
export class VehicleTypesService {
  constructor(
    @InjectRepository(VehicleType)
    private readonly vehicleTypeRepository: Repository<VehicleType>,
  ) {}

  // Mengambil daftar tipe kendaraan aktif secara alfabetis untuk dropdown
  async findAll(): Promise<VehicleType[]> {
    return await this.vehicleTypeRepository.find({
      order: { name: 'ASC' },
    });
  }

  // Menyimpan tipe kendaraan baru setelah memastikan namanya unik
  async simpanData(createVehicleTypeDto: CreateVehicleTypeDto): Promise<VehicleType> {
    await this.pastikanNamaBelumDipakai(createVehicleTypeDto.name);

    const newVehicleType = this.vehicleTypeRepository.create(createVehicleTypeDto);

    try {
      return await this.vehicleTypeRepository.save(newVehicleType);
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Mengambil detail satu tipe kendaraan berdasarkan UUID; melempar 404 jika tidak ditemukan
  async findOne(id: string): Promise<VehicleType> {
    const vehicleType = await this.vehicleTypeRepository.findOneBy({ id });

    if (!vehicleType) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Tipe kendaraan tidak ditemukan');
    }

    return vehicleType;
  }

  // Memperbarui data tipe kendaraan dan memeriksa ulang keunikan nama bila diubah
  async updateData(id: string, updateVehicleTypeDto: UpdateVehicleTypeDto): Promise<VehicleType> {
    const vehicleType = await this.findOne(id);

    if (updateVehicleTypeDto.name !== undefined) {
      await this.pastikanNamaBelumDipakai(updateVehicleTypeDto.name, id);
    }

    const updatedVehicleType = this.vehicleTypeRepository.merge(vehicleType, updateVehicleTypeDto);

    try {
      return await this.vehicleTypeRepository.save(updatedVehicleType);
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Melakukan soft-delete tipe kendaraan setelah memastikan tidak masih dipakai oleh trip aktif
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