import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

// Menghitung kursi yang SUDAH TERPAKAI sebuah trip (BR-02):
//   terpakai = peserta booking PAID + peserta booking PENDING_PAYMENT yang BELUM lewat expires_at
//   kursi tersisa = capacity - terpakai
//
// Pesanan yang belum dibayar menahan kursi hanya selama 12 jam. Begitu lewat batas, kursinya
// otomatis dianggap kosong LANGSUNG di perhitungan ini (tidak perlu menunggu penjadwal mengubah
// statusnya), sehingga kursi tidak pernah "tertahan" lebih lama dari yang seharusnya.
//
// Memakai SQL langsung ke tabel bookings agar TripsModule tidak bergantung pada BookingsModule
// (menghindari saling-impor antar modul).
const RESERVED_CONDITION = `
  deleted_at IS NULL
  AND (status = 'PAID' OR (status = 'PENDING_PAYMENT' AND expires_at > NOW()))`;

@Injectable()
export class TripSeatsService {
  constructor(private readonly dataSource: DataSource) {}

  // Satu trip. Dipakai saat Biro mengubah kapasitas (BR-03) dan SAAT MEMBUAT BOOKING.
  // manager = dipanggil di dalam transaksi, supaya angkanya konsisten dengan baris trip yang terkunci.
  // excludeBookingId = abaikan satu pesanan (dipakai saat memeriksa apakah pesanan itu masih muat).
  async countReserved(
    tripId: string,
    manager?: EntityManager,
    excludeBookingId?: string,
  ): Promise<number> {
    const runner = manager ?? this.dataSource.manager;

    const rows: { reserved: number | string }[] = await runner.query(
      `SELECT COALESCE(SUM(participant_count), 0)::int AS reserved
         FROM bookings
        WHERE trip_id = $1
          AND ${RESERVED_CONDITION}
          AND ($2::uuid IS NULL OR id <> $2::uuid)`,
      [tripId, excludeBookingId ?? null],
    );

    return Number(rows[0]?.reserved ?? 0);
  }

  // Banyak trip sekaligus (daftar trip): hasilnya Map<tripId, kursiTerpakai>.
  // Satu query untuk semua trip supaya daftar tidak lambat (hindari N+1 query).
  async countReservedBulk(tripIds: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>(tripIds.map((id) => [id, 0] as const));
    if (tripIds.length === 0) return result;

    const rows: { trip_id: string; reserved: number | string }[] = await this.dataSource.query(
      `SELECT trip_id, SUM(participant_count)::int AS reserved
         FROM bookings
        WHERE trip_id = ANY($1::uuid[])
          AND ${RESERVED_CONDITION}
        GROUP BY trip_id`,
      [tripIds],
    );

    for (const row of rows) result.set(row.trip_id, Number(row.reserved));
    return result;
  }
}
