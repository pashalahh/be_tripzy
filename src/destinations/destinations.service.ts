import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Not, Repository } from 'typeorm';
import { Destination } from './entities/destination.entity.js';
import { CreateDestinationDto } from './dto/create-destination.dto.js';
import { UpdateDestinationDto } from './dto/update-destination.dto.js';
import { escapeLike } from '../common/utils/like.util.js';

@Injectable()
export class DestinationsService {
  // Fungsi untuk akses ke database
  constructor(
    @InjectRepository(Destination)
    private readonly destinationRepository: Repository<Destination>,
  ) {}

  // logic menampilkan data (opsional filter per provinsi)
  async findAll(province?: string): Promise<Destination[]> {
    return await this.destinationRepository.find({
      where: province ? { province: ILike(escapeLike(province)) } : {},
      order: { name: 'ASC' },
    });
  }

  // simpan data destinasi
  async simpanData(createDestinationDto: CreateDestinationDto): Promise<Destination> {
    await this.pastikanNamaBelumDipakai(createDestinationDto.name);

    const newDestination = this.destinationRepository.create(createDestinationDto);

    return await this.destinationRepository.save(newDestination);
  }

  // Menampilkan data berdasarkan id
  async findOne(id: string): Promise<Destination> {
    const destination = await this.destinationRepository.findOneBy({ id });

    if (!destination) {
      throw new NotFoundException(`Destinasi ${id} tidak ditemukan`);
    }

    return destination;
  }

  // update data destinasi
  async updateData(
    id: string,
    updateDestinationDto: UpdateDestinationDto,
  ): Promise<Destination> {
    const destination = await this.findOne(id);

    if (updateDestinationDto.name !== undefined) {
      await this.pastikanNamaBelumDipakai(updateDestinationDto.name, id);
    }

    const updatedDestination = this.destinationRepository.merge(
      destination,
      updateDestinationDto,
    );

    return await this.destinationRepository.save(updatedDestination);
  }

  // hapus data destinasi (soft delete)
  async hapusData(id: string): Promise<{ message: string; deletedId: string }> {
    await this.findOne(id);

    await this.destinationRepository.softDelete(id);

    return {
      message: `Data ${id} berhasil dihapus`,
      deletedId: id,
    };
  }

  private async pastikanNamaBelumDipakai(name: string, ignoreId?: string) {
    const exists = await this.destinationRepository.findOne({
      where: ignoreId ? { name, id: Not(ignoreId) } : { name },
      withDeleted: true,
    });

    if (exists) {
      throw new ConflictException(`Destinasi "${name}" sudah ada`);
    }
  }
}
