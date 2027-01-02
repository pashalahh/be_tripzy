import type { Cache } from 'cache-manager';

// Sentinel untuk Cache Penetration: membedakan "belum ada di cache" vs "ID memang tidak ada di DB"
export const CACHE_NOT_FOUND = '__NOT_FOUND__';

// Menambahkan variasi acak (jitter) pada TTL untuk mencegah Cache Avalanche
export function ttlWithJitter(baseMs: number, maxJitterMs = 30_000): number {
  return baseMs + Math.floor(Math.random() * maxJitterMs);
}

// Membaca data dari Redis dengan aman; mengembalikan undefined jika miss atau Redis sedang bermasalah
export async function safeCacheGet<T>(cache: Cache | undefined, key: string): Promise<T | undefined> {
  if (!cache) return undefined;
  try {
    return await cache.get<T>(key);
  } catch {
    return undefined;
  }
}

// Menyimpan data ke Redis dengan aman beserta TTL (milidetik); kegagalan Redis tidak membatalkan respons API
export async function safeCacheSet(
  cache: Cache | undefined,
  key: string,
  value: unknown,
  ttlMs: number,
): Promise<void> {
  if (!cache) return;
  try {
    await cache.set(key, value, ttlMs);
  } catch {
    // Sengaja diabaikan agar API tetap berjalan normal meski Redis sedang gangguan
  }
}

// Menghapus satu atau banyak kunci cache sekaligus (Active Invalidation) saat data di DB berubah
export async function safeCacheDel(cache: Cache | undefined, ...keys: string[]): Promise<void> {
  if (!cache || keys.length === 0) return;
  try {
    await Promise.all(keys.map((key) => cache.del(key)));
  } catch {
    // Sengaja diabaikan agar mutasi DB yang sudah sukses tidak gagal karena Redis
  }
}