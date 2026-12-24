import { Transform, Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class StartConversationDto {
  @IsUUID('4', { message: 'ID Biro tidak valid' })
  bureauId: string;

  // Trip yang sedang dilihat (konteks pertama, opsional)
  @IsOptional()
  @IsUUID('4', { message: 'ID trip tidak valid' })
  tripId?: string;
}

export class SendMessageDto {
  @Transform(trim)
  @IsString({ message: 'Pesan harus berupa teks' })
  @MinLength(1, { message: 'Pesan tidak boleh kosong' })
  @MaxLength(1000, { message: 'Pesan maksimal 1000 karakter' })
  body: string;
}

// ---------- Payload event WebSocket ----------
export class JoinChatDto {
  @IsUUID('4', { message: 'ID percakapan tidak valid' })
  conversationId: string;
}

export class WsSendMessageDto extends SendMessageDto {
  @IsUUID('4', { message: 'ID percakapan tidak valid' })
  conversationId: string;
}

export class MessageQueryDto {
  // Ambil pesan yang lebih lama dari waktu ini (kursor, dari nextBefore respons sebelumnya)
  @IsOptional()
  @IsDateString({}, { message: 'before harus berformat tanggal-waktu ISO' })
  readonly before?: string;

  // Pendamping before (dari nextBeforeId) agar pesan dengan waktu sama tidak terlewat/dobel
  @IsOptional()
  @IsUUID('4', { message: 'beforeId tidak valid' })
  readonly beforeId?: string; // <-- BARU

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50, { message: 'limit maksimal 50' })
  readonly limit: number = 30;
}