import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

// PATCH /admin/bookings/:id/refund
export class MarkRefundedDto {
  // Bukti/keterangan transfer refund (mis. "Transfer BCA 12 Des 14.20, ref 8812").
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Keterangan refund harus diisi' })
  @IsString({ message: 'Keterangan harus berupa teks' })
  @MaxLength(150, { message: 'Keterangan maksimal 150 karakter' })
  readonly note: string;
}
