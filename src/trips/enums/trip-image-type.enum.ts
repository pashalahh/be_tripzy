// Jenis foto trip (Kamus Data v5 Bab 12)
export enum TripImageType {
  GALLERY = 'GALLERY', // poster / foto destinasi (minimal 1 untuk terbit, ada 1 sampul/primary)
  RUNDOWN = 'RUNDOWN', // foto jadwal acara (WAJIB untuk terbit)
  VEHICLE = 'VEHICLE', // foto kendaraan (opsional)
  ACCOMMODATION = 'ACCOMMODATION', // foto penginapan (opsional)
}

// Batas jumlah foto per jenis dalam satu trip (mencegah penyimpanan membengkak)
export const MAX_IMAGES_PER_TYPE: Record<TripImageType, number> = {
  [TripImageType.GALLERY]: 10,
  [TripImageType.RUNDOWN]: 3,
  [TripImageType.VEHICLE]: 5,
  [TripImageType.ACCOMMODATION]: 5,
};
