import * as argon2 from 'argon2';

// Parameter Argon2id sesuai rekomendasi OWASP: 19 MiB RAM, 2 iterasi, 1 thread
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

// Menghasilkan hash Argon2id (dengan salt acak otomatis) untuk password atau OTP
export function hashSecret(plain: string): Promise<string> {
  return argon2.hash(plain, ARGON2_OPTIONS);
}

// Memverifikasi teks mentah terhadap hash Argon2id; hash rusak/format lama mengembalikan false (bukan 500)
export async function verifySecret(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

// Membuat dan menyimpan cache hash umpan untuk menyamakan durasi login saat email tidak terdaftar
export function getDummyHash(): Promise<string> {
  if (!dummyHash) {
    dummyHash = hashSecret('tripzy-dummy-password').catch((error) => {
      dummyHash = undefined;
      throw error;
    });
  }
  return dummyHash;
}