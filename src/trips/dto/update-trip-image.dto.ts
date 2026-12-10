import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

// Mengatur foto yang sudah diunggah: jadikan sampul (khusus GALLERY) dan/atau ubah urutan tampil.
export class UpdateTripImageDto {
  // Hanya true yang bermakna (menjadikan sampul). Sampul lama otomatis diturunkan.
  @IsOptional()
  @IsBoolean({ message: 'isPrimary harus true/false' })
  readonly isPrimary?: boolean;

  @IsOptional()
  @IsInt({ message: 'Urutan harus berupa angka bulat' })
  @Min(0, { message: 'Urutan minimal 0' })
  @Max(100, { message: 'Urutan maksimal 100' })
  readonly sortOrder?: number;
}
