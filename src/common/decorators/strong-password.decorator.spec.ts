import { validate } from 'class-validator';
import { StrongPassword } from './strong-password.decorator.js';

class ContohDto {
  @StrongPassword()
  password: string;
}

async function cek(password: string) {
  const dto = new ContohDto();
  dto.password = password;
  return await validate(dto);
}

// Mengikuti test case PRD Bab 9.2 (TC-01 sampai TC-04)
describe('StrongPassword', () => {
  it('TC-01: ditolak jika tanpa angka', async () => {
    expect(await cek('Tripzy#abc')).toHaveLength(1);
  });

  it('TC-02: ditolak jika tanpa simbol', async () => {
    expect(await cek('Tripzy2026')).toHaveLength(1);
  });

  it('TC-03: ditolak jika 7 karakter', async () => {
    expect(await cek('Tr#2026')).toHaveLength(1);
  });

  it('TC-04: diterima jika 8 karakter dan memenuhi syarat', async () => {
    expect(await cek('Tr#20261')).toHaveLength(0);
  });

  it('ditolak jika lebih dari 72 karakter', async () => {
    expect(await cek('Aa#1' + 'x'.repeat(70))).toHaveLength(1);
  });
});
