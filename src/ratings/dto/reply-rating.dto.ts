import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ReplyRatingDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Balasan tidak boleh kosong' })
  @IsString({ message: 'Balasan harus berupa teks' })
  @MaxLength(500, { message: 'Balasan maksimal 500 karakter' })
  reply: string;
}
