import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateVehicleTypeDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Nama kendaraan harus diisi' })
  @IsString({ message: 'Nama kendaraan harus berupa teks' })
  @MaxLength(80, { message: 'Nama kendaraan maksimal 80 karakter' })
  readonly name: string;

  @IsOptional()
  @IsIn(['2-2', '2-3', '1-2'], { message: 'Susunan kursi harus 2-2, 2-3, atau 1-2' })
  readonly seatLayout?: string;

  @IsNotEmpty({ message: 'Jumlah kursi harus diisi' })
  @IsInt({ message: 'Jumlah kursi harus berupa angka bulat' })
  @Min(1, { message: 'Jumlah kursi minimal 1' })
  @Max(100, { message: 'Jumlah kursi maksimal 100' })
  readonly seatCount: number;
}