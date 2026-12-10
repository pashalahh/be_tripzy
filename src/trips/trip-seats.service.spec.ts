import { vi } from 'vitest';
import { TripSeatsService } from './trip-seats.service.js';

describe('TripSeatsService', () => {
  const query = vi.fn();
  const dataSource = { query, manager: { query } };
  const service = new TripSeatsService(dataSource as never);

  beforeEach(() => query.mockReset());

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('countReserved: menjumlah peserta PAID + PENDING_PAYMENT yang belum lewat batas (BR-02)', async () => {
    query.mockResolvedValue([{ reserved: 7 }]);

    await expect(service.countReserved('t1')).resolves.toBe(7);

    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain("status = 'PAID'");
    expect(sql).toContain("status = 'PENDING_PAYMENT' AND expires_at > NOW()");
    expect(sql).toContain('deleted_at IS NULL');
    expect(params).toEqual(['t1', null]);
  });

  it('countReserved: memakai manager transaksi jika diberikan dan bisa mengabaikan satu pesanan', async () => {
    const trxQuery = vi.fn().mockResolvedValue([{ reserved: 2 }]);

    await service.countReserved('t1', { query: trxQuery } as never, 'b9');

    expect(trxQuery).toHaveBeenCalled();
    expect(trxQuery.mock.calls[0][1]).toEqual(['t1', 'b9']);
    expect(query).not.toHaveBeenCalled();
  });

  it('countReserved: tidak ada pesanan -> 0', async () => {
    query.mockResolvedValue([]);
    await expect(service.countReserved('t1')).resolves.toBe(0);
  });

  it('countReservedBulk: trip tanpa pesanan tetap bernilai 0', async () => {
    query.mockResolvedValue([{ trip_id: 't1', reserved: 5 }]);

    const bulk = await service.countReservedBulk(['t1', 't2']);

    expect(bulk.get('t1')).toBe(5);
    expect(bulk.get('t2')).toBe(0);
  });

  it('countReservedBulk: daftar kosong tidak memanggil database', async () => {
    const bulk = await service.countReservedBulk([]);

    expect(bulk.size).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });
});
