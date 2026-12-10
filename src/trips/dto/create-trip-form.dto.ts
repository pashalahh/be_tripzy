import { IsNotEmpty, IsString } from 'class-validator';

// Body mentah (multipart/form-data) saat membuat trip. Isi form berupa teks JSON di field "data"
// (lihat CreateTripDto); foto dikirim di field-file gallery, rundown, vehicle, accommodation.
export class CreateTripFormDto {
  @IsNotEmpty({ message: 'Field "data" (isi trip dalam JSON) wajib diisi' })
  @IsString({ message: 'Field "data" harus berupa teks JSON' })
  readonly data: string;
}
