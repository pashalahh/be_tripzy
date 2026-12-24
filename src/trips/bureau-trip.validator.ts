import { HttpStatus } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { Trip } from './entities/trip.entity.js';
import { UpdateTripDto } from './dto/update-trip.dto.js';
import { TripStatus } from './enums/trip-status.enum.js';
import { Category } from '../categories/entities/category.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { VehicleType } from '../vehicle-types/entities/vehicle-type.entity.js';
import { AppException, type FieldError } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { todayWib, tomorrowWib } from '../common/utils/wib-date.util.js';

export const REQUIRED_TRIP_FIELDS = [
  'destinationId',
  'vehicleTypeId',
  'categoryIds',
  'title',
  'price',
  'capacity',
  'departureDate',
  'returnDate',
  'registrationOpenDate',
  'registrationCloseDate',
] as const;

export interface TripRuleInput {
  departureDate: string;
  returnDate: string;
  registrationOpenDate: string;
  registrationCloseDate: string;
  capacity: number;
}

export function fieldError(field: string, message: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, message, [
    { field, message },
  ]);
}

export function assertStatusIn(trip: Trip, allowed: TripStatus[], action: string): void {
  if (!allowed.includes(trip.status)) {
    throw new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.TRIP_STATUS_INVALID,
      `Trip berstatus ${trip.status} tidak dapat ${action}`,
    );
  }
}

export function assertHasChanges(dto: UpdateTripDto): void {
  if (Object.values(dto).every((value) => value === undefined)) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      'Tidak ada data yang diubah',
    );
  }
}

export function assertNoNullRequired(dto: UpdateTripDto): void {
  const errors: FieldError[] = REQUIRED_TRIP_FIELDS.filter(
    (field) => (dto as Record<string, unknown>)[field] === null,
  ).map((field) => ({ field, message: 'Kolom ini wajib dan tidak boleh dikosongkan' }));

  if (errors.length > 0) {
    throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, errors[0].message, errors);
  }
}

// Mencegah Biro mengubah jadwal/destinasi secara sepihak setelah ada kursi terpesan
export function assertBookingSafeUpdate(trip: Trip, dto: UpdateTripDto, reserved: number): void {
  if (dto.capacity !== undefined && dto.capacity < reserved) {
    throw new AppException(
      HttpStatus.CONFLICT,
      ErrorCode.CAPACITY_BELOW_BOOKED,
      `Kapasitas tidak boleh di bawah jumlah kursi yang sudah dipesan (${reserved})`,
    );
  }

  if (reserved > 0) {
    const lockedChanged =
      (dto.destinationId !== undefined && dto.destinationId !== trip.destinationId) ||
      (dto.departureDate !== undefined && dto.departureDate !== trip.departureDate) ||
      (dto.returnDate !== undefined && dto.returnDate !== trip.returnDate);

    if (lockedChanged) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Destinasi dan tanggal perjalanan tidak dapat diubah karena sudah ada pesanan aktif',
      );
    }
  }
}

export function validateTripRules(
  input: TripRuleInput,
  vehicleSeatCount: number,
  options: { checkDepartureFuture: boolean },
): void {
  const errors: FieldError[] = [];

  if (input.returnDate < input.departureDate) {
    errors.push({ field: 'returnDate', message: 'Tanggal pulang tidak boleh sebelum tanggal berangkat' });
  }
  if (input.registrationCloseDate > input.departureDate) {
    errors.push({
      field: 'registrationCloseDate',
      message: 'Tutup pendaftaran tidak boleh setelah tanggal berangkat',
    });
  }
  if (input.registrationOpenDate > input.registrationCloseDate) {
    errors.push({
      field: 'registrationOpenDate',
      message: 'Buka pendaftaran tidak boleh setelah tutup pendaftaran',
    });
  }
  if (input.capacity > vehicleSeatCount) {
    errors.push({
      field: 'capacity',
      message: `Kapasitas (${input.capacity}) melebihi jumlah kursi kendaraan (${vehicleSeatCount})`,
    });
  }
  if (options.checkDepartureFuture && input.departureDate < tomorrowWib()) {
    errors.push({ field: 'departureDate', message: 'Tanggal berangkat paling cepat besok' });
  }

  if (errors.length > 0) {
    throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, errors[0].message, errors);
  }
}

export function assertTripPublishable(input: {
  departureDate: string;
  registrationCloseDate: string;
  pickupCount: number;
  galleryCount: number;
  rundownCount: number;
}): void {
  const errors: FieldError[] = [];

  if (input.departureDate < tomorrowWib()) {
    errors.push({ field: 'departureDate', message: 'Tanggal berangkat paling cepat besok' });
  }
  if (input.registrationCloseDate < todayWib()) {
    errors.push({ field: 'registrationCloseDate', message: 'Tanggal tutup pendaftaran sudah lewat' });
  }
  if (input.pickupCount < 1) {
    errors.push({ field: 'pickupPoints', message: 'Tambahkan minimal 1 titik jemput (PICKUP)' });
  }
  if (input.galleryCount < 1) {
    errors.push({ field: 'images.gallery', message: 'Unggah minimal 1 foto poster/destinasi (GALLERY)' });
  }
  if (input.rundownCount < 1) {
    errors.push({ field: 'images.rundown', message: 'Foto Rundown wajib diunggah (RUNDOWN)' });
  }

  if (errors.length > 0) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.TRIP_NOT_PUBLISHABLE,
      `Trip belum bisa diterbitkan: ${errors.map((e) => e.message).join('; ')}`,
      errors,
    );
  }
}

export async function loadTripReferences(
  manager: EntityManager,
  refs: {
    destinationId?: string;
    vehicleTypeId: string;
    vehicleChanged: boolean;
    categoryIds?: string[];
  },
): Promise<{ vehicle: VehicleType }> {
  const errors: FieldError[] = [];

  if (refs.destinationId) {
    const destination = await manager.getRepository(Destination).findOneBy({ id: refs.destinationId });
    if (!destination) errors.push({ field: 'destinationId', message: 'Destinasi tidak ditemukan' });
  }

  const vehicle = await manager.getRepository(VehicleType).findOne({
    where: { id: refs.vehicleTypeId },
    withDeleted: !refs.vehicleChanged,
  });
  if (!vehicle) errors.push({ field: 'vehicleTypeId', message: 'Tipe kendaraan tidak ditemukan' });

  if (refs.categoryIds) {
    const found = await manager.getRepository(Category).findBy({ id: In(refs.categoryIds) });
    if (found.length !== new Set(refs.categoryIds).size) {
      errors.push({ field: 'categoryIds', message: 'Ada kategori yang tidak ditemukan' });
    }
  }

  if (errors.length > 0 || !vehicle) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      errors[0]?.message ?? 'Data referensi tidak valid',
      errors,
    );
  }
  return { vehicle };
}