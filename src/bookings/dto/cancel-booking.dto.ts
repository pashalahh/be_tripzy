import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

// PATCH /bookings/:id/cancel
export class CancelBookingDto {
  @IsOptional()
  @IsString({ message: 'Alasan harus berupa teks' })
  @MaxLength(300, { message: 'Alasan maksimal 300 karakter' })
  readonly reason?: string;

  // Wajib HANYA jika pesanan sudah lunas (dicek di service): tujuan pengembalian dana.
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Rekening/e-wallet refund tidak boleh kosong' })
  @IsString({ message: 'Rekening refund harus berupa teks' })
  @MaxLength(200, { message: 'Rekening refund maksimal 200 karakter' })
  readonly refundAccount?: string;
}
