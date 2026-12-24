import { Transform } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PHONE_ID_REGEX } from '../../common/constants/regex.constant.js';

export class UpdatePassengerDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Nama peserta tidak boleh kosong' })
  @IsString({ message: 'Nama peserta harus berupa teks' })
  @MaxLength(100, { message: 'Nama peserta maksimal 100 karakter' })
  readonly fullName?: string;

  @IsOptional()
  @Matches(PHONE_ID_REGEX, { message: 'Format nomor HP peserta tidak valid' })
  readonly phone?: string;
}