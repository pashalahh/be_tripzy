import { applyDecorators } from '@nestjs/common';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { PASSWORD_MESSAGE, PASSWORD_REGEX } from '../constants/regex.constant.js';

// Satu aturan password untuk SEMUA tempat (daftar, reset, ganti, tambah user oleh Admin).
// Pemakaian: @StrongPassword() readonly password: string;
export function StrongPassword() {
  return applyDecorators(
    IsNotEmpty({ message: 'Password harus diisi' }),
    IsString({ message: 'Password harus berupa teks' }),
    // Batas panjang juga mencegah serangan DoS (password super panjang membebani CPU/memori saat di-hash)
    MaxLength(72, { message: 'Password maksimal 72 karakter' }),
    Matches(PASSWORD_REGEX, { message: PASSWORD_MESSAGE }),
  );
}
