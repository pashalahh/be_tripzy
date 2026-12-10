// Alasan login gagal yang dicatat di login_logs (hanya Admin yang bisa membaca)
export enum LoginFailReason {
  EMAIL_NOT_FOUND = 'Email tidak terdaftar',
  WRONG_PASSWORD = 'Password salah',
  ACCOUNT_INACTIVE = 'Akun dinonaktifkan',
  LOCKED = 'Terlalu banyak percobaan',
}
