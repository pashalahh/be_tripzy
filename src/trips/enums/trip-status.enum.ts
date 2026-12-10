// Siklus hidup trip (Kamus Data v5 Bab 10):
//   DRAFT ──terbitkan──▶ PUBLISHED ──tutup pendaftaran──▶ CLOSED ──(otomatis, scheduler)──▶ COMPLETED
//     └──────────────── batalkan (dari DRAFT / PUBLISHED / CLOSED) ───────────────▶ CANCELLED
export enum TripStatus {
  DRAFT = 'DRAFT',
  PUBLISHED = 'PUBLISHED',
  CLOSED = 'CLOSED',
  CANCELLED = 'CANCELLED',
  COMPLETED = 'COMPLETED',
}

// Status yang boleh dilihat Wisatawan di Detail Trip (selama tidak disembunyikan Admin)
export const PUBLIC_DETAIL_STATUSES: TripStatus[] = [TripStatus.PUBLISHED, TripStatus.CLOSED];

// Status yang masih boleh diubah isinya oleh Biro
export const EDITABLE_STATUSES: TripStatus[] = [
  TripStatus.DRAFT,
  TripStatus.PUBLISHED,
  TripStatus.CLOSED,
];
