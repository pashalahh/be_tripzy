import { WeatherCondition } from '../weather/enums/weather-condition.enum.js';

// Bobot (total 100). Mudah disesuaikan di satu tempat.
export const WEIGHTS = { price: 30, destination: 15, category: 10, rating: 20, weather: 15, availability: 10 } as const;

export interface ScoreInput {
  price: number;
  budget?: number;
  destinationMatch: boolean;
  categoryMatch: boolean;
  rating: { average: number; count: number } | null;
  weather: WeatherCondition | null;
  seatsLeft: number;
  capacity: number;
  people: number;
}

export interface ScoreResult {
  score: number;
  reasons: string[];
}

const WEATHER_POINTS: Record<WeatherCondition, number> = {
  [WeatherCondition.CERAH]: 1,
  [WeatherCondition.BERAWAN]: 0.7,
  [WeatherCondition.HUJAN_RINGAN]: 0.3,
  [WeatherCondition.HUJAN_LEBAT]: 0,
};

const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;

// Memberi skor 0-100 dan alasan yang bisa ditampilkan ke Wisatawan ("kenapa trip ini direkomendasikan")
export function scoreTrip(input: ScoreInput): ScoreResult {
  const reasons: string[] = [];
  let score = 0;

  // Harga: makin murah dibanding budget makin baik. Tanpa budget = nilai netral.
  if (input.budget && input.budget > 0) {
    const ratio = Math.min(1, input.price / input.budget);
    score += WEIGHTS.price * (0.35 + 0.65 * (1 - ratio));
    reasons.push(`Harga ${rupiah(input.price)}, di bawah budget ${rupiah(input.budget)}`);
  } else {
    score += WEIGHTS.price * 0.5;
  }

  if (input.destinationMatch) {
    score += WEIGHTS.destination;
    reasons.push('Sesuai destinasi yang dicari');
  }
  if (input.categoryMatch) {
    score += WEIGHTS.category;
    reasons.push('Sesuai kategori yang dicari');
  }

  // Rating: dipercaya penuh setelah 5 ulasan. Trip tanpa ulasan mendapat nilai netral (tidak dihukum).
  if (input.rating && input.rating.count > 0) {
    const confidence = Math.min(1, input.rating.count / 5);
    const value = (input.rating.average / 5) * confidence + 0.5 * (1 - confidence);
    score += WEIGHTS.rating * value;
    if (input.rating.average >= 4) reasons.push(`Rating ${input.rating.average} dari ${input.rating.count} ulasan`);
  } else {
    score += WEIGHTS.rating * 0.5;
  }

  if (input.weather) {
    score += WEIGHTS.weather * WEATHER_POINTS[input.weather];
    if (input.weather === WeatherCondition.CERAH) reasons.push('Cuaca diprediksi cerah saat berangkat');
  } else {
    score += WEIGHTS.weather * 0.5;
  }

  // Ketersediaan: semakin lega kursi tersisa dibanding kebutuhan, semakin baik
  const spare = Math.max(0, input.seatsLeft - input.people);
  score += WEIGHTS.availability * Math.min(1, spare / Math.max(1, input.capacity * 0.5));
  if (input.people > 1) reasons.push(`Kursi cukup untuk ${input.people} orang`);

  return { score: Math.round(score * 10) / 10, reasons };
}
