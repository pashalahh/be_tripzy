import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOptional = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

export class CreateDestinationDto {
  @Transform(trimString)
  @IsNotEmpty({ message: 'Nama destinasi harus diisi' })
  @IsString({ message: 'Nama destinasi harus berupa teks' })
  @MaxLength(100, { message: 'Nama destinasi maksimal 100 karakter' })
  readonly name: string;

  @Transform(trimString)
  @IsNotEmpty({ message: 'Provinsi harus diisi' })
  @IsString({ message: 'Provinsi harus berupa teks' })
  @MaxLength(80, { message: 'Provinsi maksimal 80 karakter' })
  readonly province: string;

  @IsOptional()
  @Transform(trimOptional)
  @IsString({ message: 'Kota harus berupa teks' })
  @MaxLength(80, { message: 'Kota maksimal 80 karakter' })
  readonly city?: string;

  @IsNotEmpty({ message: 'Latitude harus diisi' })
  @IsNumber({ maxDecimalPlaces: 6 }, { message: 'Latitude harus berupa angka (maks 6 desimal)' })
  @Min(-90, { message: 'Latitude minimal -90' })
  @Max(90, { message: 'Latitude maksimal 90' })
  readonly latitude: number;

  @IsNotEmpty({ message: 'Longitude harus diisi' })
  @IsNumber({ maxDecimalPlaces: 6 }, { message: 'Longitude harus berupa angka (maks 6 desimal)' })
  @Min(-180, { message: 'Longitude minimal -180' })
  @Max(180, { message: 'Longitude maksimal 180' })
  readonly longitude: number;

  @IsOptional()
  @IsInt({ message: 'Elevasi harus berupa angka bulat (mdpl)' })
  @Min(-500, { message: 'Elevasi minimal -500 mdpl' })
  @Max(9000, { message: 'Elevasi maksimal 9000 mdpl' })
  readonly elevation?: number;

  @IsOptional()
  @Transform(trimOptional)
  @IsString({ message: 'Kota stasiun cuaca harus berupa teks' })
  @MaxLength(80, { message: 'Kota stasiun cuaca maksimal 80 karakter' })
  readonly weatherStationCity?: string;

  @IsOptional()
  @IsBoolean({ message: 'isLensSupported harus berupa true/false' })
  readonly isLensSupported?: boolean;

  @IsOptional()
  @Transform(trimOptional)
  @IsString({ message: 'lensClassName harus berupa teks' })
  @MaxLength(80, { message: 'lensClassName maksimal 80 karakter' })
  readonly lensClassName?: string;
}