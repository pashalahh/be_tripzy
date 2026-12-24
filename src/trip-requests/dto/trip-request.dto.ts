import { PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty, 
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IsDateOnly } from '../../common/decorators/is-date-only.decorator.js';
import { PHONE_ID_REGEX } from '../../common/constants/regex.constant.js';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { TripRequestStatus } from '../enums/trip-request.enums.js';

// <-- WAJIB tetap ada (dipakai di notes, description, contactName)
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// <-- BARU (dipakai di places & facilities)
const trimArray = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item))
    : value;

export class CreateTripRequestDto {
  @IsUUID('4', { message: 'ID destinasi tidak valid' })
  destinationId: string;

  @IsOptional()
  @IsUUID('4', { message: 'ID tipe kendaraan tidak valid' })
  vehicleTypeId?: string;

  @Type(() => Number)
  @IsInt({ message: 'Jumlah orang harus berupa angka bulat' })
  @Min(1, { message: 'Jumlah orang minimal 1' })
  @Max(50, { message: 'Jumlah orang maksimal 50 (kapasitas bus terbesar)' })
  peopleCount: number;

  @Type(() => Number)
  @IsInt({ message: 'Durasi harus berupa angka bulat' })
  @Min(1, { message: 'Durasi minimal 1 hari' })
  @Max(30, { message: 'Durasi maksimal 30 hari' })
  durationDays: number;

  @IsDateOnly({ message: 'Tanggal berangkat harus berformat YYYY-MM-DD' })
  startDate: string;

  // Tempat yang ingin dikunjungi (opsional)
  @IsOptional()
  @Transform(trimArray) 
  @IsArray({ message: 'Tempat harus berupa daftar' })
  @ArrayMaxSize(10, { message: 'Maksimal 10 tempat' })
  @IsString({ each: true })
  @IsNotEmpty({ each: true, message: 'Nama tempat tidak boleh kosong' }) 
  @MaxLength(100, { each: true, message: 'Nama tempat maksimal 100 karakter' })
  places?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500, { message: 'Catatan maksimal 500 karakter' })
  notes?: string;
}

// PATCH: semua kolom opsional
export class UpdateTripRequestDto extends PartialType(CreateTripRequestDto) {}

export class TripRequestQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(TripRequestStatus, { message: 'Status tidak valid' })
  readonly status?: TripRequestStatus;
}

export class CreateOfferDto {
  @IsUUID('4', { message: 'ID tipe kendaraan tidak valid' })
  vehicleTypeId: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Harga harus berupa angka' })
  @Min(1, { message: 'Harga harus lebih dari 0' })
  @Max(1_000_000_000, { message: 'Harga terlalu besar' })
  pricePerPerson: number;

  @Transform(trimArray) 
  @IsArray({ message: 'Fasilitas harus berupa daftar' })
  @ArrayMinSize(1, { message: 'Minimal 1 fasilitas' })
  @ArrayMaxSize(20, { message: 'Maksimal 20 fasilitas' })
  @IsString({ each: true })
  @IsNotEmpty({ each: true, message: 'Fasilitas tidak boleh kosong' }) 
  @MaxLength(100, { each: true, message: 'Tiap fasilitas maksimal 100 karakter' })
  facilities: string[];

  @Transform(trim)
  @IsString()
  @MinLength(10, { message: 'Deskripsi minimal 10 karakter' })
  @MaxLength(2000, { message: 'Deskripsi maksimal 2000 karakter' })
  description: string;

  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  contactName: string;

  @Matches(PHONE_ID_REGEX, { message: 'Nomor telepon tidak valid' })
  contactPhone: string;
}

export class UpdateOfferDto extends PartialType(CreateOfferDto) {}