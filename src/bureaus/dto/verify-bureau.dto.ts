import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { VerificationStatus } from '../enums/verification-status.enum.js';

// Keputusan Admin atas Biro berstatus PENDING
export class VerifyBureauDto {
  @IsNotEmpty({ message: 'Status harus diisi' })
  @IsIn([VerificationStatus.VERIFIED, VerificationStatus.REJECTED], {
    message: 'Status harus VERIFIED atau REJECTED',
  })
  readonly status: VerificationStatus.VERIFIED | VerificationStatus.REJECTED;

  // Wajib jika REJECTED (dicek di AdminBureausService), opsional jika VERIFIED
  @IsOptional()
  @IsString({ message: 'Catatan harus berupa teks' })
  @MaxLength(500, { message: 'Catatan maksimal 500 karakter' })
  readonly note?: string;
}
