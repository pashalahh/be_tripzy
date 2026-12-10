import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PickupPointType } from '../enums/pickup-point-type.enum.js';

export const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
export const TIME_MESSAGE = 'Jam harus berformat HH:mm (contoh 19:30)';

// Satu titik jemput/turun di dalam form trip.
// "id" HANYA diisi saat mengubah trip untuk titik yang sudah ada (supaya booking yang
// sudah menunjuk titik itu tidak putus). Titik tanpa id dianggap titik baru.
export class TripPickupPointInputDto {
  @IsOptional()
  @IsUUID('4', { message: 'ID titik jemput tidak valid' })
  readonly id?: string;

  @IsNotEmpty({ message: 'Jenis titik harus diisi' })
  @IsEnum(PickupPointType, { message: 'Jenis titik harus PICKUP atau DROPOFF' })
  readonly type: PickupPointType;

  @IsNotEmpty({ message: 'Nama titik harus diisi' })
  @IsString({ message: 'Nama titik harus berupa teks' })
  @MaxLength(120, { message: 'Nama titik maksimal 120 karakter' })
  readonly name: string;

  @IsOptional()
  @IsString({ message: 'Alamat harus berupa teks' })
  @MaxLength(500, { message: 'Alamat maksimal 500 karakter' })
  readonly address?: string;

  @IsOptional()
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'Tautan peta harus berupa URL yang diawali http:// atau https://' },
  )
  @MaxLength(255, { message: 'Tautan peta maksimal 255 karakter' })
  readonly mapUrl?: string;

  @IsOptional()
  @Matches(TIME_REGEX, { message: TIME_MESSAGE })
  readonly pickupTime?: string;
}
