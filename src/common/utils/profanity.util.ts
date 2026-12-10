// Penyaring kata kasar sederhana untuk ulasan. Komentar yang mengandung kata di daftar ini tidak
// ditolak, tetapi otomatis DISEMBUNYIKAN (is_hidden = true) dan bisa ditinjau Admin.
// Daftar sengaja pendek dan mudah ditambah. Bukan pengganti moderasi manusia.
const BAD_WORDS = [
  'anjing', 'anjir', 'bangsat', 'bajingan', 'kontol', 'memek', 'ngentot', 'goblok', 'tolol', 'bego',
  'babi', 'kampret', 'brengsek', 'keparat', 'sialan', 'jancok', 'jancuk', 'pantek', 'asu', 'tai',
  'kimak', 'pelacur', 'bangke', 'idiot', 'monyet', 'setan', 'iblis',
];

// "4nj1ng", "anjiiiing", "ANJING" -> "anjing"
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[0]/g, 'o')
    .replace(/[1]/g, 'i')
    .replace(/[3]/g, 'e')
    .replace(/[4@]/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/(.)\1+/g, '$1'); // huruf berulang dilipat
}

const BAD_SET = new Set(BAD_WORDS.map(normalize));

export function containsProfanity(text: string | null | undefined): boolean {
  if (!text) return false;
  return normalize(text)
    .split(/[^a-z]+/)
    .some((token) => token.length > 0 && BAD_SET.has(token));
}
