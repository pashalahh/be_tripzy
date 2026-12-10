// Karakter % dan _ pada LIKE/ILIKE punya arti khusus (wildcard).
// Fungsi ini membuatnya dibaca sebagai huruf biasa agar pencarian tidak "bocor".
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}
