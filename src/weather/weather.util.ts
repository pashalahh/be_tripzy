import { WeatherCondition } from './enums/weather-condition.enum.js';

export interface DayWeather {
  targetDate: string; // YYYY-MM-DD
  weatherCondition: WeatherCondition;
  tempMin: number | null;
  tempMax: number | null;
  rainProbability: number | null;
}

export function mapWmoCode(code: number): WeatherCondition {
  if (code <= 1) return WeatherCondition.CERAH;
  if (code <= 48) return WeatherCondition.BERAWAN;
  if ([51, 53, 55, 56, 57, 61, 80].includes(code)) return WeatherCondition.HUJAN_RINGAN;
  if ([63, 65, 66, 67, 81, 82, 95, 96, 99].includes(code)) return WeatherCondition.HUJAN_LEBAT;
  return WeatherCondition.BERAWAN;
}

export function buildAdvice(day: Pick<DayWeather, 'weatherCondition' | 'tempMin' | 'tempMax' | 'rainProbability'>): string {
  const tips: string[] = [];
  switch (day.weatherCondition) {
    case WeatherCondition.HUJAN_LEBAT:
      tips.push('Bawa jas hujan, payung, dan bungkus anti air untuk barang elektronik');
      break;
    case WeatherCondition.HUJAN_RINGAN:
      tips.push('Bawa jas hujan dan alas kaki anti licin');
      break;
    case WeatherCondition.CERAH:
      tips.push('Cuaca cerah, bawa air minum yang cukup');
      break;
    default:
      tips.push('Cuaca berawan, tetap siapkan jas hujan lipat');
  }
  if (day.tempMin !== null && day.tempMin < 15) tips.push('bawa jaket tebal');
  if (day.tempMax !== null && day.tempMax >= 32) tips.push('pakai tabir surya dan topi');
  return tips.join(', ').slice(0, 255);
}

export function dateRange(start: string, end: string, maxDays = 14): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (cursor <= last && dates.length < maxDays) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

// Menggeser YYYY-MM-DD sebanyak N hari (bisa negatif maupun positif)
export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Tanggal yang sama pada tahun-tahun sebelumnya. 29 Februari pada tahun bukan kabisat -> 28 Februari.
export function sameDayYearsAgo(date: string, years: number): string {
  const year = Number(date.slice(0, 4)) - years;
  const monthDay = date.slice(5);
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return `${year}-${monthDay === '02-29' && !isLeap ? '02-28' : monthDay}`;
}

// Menentukan selisih tahun minimum (>= 1) agar seluruh rentang tanggal berada <= cutoffDate (arsip tersedia)
export function findArchiveBaseShift(dates: string[], cutoffDate: string): number {
  const lastDate = dates[dates.length - 1];
  let baseShift = 1;
  while (sameDayYearsAgo(lastDate, baseShift) > cutoffDate) {
    baseShift += 1;
  }
  return baseShift;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function aggregateClimatology(
  targetDates: string[],
  years: { tempMax: (number | null)[]; tempMin: (number | null)[]; precip: (number | null)[] }[],
): DayWeather[] {
  return targetDates.map((targetDate, index) => {
    const precips = years.map((y) => y.precip[index]).filter((v): v is number => v !== null && v !== undefined);
    const maxes = years.map((y) => y.tempMax[index]).filter((v): v is number => v !== null && v !== undefined);
    const mins = years.map((y) => y.tempMin[index]).filter((v): v is number => v !== null && v !== undefined);

    const avg = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
    const rainyYears = precips.filter((p) => p >= 1).length;
    const rainProbability = precips.length ? Math.round((rainyYears / precips.length) * 100) : null;
    const avgPrecip = avg(precips) ?? 0;

    let weatherCondition = WeatherCondition.CERAH;
    if ((rainProbability ?? 0) >= 70 || avgPrecip >= 15) weatherCondition = WeatherCondition.HUJAN_LEBAT;
    else if ((rainProbability ?? 0) >= 40) weatherCondition = WeatherCondition.HUJAN_RINGAN;
    else if ((rainProbability ?? 0) >= 20) weatherCondition = WeatherCondition.BERAWAN;

    const tempMax = avg(maxes);
    const tempMin = avg(mins);
    return {
      targetDate,
      weatherCondition,
      tempMax: tempMax === null ? null : round1(tempMax),
      tempMin: tempMin === null ? null : round1(tempMin),
      rainProbability,
    };
  });
}