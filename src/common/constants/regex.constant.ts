// Nomor HP Indonesia: 08xx..., 628xx..., atau +628xx...
export const PHONE_ID_REGEX = /^(\+62|62|0)8[1-9][0-9]{6,11}$/;

// Telepon kantor (boleh telepon rumah/kantor): angka, spasi, +, -
export const COMPANY_PHONE_REGEX = /^[0-9+\-\s]{6,20}$/;

// Password (PRD Lampiran B.3): minimal 8 karakter, ada 1 angka, ada 1 simbol.
// Polanya sama persis dengan yang dipakai di Flutter.
export const PASSWORD_REGEX = /^(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,}$/;
export const PASSWORD_MESSAGE =
  'Password minimal 8 karakter dengan angka dan simbol, contoh: Tripzy#2026';

// Tanggal format YYYY-MM-DD (untuk filter tanggal)
export const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
