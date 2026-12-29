import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimArray = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? value.map((item) => (typeof item === 'string' ? item.trim() : item)) : value;

export class EstimatePriceDto {
  @Transform(trim)
  @IsNotEmpty({ message: 'Provinsi harus diisi' })
  @IsString({ message: 'Provinsi harus berupa teks' })
  @MaxLength(80)
  readonly provinsi: string;

  @Transform(trimArray)
  @IsArray({ message: 'daftarDestinasi harus berupa array nama destinasi' })
  @ArrayMinSize(1, { message: 'Pilih minimal 1 destinasi' })
  @ArrayMaxSize(20, { message: 'Maksimal 20 destinasi per perhitungan' })
  @IsString({ each: true })
  @IsNotEmpty({ each: true, message: 'Nama destinasi tidak boleh kosong' })
  readonly daftarDestinasi: string[];

  @Transform(trim)
  @IsNotEmpty({ message: 'Kendaraan harus diisi' })
  @IsString({ message: 'Kendaraan harus berupa teks' })
  readonly kendaraan: string;

  @Type(() => Number)
  @IsInt({ message: 'Jumlah hari harus bilangan bulat' })
  @Min(1, { message: 'Jumlah hari minimal 1' })
  @Max(30, { message: 'Jumlah hari maksimal 30' })
  readonly hari: number = 1;
}