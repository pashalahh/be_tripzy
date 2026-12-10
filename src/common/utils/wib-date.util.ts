// Batas awal & akhir sebuah tanggal (YYYY-MM-DD) dalam zona Asia/Jakarta (BR-13).
export function startOfDayWib(date: string): Date {
  return new Date(`${date}T00:00:00.000+07:00`);
}

export function endOfDayWib(date: string): Date {
  return new Date(`${date}T23:59:59.999+07:00`);
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Tanggal HARI INI menurut jam Jakarta, format "YYYY-MM-DD".
// Server bisa berjalan di zona waktu UTC; tanpa ini, jam 02:00 WIB masih dianggap "kemarin".
export function todayWib(now: Date = new Date()): string {
  return new Date(now.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

// Tanggal BESOK menurut jam Jakarta (batas paling cepat tanggal berangkat trip, FR-B04)
export function tomorrowWib(now: Date = new Date()): string {
  return new Date(now.getTime() + WIB_OFFSET_MS + DAY_MS).toISOString().slice(0, 10);
}

// true jika teks adalah tanggal NYATA berformat YYYY-MM-DD (menolak "2026-02-31", "2026-13-01")
export function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Tanggal "hari ini + n hari" menurut jam Jakarta (format YYYY-MM-DD). Dipakai terutama di test.
export function addDaysWib(days: number, now: Date = new Date()): string {
  return new Date(now.getTime() + WIB_OFFSET_MS + days * DAY_MS).toISOString().slice(0, 10);
}

// Menggeser tanggal (YYYY-MM-DD) sebanyak n hari: shiftDateOnly('2026-12-20', -7) = '2026-12-13'.
// Murni hitungan kalender (tidak bergantung zona waktu server).
export function shiftDateOnly(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00.000Z`).getTime() + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}
