export interface LocalIntent {
  intent: 'sapaan' | 'cari_trip' | 'cuaca' | 'bantuan_pembayaran' | 'rating' | 'tidak_paham';
  confidence: number;
  budget?: number;
  people?: number;
}

const MAX_BUDGET_IDR = 1_000_000_000;
const MAX_PEOPLE = 100;

export function parseBudget(text: string): number | undefined {
  const lower = text.toLowerCase();
  const unit = lower.match(/(\d+(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|k)\b/);
  if (unit) {
    const value = parseFloat(unit[1].replace(',', '.'));
    const factor = unit[2] === 'juta' || unit[2] === 'jt' ? 1_000_000 : 1_000;
    const amount = Math.round(value * factor);
    return amount > 0 && amount <= MAX_BUDGET_IDR ? amount : undefined;
  }
  const plain = lower.match(/\b(\d{1,3}(?:\.\d{3}){1,3})\b/);
  if (plain) {
    const amount = parseInt(plain[1].replace(/\./g, ''), 10);
    return amount > 0 && amount <= MAX_BUDGET_IDR ? amount : undefined;
  }
  return undefined;
}

export function parsePeople(text: string): number | undefined {
  const match = text.toLowerCase().match(/(\d{1,2})\s*(orang|org|peserta|pax)\b/);
  if (!match) return undefined;
  const count = parseInt(match[1], 10);
  return count >= 1 && count <= MAX_PEOPLE ? count : undefined;
}

export function detectLocalIntent(message: string): LocalIntent {
  const text = message.toLowerCase();
  const has = (...words: string[]) => words.some((w) => text.includes(w));

  const budget = parseBudget(text);
  const people = parsePeople(text);

  if (has('trip', 'wisata', 'liburan', 'paket', 'rekomendasi', 'jalan-jalan', 'berlibur', 'budget', 'anggaran') || budget !== undefined) {
    return { intent: 'cari_trip', confidence: 0.6, budget, people };
  }
  if (has('cuaca', 'hujan', 'panas', 'suhu')) return { intent: 'cuaca', confidence: 0.6 };
  if (has('bayar', 'pembayaran', 'refund', 'pengembalian dana', 'transfer')) return { intent: 'bantuan_pembayaran', confidence: 0.6 };
  if (has('rating', 'ulasan', 'review', 'nilai')) return { intent: 'rating', confidence: 0.55 };
  if (/\b(halo|hai|hi|hello|pagi|siang|sore|malam|assalamualaikum)\b/.test(text)) return { intent: 'sapaan', confidence: 0.7 };
  return { intent: 'tidak_paham', confidence: 0.2 };
}

export const STATIC_REPLIES: Record<LocalIntent['intent'], string> = {
  sapaan: 'Halo! Saya asisten Tripzy. Ceritakan trip yang Anda cari, misalnya: "trip 2 hari budget 1 juta untuk 4 orang".',
  cari_trip: 'Berikut trip yang mungkin cocok untuk Anda.',
  cuaca: 'Prediksi cuaca harian tersedia di halaman Detail Trip, lengkap dengan saran perlengkapan.',
  bantuan_pembayaran:
    'Pembayaran dilakukan lewat Midtrans dalam 12 jam setelah memesan. Pembatalan sebelum H-7 mendapat refund sesuai kebijakan; statusnya bisa dilihat di Detail Pesanan.',
  rating: 'Anda bisa memberi rating setelah trip selesai, lewat Detail Pesanan.',
  tidak_paham: 'Maaf, saya belum paham maksud Anda. Coba tulis, misalnya: "cari trip ke Bromo budget 1 juta".',
};