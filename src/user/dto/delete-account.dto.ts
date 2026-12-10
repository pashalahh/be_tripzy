import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

// DELETE /users/me : akun hanya bisa dihapus dengan memasukkan password (konfirmasi)
export class DeleteAccountDto {
  @IsNotEmpty({ message: 'Password harus diisi untuk konfirmasi' })
  @IsString({ message: 'Password harus berupa teks' })
  @MaxLength(72, { message: 'Password tidak valid' })
  readonly password: string;
}
