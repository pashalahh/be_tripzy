import { getDummyHash, hashSecret, verifySecret } from './password-hash.js';

describe('password-hash (Argon2id)', () => {
  it('hash berformat argon2id dengan parameter OWASP (m=19456, t=2, p=1)', async () => {
    const hash = await hashSecret('Tripzy#2026');
    expect(hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
  });

  it('password benar -> true, password salah -> false', async () => {
    const hash = await hashSecret('Tripzy#2026');
    expect(await verifySecret(hash, 'Tripzy#2026')).toBe(true);
    expect(await verifySecret(hash, 'Salah#2026')).toBe(false);
  });

  it('salt acak: password sama menghasilkan hash berbeda', async () => {
    expect(await hashSecret('sama')).not.toBe(await hashSecret('sama'));
  });

  it('hash rusak / format lama (bcrypt) -> false, bukan error', async () => {
    expect(await verifySecret('bukan-hash', 'apa-saja')).toBe(false);
    expect(await verifySecret('$2b$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234', 'x')).toBe(false);
  });

  it('hash umpan dibuat sekali dan dipakai ulang', async () => {
    expect(await getDummyHash()).toBe(await getDummyHash());
  });
});
