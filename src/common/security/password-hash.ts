import * as argon2 from 'argon2';

// Hashing password & OTP memakai Argon2id, sesuai rekomendasi OWASP Password Storage Cheat Sheet:
//   memoryCost 19456 KiB (= 19 MiB), timeCost 2 iterasi, parallelism 1.
// Salt acak dibuat otomatis oleh library dan ikut tersimpan di dalam string hash-nya
// (format: $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>), jadi tidak perlu kolom salt terpisah.
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashSecret(plain: string): Promise<string> {
  return argon2.hash(plain, ARGON2_OPTIONS);
}

// PERHATIAN: urutan argumen argon2 adalah (hash, plain). Terbalik dari bcrypt.compare(plain, hash).
// Hash yang rusak / berformat lama (misalnya sisa bcrypt "$2b$...") dianggap tidak cocok, bukan error 500.
export async function verifySecret(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

// Hash "umpan" untuk login: dipakai agar waktu proses SAMA baik email terdaftar maupun tidak.
// Dibuat sekali (lazy) lalu dipakai ulang. Argon2 tidak punya versi sinkron seperti bcrypt.hashSync.
let dummyHash: Promise<string> | undefined;
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashSecret('tripzy-dummy-password');
  return dummyHash;
}
