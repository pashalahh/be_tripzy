import { slugify } from './slug.util.js';

describe('slugify', () => {
  it('mengubah teks menjadi huruf kecil dengan tanda hubung', () => {
    expect(slugify('Alam Bebas')).toBe('alam-bebas');
    expect(slugify('Taman Hiburan')).toBe('taman-hiburan');
  });

  it('membuang spasi/simbol di awal dan akhir', () => {
    expect(slugify('  Pantai!! ')).toBe('pantai');
  });
});
