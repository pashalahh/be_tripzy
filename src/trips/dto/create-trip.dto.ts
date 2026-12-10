import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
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
  ValidateNested,
} from 'class-validator';
import { IsDateOnly } from '../../common/decorators/is-date-only.decorator.js';
import { TripStatus } from '../enums/trip-status.enum.js';
import { TIME_MESSAGE, TIME_REGEX, TripPickupPointInputDto } from './trip-pickup-point-input.dto.js';

// Isi form "Tambah Trip" (PRD FR-B03). Dikirim sebagai JSON di dalam field "data" pada
// request multipart, berdampingan dengan file foto. Aturan lintas-kolom (tanggal, kapasitas
// vs kendaraan) diperiksa di service karena butuh data dari database.
export class CreateTripDto {
  // DRAFT = simpan dulu (boleh belum lengkap). PUBLISHED = langsung terbit (wajib lengkap).
  @IsOptional()
  @IsIn([TripStatus.DRAFT, TripStatus.PUBLISHED], {
    message: 'Status awal harus DRAFT atau PUBLISHED',
  })
  readonly status?: TripStatus.DRAFT | TripStatus.PUBLISHED;

  @IsNotEmpty({ message: 'Destinasi harus dipilih' })
  @IsUUID('4', { message: 'ID destinasi tidak valid' })
  readonly destinationId: string;

  @IsNotEmpty({ message: 'Tipe kendaraan harus dipilih' })
  @IsUUID('4', { message: 'ID tipe kendaraan tidak valid' })
  readonly vehicleTypeId: string;

  // Wajib 1 sampai 2 kategori, tidak boleh kembar
  @IsArray({ message: 'Kategori harus berupa daftar' })
  @ArrayMinSize(1, { message: 'Pilih minimal 1 kategori' })
  @ArrayMaxSize(2, { message: 'Pilih maksimal 2 kategori' })
  @ArrayUnique({ message: 'Kategori tidak boleh dipilih dua kali' })
  @IsUUID('4', { each: true, message: 'ID kategori tidak valid' })
  readonly categoryIds: string[];

  @IsNotEmpty({ message: 'Judul trip harus diisi' })
  @IsString({ message: 'Judul trip harus berupa teks' })
  @MaxLength(150, { message: 'Judul trip maksimal 150 karakter' })
  readonly title: string;

  @IsOptional()
  @IsString({ message: 'Deskripsi harus berupa teks' })
  @MaxLength(5000, { message: 'Deskripsi maksimal 5000 karakter' })
  readonly description?: string;

  // Harga PER ORANG dalam Rupiah (maksimal 2 desimal sesuai NUMERIC(12,2))
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Harga harus berupa angka (maks 2 desimal)' })
  @Min(1, { message: 'Harga harus lebih dari 0' })
  @Max(1_000_000_000, { message: 'Harga maksimal Rp 1.000.000.000' })
  readonly price: number;

  @IsInt({ message: 'Kapasitas harus berupa angka bulat' })
  @Min(1, { message: 'Kapasitas harus lebih dari 0' })
  @Max(1000, { message: 'Kapasitas maksimal 1000' })
  readonly capacity: number;

  @IsDateOnly({ message: 'Tanggal berangkat harus berformat YYYY-MM-DD' })
  readonly departureDate: string;

  @IsDateOnly({ message: 'Tanggal pulang harus berformat YYYY-MM-DD' })
  readonly returnDate: string;

  @IsOptional()
  @Matches(TIME_REGEX, { message: TIME_MESSAGE })
  readonly departureTime?: string;

  @IsDateOnly({ message: 'Tanggal buka pendaftaran harus berformat YYYY-MM-DD' })
  readonly registrationOpenDate: string;

  @IsDateOnly({ message: 'Tanggal tutup pendaftaran harus berformat YYYY-MM-DD' })
  readonly registrationCloseDate: string;

  @IsOptional()
  @IsString({ message: 'Nama penginapan harus berupa teks' })
  @MaxLength(120, { message: 'Nama penginapan maksimal 120 karakter' })
  readonly accommodationName?: string;

  @IsOptional()
  @IsString({ message: 'Rincian penginapan harus berupa teks' })
  @MaxLength(2000, { message: 'Rincian penginapan maksimal 2000 karakter' })
  readonly accommodationDetail?: string;

  // Titik jemput & turun. Untuk DRAFT boleh kosong; untuk terbit wajib ada minimal 1 PICKUP.
  @IsOptional()
  @IsArray({ message: 'Titik jemput harus berupa daftar' })
  @ArrayMaxSize(10, { message: 'Maksimal 10 titik jemput/turun' })
  @ValidateNested({ each: true })
  @Type(() => TripPickupPointInputDto)
  readonly pickupPoints?: TripPickupPointInputDto[];

  // Benefit diketik bebas, satu teks per benefit (contoh: "Tiket masuk TNBTS")
  @IsOptional()
  @IsArray({ message: 'Benefit harus berupa daftar' })
  @ArrayMaxSize(20, { message: 'Maksimal 20 benefit' })
  @IsNotEmpty({ each: true, message: 'Benefit tidak boleh kosong' })
  @IsString({ each: true, message: 'Benefit harus berupa teks' })
  @MaxLength(150, { each: true, message: 'Tiap benefit maksimal 150 karakter' })
  readonly benefits?: string[];
}
