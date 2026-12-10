import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

// Body saat Admin menyembunyikan trip. Alasan WAJIB: Biro berhak tahu kenapa tripnya hilang.
export class HideTripDto {
  @IsNotEmpty({ message: 'Alasan menyembunyikan trip wajib diisi' })
  @IsString({ message: 'Alasan harus berupa teks' })
  @MaxLength(500, { message: 'Alasan maksimal 500 karakter' })
  readonly reason: string;
}
