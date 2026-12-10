import { IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import { parseJsonDto } from './parse-json-dto.util.js';

class ContohDto {
  @IsNotEmpty({ message: 'Judul harus diisi' })
  @IsString()
  readonly title: string;

  @IsInt({ message: 'Harga harus bulat' })
  @Min(1, { message: 'Harga minimal 1' })
  readonly price: number;
}

describe('parseJsonDto', () => {
  it('membaca dan memvalidasi teks JSON', () => {
    const dto = parseJsonDto(ContohDto, '{"title":"Bromo","price":100}');
    expect(dto).toMatchObject({ title: 'Bromo', price: 100 });
  });

  it('menolak teks kosong, bukan JSON, atau bukan objek (400)', () => {
    for (const raw of [undefined, '', '   ', '{rusak', '[1,2]', '"teks"', '42']) {
      expect(() => parseJsonDto(ContohDto, raw)).toThrowError(
        expect.objectContaining({ status: 400 }),
      );
    }
  });

  it('menolak isi yang melanggar aturan, dengan pesan per kolom', () => {
    try {
      parseJsonDto(ContohDto, '{"title":"","price":0}');
      expect.unreachable();
    } catch (error) {
      const body = (error as { getResponse(): { errors: { field: string }[] } }).getResponse();
      expect(body.errors.map((e) => e.field)).toEqual(expect.arrayContaining(['title', 'price']));
    }
  });

  it('menolak kolom yang tidak dikenal (whitelist)', () => {
    expect(() => parseJsonDto(ContohDto, '{"title":"a","price":1,"role":"ADMIN"}')).toThrowError(
      expect.objectContaining({ status: 400 }),
    );
  });
});
