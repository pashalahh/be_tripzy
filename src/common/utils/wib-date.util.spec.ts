import { shiftDateOnly, isValidDateOnly, todayWib, tomorrowWib } from './wib-date.util.js';

describe('wib-date.util', () => {
  it('todayWib: pukul 20:00 UTC sudah hari berikutnya di Jakarta (UTC+7)', () => {
    expect(todayWib(new Date('2026-12-01T20:00:00.000Z'))).toBe('2026-12-02');
  });

  it('todayWib: pukul 16:59 UTC masih hari yang sama di Jakarta', () => {
    expect(todayWib(new Date('2026-12-01T16:59:00.000Z'))).toBe('2026-12-01');
  });

  it('tomorrowWib: satu hari setelah hari ini versi Jakarta, termasuk pergantian bulan/tahun', () => {
    expect(tomorrowWib(new Date('2026-12-31T20:00:00.000Z'))).toBe('2027-01-02');
  });

  it('isValidDateOnly menerima tanggal nyata dan menolak yang tidak mungkin', () => {
    expect(isValidDateOnly('2026-12-12')).toBe(true);
    expect(isValidDateOnly('2028-02-29')).toBe(true); // tahun kabisat
    expect(isValidDateOnly('2026-02-29')).toBe(false); // bukan kabisat
    expect(isValidDateOnly('2026-02-31')).toBe(false);
    expect(isValidDateOnly('2026-13-01')).toBe(false);
    expect(isValidDateOnly('12-12-2026')).toBe(false);
    expect(isValidDateOnly('2026-12-12T10:00:00Z')).toBe(false);
  });
});

describe('addDaysWib', () => {
  it('menambah/mengurangi hari dari tanggal Jakarta', async () => {
    const { addDaysWib } = await import('./wib-date.util.js');
    const now = new Date('2026-12-31T20:00:00.000Z'); // 1 Jan 2027 pukul 03:00 WIB
    expect(addDaysWib(0, now)).toBe('2027-01-01');
    expect(addDaysWib(1, now)).toBe('2027-01-02');
    expect(addDaysWib(-1, now)).toBe('2026-12-31');
  });

  it('shiftDateOnly: menggeser tanggal lintas bulan dan tahun', () => {
    expect(shiftDateOnly('2026-12-20', -7)).toBe('2026-12-13');
    expect(shiftDateOnly('2026-12-03', -7)).toBe('2026-11-26');
    expect(shiftDateOnly('2026-01-03', -7)).toBe('2025-12-27');
    expect(shiftDateOnly('2026-02-27', 3)).toBe('2026-03-02');
  });
});
