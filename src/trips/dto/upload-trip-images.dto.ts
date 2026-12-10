import { IsEnum, IsNotEmpty } from 'class-validator';
import { TripImageType } from '../enums/trip-image-type.enum.js';

// Body (form-data) saat menambah foto ke trip yang sudah ada. File dikirim di field "files".
// Semua file dalam satu permintaan berjenis sama (imageType).
export class UploadTripImagesDto {
  @IsNotEmpty({ message: 'Jenis foto harus diisi' })
  @IsEnum(TripImageType, {
    message: 'Jenis foto harus GALLERY, RUNDOWN, VEHICLE, atau ACCOMMODATION',
  })
  readonly imageType: TripImageType;
}
