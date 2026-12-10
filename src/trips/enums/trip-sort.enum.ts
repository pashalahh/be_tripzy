// Urutan daftar trip untuk Wisatawan (PRD FR-W02).
// "Rating Tertinggi" sengaja BELUM ada: butuh tabel ratings (modul Rating). Ditambahkan di sana.
export enum TripSort {
  NEWEST = 'NEWEST', // Terbaru (default)
  OLDEST = 'OLDEST', // Terlama
  CHEAPEST = 'CHEAPEST', // Termurah
}
