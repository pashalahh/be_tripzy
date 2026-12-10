import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { VehicleType } from './entities/vehicle-type.entity.js';
import { CreateVehicleTypeDto } from './dto/create-vehicle-type.dto.js';
import { UpdateVehicleTypeDto } from './dto/update-vehicle-type.dto.js';

@Injectable()
export class VehicleTypesService {
  // Fungsi untuk akses ke database
  constructor(
    @InjectRepository(VehicleType)
    private readonly vehicleTypeRepository: Repository<VehicleType>,
  ) {}

  // logic menampilkan data
  async findAll(): Promise<VehicleType[]> {
    return await this.vehicleTypeRepository.find({
      order: { name: 'ASC' },
    });
  }

  // simpan data tipe kendaraan
  async simpanData(createVehicleTypeDto: CreateVehicleTypeDto): Promise<VehicleType> {
    await this.pastikanNamaBelumDipakai(createVehicleTypeDto.name);

    const newVehicleType = this.vehicleTypeRepository.create(createVehicleTypeDto);

    return await this.vehicleTypeRepository.save(newVehicleType);
  }

  // Menampilkan data berdasarkan id
  async findOne(id: string): Promise<VehicleType> {
    const vehicleType = await this.vehicleTypeRepository.findOneBy({ id });

    if (!vehicleType) {
      throw new NotFoundException(`Tipe kendaraan ${id} tidak ditemukan`);
    }

    return vehicleType;
  }

  // update data tipe kendaraan
  async updateData(
    id: string,
    updateVehicleTypeDto: UpdateVehicleTypeDto,
  ): Promise<VehicleType> {
    const vehicleType = await this.findOne(id);

    if (updateVehicleTypeDto.name !== undefined) {
      await this.pastikanNamaBelumDipakai(updateVehicleTypeDto.name, id);
    }

    const updatedVehicleType = this.vehicleTypeRepository.merge(
      vehicleType,
      updateVehicleTypeDto,
    );

    return await this.vehicleTypeRepository.save(updatedVehicleType);
  }

  // hapus data tipe kendaraan (soft delete)
  async hapusData(id: string): Promise<{ message: string; deletedId: string }> {
    await this.findOne(id);

    await this.vehicleTypeRepository.softDelete(id);

    return {
      message: `Data ${id} berhasil dihapus`,
      deletedId: id,
    };
  }

  private async pastikanNamaBelumDipakai(name: string, ignoreId?: string) {
    const exists = await this.vehicleTypeRepository.findOne({
      where: ignoreId ? { name, id: Not(ignoreId) } : { name },
      withDeleted: true,
    });

    if (exists) {
      throw new ConflictException(`Tipe kendaraan "${name}" sudah ada`);
    }
  }
}
