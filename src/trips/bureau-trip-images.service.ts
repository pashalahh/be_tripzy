import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Trip } from './entities/trip.entity.js';
import { TripImage } from './entities/trip-image.entity.js';
import { UploadTripImagesDto } from './dto/upload-trip-images.dto.js';
import { UpdateTripImageDto } from './dto/update-trip-image.dto.js';
import { EDITABLE_STATUSES, TripStatus } from './enums/trip-status.enum.js';
import { MAX_IMAGES_PER_TYPE, TripImageType } from './enums/trip-image-type.enum.js';
import type { TripUploadFiles } from './interfaces/trip-upload-files.interface.js';
import {
  type PlannedTripImage,
  type PreparedTripImage,
  TripImageStorageService,
} from './trip-image-storage.service.js';
import { TripViewService } from './trip-view.service.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import { assertStatusIn, fieldError } from './bureau-trip.validator.js';

@Injectable()
export class BureauTripImagesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly bureausService: BureausService,
    private readonly viewService: TripViewService,
    private readonly storage: TripImageStorageService,
  ) {}

  async addImages(
    userId: string,
    tripId: string,
    dto: UploadTripImagesDto,
    files: UploadedDocument[] = [],
  ) {
    if (files.length === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.FILE_REQUIRED,
        'Minimal satu foto wajib diunggah (field "files")',
      );
    }

    const bureau = await this.requireBureau(userId);
    // Kompresi dilakukan SEBELUM transaksi DB dibuka agar tidak menahan lock/koneksi DB
    const planned = await this.storage.compressAll(
      this.storage.plan(this.storage.prepare(dto.imageType, files)),
    );

    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        assertStatusIn(trip, EDITABLE_STATUSES, 'ditambah fotonya');

        const existing = await manager.getRepository(TripImage).findBy({ tripId: trip.id });
        const sameType = existing.filter((image) => image.imageType === dto.imageType);
        const max = MAX_IMAGES_PER_TYPE[dto.imageType];
        if (sameType.length + planned.length > max) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CONFLICT,
            `Foto ${dto.imageType} maksimal ${max} per trip (sekarang ${sameType.length}, akan ditambah ${planned.length})`,
          );
        }

        const nextOrder = this.emptyOrderMap();
        for (const image of existing) {
          nextOrder[image.imageType] = Math.max(nextOrder[image.imageType], image.sortOrder + 1);
        }

        await this.insertImages(manager, trip.id, planned, {
          nextOrder,
          hasPrimary: existing.some((image) => image.isPrimary),
        });
        await this.storage.writeAll(planned);
        await this.touch(manager, trip.id);
      });
    } catch (error) {
      await this.storage.removeQuietly(planned.map((image) => image.imagePath));
      return rethrowDbError(error);
    }

    return {
      message: `${planned.length} foto berhasil diunggah`,
      images: await this.viewService.listImages(tripId),
    };
  }

  async updateImage(userId: string, tripId: string, imageId: string, dto: UpdateTripImageDto) {
    if (dto.isPrimary === undefined && dto.sortOrder === undefined) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Tidak ada data yang diubah. Kirim isPrimary dan/atau sortOrder.',
      );
    }
    const bureau = await this.requireBureau(userId);

    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        assertStatusIn(trip, EDITABLE_STATUSES, 'diubah fotonya');

        const imageRepo = manager.getRepository(TripImage);
        const image = await imageRepo.findOneBy({ id: imageId, tripId: trip.id });
        if (!image) {
          throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Foto tidak ditemukan');
        }

        if (dto.isPrimary === true && !image.isPrimary) {
          if (image.imageType !== TripImageType.GALLERY) {
            throw fieldError('isPrimary', 'Hanya foto GALLERY yang bisa dijadikan sampul');
          }
          await imageRepo.update({ tripId: trip.id, isPrimary: true }, { isPrimary: false });
          image.isPrimary = true;
        }
        if (dto.isPrimary === false && image.isPrimary) {
          throw fieldError(
            'isPrimary',
            'Sampul tidak bisa dimatikan langsung. Pilih foto lain sebagai sampul.',
          );
        }
        if (dto.sortOrder !== undefined) image.sortOrder = dto.sortOrder;
        await imageRepo.save(image);
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    return { message: 'Foto berhasil diperbarui', images: await this.viewService.listImages(tripId) };
  }

  async removeImage(userId: string, tripId: string, imageId: string) {
    const bureau = await this.requireBureau(userId);
    let removedPath: string;

    try {
      removedPath = await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        assertStatusIn(trip, EDITABLE_STATUSES, 'dihapus fotonya');

        const imageRepo = manager.getRepository(TripImage);
        const image = await imageRepo.findOneBy({ id: imageId, tripId: trip.id });
        if (!image) {
          throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Foto tidak ditemukan');
        }

        const sameType = await imageRepo.find({
          where: { tripId: trip.id, imageType: image.imageType },
          order: { sortOrder: 'ASC', createdAt: 'ASC' },
        });

        const mustKeepOne =
          trip.status !== TripStatus.DRAFT &&
          (image.imageType === TripImageType.GALLERY || image.imageType === TripImageType.RUNDOWN);
        if (mustKeepOne && sameType.length <= 1) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.TRIP_NOT_PUBLISHABLE,
            `Foto ${image.imageType} terakhir tidak bisa dihapus karena trip sudah terbit. Unggah foto pengganti dulu.`,
          );
        }

        const removedId = image.id;
        const path = image.imagePath;
        const wasPrimary = image.isPrimary;

        await imageRepo.remove(image);

        if (wasPrimary) {
          const next = sameType.find((other) => other.id !== removedId);
          if (next) {
            next.isPrimary = true;
            await imageRepo.save(next);
          }
        }
        return path;
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    await this.storage.removeQuietly([removedPath]);
    return { message: 'Foto berhasil dihapus', images: await this.viewService.listImages(tripId) };
  }

  prepareCreateFiles(files: TripUploadFiles): PreparedTripImage[] {
    const groups: [TripImageType, UploadedDocument[] | undefined][] = [
      [TripImageType.GALLERY, files.gallery],
      [TripImageType.RUNDOWN, files.rundown],
      [TripImageType.VEHICLE, files.vehicle],
      [TripImageType.ACCOMMODATION, files.accommodation],
    ];

    return groups.flatMap(([type, list]) => {
      const items = list ?? [];
      if (items.length > MAX_IMAGES_PER_TYPE[type]) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_ERROR,
          `Foto ${type} maksimal ${MAX_IMAGES_PER_TYPE[type]} per trip`,
        );
      }
      return this.storage.prepare(type, items);
    });
  }

  emptyOrderMap(): Record<TripImageType, number> {
    return {
      [TripImageType.GALLERY]: 0,
      [TripImageType.RUNDOWN]: 0,
      [TripImageType.VEHICLE]: 0,
      [TripImageType.ACCOMMODATION]: 0,
    };
  }

  async insertImages(
    manager: EntityManager,
    tripId: string,
    planned: PlannedTripImage[],
    state: { nextOrder: Record<TripImageType, number>; hasPrimary: boolean },
  ): Promise<void> {
    if (planned.length === 0) return;
    const repo = manager.getRepository(TripImage);
    let hasPrimary = state.hasPrimary;

    const rows = planned.map((image) => {
      const isPrimary = image.imageType === TripImageType.GALLERY && !hasPrimary;
      if (isPrimary) hasPrimary = true;
      return repo.create({
        tripId,
        imageType: image.imageType,
        imagePath: image.imagePath,
        isPrimary,
        sortOrder: state.nextOrder[image.imageType]++,
      });
    });
    await repo.save(rows);
  }

  private async requireBureau(userId: string) {
    const bureau = await this.bureausService.findByUserId(userId);
    if (!bureau) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Profil Biro tidak ditemukan');
    }
    return bureau;
  }

  private async lockOwnTrip(manager: EntityManager, bureauId: string, tripId: string): Promise<Trip> {
    const trip = await manager.getRepository(Trip).findOne({
      where: { id: tripId, bureauId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!trip) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
    }
    return trip;
  }

  private async touch(manager: EntityManager, tripId: string) {
    await manager
      .getRepository(Trip)
      .createQueryBuilder()
      .update()
      .set({ updatedAt: () => 'NOW()' })
      .where('id = :tripId', { tripId })
      .execute();
  }
}