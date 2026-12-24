import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { COMPANY_PHONE_REGEX } from '../../common/constants/regex.constant.js';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateBureauDto {
  @IsOptional()
  @Transform(trimString)
  @IsNotEmpty({ message: 'Nama perusahaan tidak boleh kosong' })
  @IsString({ message: 'Nama perusahaan harus berupa teks' })
  @MaxLength(150, { message: 'Nama perusahaan maksimal 150 karakter' })
  readonly companyName?: string;

  @IsOptional()
  @Matches(COMPANY_PHONE_REGEX, { message: 'Format telepon perusahaan tidak valid' })
  readonly companyPhone?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Alamat harus berupa teks' })
  @MaxLength(500, { message: 'Alamat maksimal 500 karakter' })
  readonly address?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Kota harus berupa teks' })
  @MaxLength(80, { message: 'Kota maksimal 80 karakter' })
  readonly city?: string;

  @IsOptional()
  @Transform(trimString)
  @IsString({ message: 'Deskripsi harus berupa teks' })
  @MaxLength(2000, { message: 'Deskripsi maksimal 2000 karakter' })
  readonly description?: string;
}