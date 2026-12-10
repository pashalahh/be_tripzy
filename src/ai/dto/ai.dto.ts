import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class ChatbotMessageDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Pesan harus berupa teks' })
  @MinLength(1, { message: 'Pesan tidak boleh kosong' })
  @MaxLength(500, { message: 'Pesan maksimal 500 karakter' })
  message: string;

  // Kosongkan untuk memulai percakapan baru; isi dengan sessionId dari balasan sebelumnya untuk melanjutkan
  @IsOptional()
  @IsUUID('4', { message: 'sessionId tidak valid' })
  sessionId?: string;
}
