// Biaya hash bcrypt. Makin besar makin aman tetapi makin lambat. 12 = standar saat ini.
export const BCRYPT_ROUNDS = 12;

// Batas login gagal berturut-turut untuk satu email (PRD FR-A10)
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 15;

// Ukuran maksimal file unggahan dokumen (PRD FR-B01)
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

// Ukuran maksimal foto profil
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
