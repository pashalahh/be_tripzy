import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { WeatherCondition } from './enums/weather-condition.enum.js';
import {
  type DayWeather,
  aggregateClimatology,
  findArchiveBaseShift,
  mapWmoCode,
  sameDayYearsAgo,
  shiftDate,
} from './weather.util.js';
import { todayWib } from '../common/utils/wib-date.util.js';

const TIMEOUT_MS = 10_000;
export const FORECAST_MAX_DAYS = 16;
const CLIMATOLOGY_YEARS = 3;
// Open-Meteo ERA5 archive memiliki jeda publikasi sekitar 5 hari; pakai buffer 7 hari agar aman
const ARCHIVE_LAG_DAYS = 7;

type Daily = Record<string, (number | string | null)[]>;

@Injectable()
export class OpenMeteoClient {
  private readonly logger = new Logger(OpenMeteoClient.name);

  async forecast(latitude: number, longitude: number, dates: string[]): Promise<DayWeather[]> {
    const daily = await this.fetchDaily(
      'https://api.open-meteo.com/v1/forecast',
      latitude,
      longitude,
      dates[0],
      dates[dates.length - 1],
      ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max'],
    );

    return dates.map((targetDate) => {
      const i = (daily.time as string[]).indexOf(targetDate);
      if (i < 0) throw this.unavailable(`Tanggal ${targetDate} tidak ada di respons`);
      const code = daily.weather_code?.[i];
      const condition = typeof code === 'number' ? mapWmoCode(code) : WeatherCondition.BERAWAN;
      const rain = daily.precipitation_probability_max?.[i];
      return {
        targetDate,
        weatherCondition: condition,
        tempMax: (daily.temperature_2m_max?.[i] as number | null) ?? null,
        tempMin: (daily.temperature_2m_min?.[i] as number | null) ?? null,
        rainProbability: typeof rain === 'number' ? Math.max(0, Math.min(100, Math.round(rain))) : null,
      };
    });
  }

  // Klimatologi: rata-rata 3 tahun arsip paling mutakhir yang sudah tersedia di Open-Meteo
  async climatology(latitude: number, longitude: number, dates: string[]): Promise<DayWeather[]> {
    const cutoffDate = shiftDate(todayWib(), -ARCHIVE_LAG_DAYS);
    const baseShift = findArchiveBaseShift(dates, cutoffDate);

    const years = await Promise.all(
      Array.from({ length: CLIMATOLOGY_YEARS }, async (_, k) => {
        const back = baseShift + k;
        const mapped = dates.map((d) => sameDayYearsAgo(d, back));
        const daily = await this.fetchDaily(
          'https://archive-api.open-meteo.com/v1/archive',
          latitude,
          longitude,
          mapped[0],
          mapped[mapped.length - 1],
          ['temperature_2m_max', 'temperature_2m_min', 'precipitation_sum'],
        );
        const times = daily.time as string[];
        const pick = (key: string) =>
          mapped.map((d) => {
            const i = times.indexOf(d);
            return i < 0 ? null : ((daily[key]?.[i] as number | null) ?? null);
          });
        return { tempMax: pick('temperature_2m_max'), tempMin: pick('temperature_2m_min'), precip: pick('precipitation_sum') };
      }),
    );
    return aggregateClimatology(dates, years);
  }

  private async fetchDaily(
    base: string,
    latitude: number,
    longitude: number,
    start: string,
    end: string,
    fields: string[],
  ): Promise<Daily> {
    const url = new URL(base);
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set('daily', fields.join(','));
    url.searchParams.set('timezone', 'Asia/Jakarta');
    url.searchParams.set('start_date', start);
    url.searchParams.set('end_date', end);

    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
    } catch (error) {
      throw this.unavailable(`Open-Meteo tidak dapat dihubungi: ${(error as Error).message}`);
    }
    if (!response.ok) throw this.unavailable(`Open-Meteo membalas HTTP ${response.status}`);

    const json = (await response.json().catch(() => null)) as { daily?: Daily } | null;
    if (!json?.daily?.time) throw this.unavailable('Respons Open-Meteo tidak sesuai');
    return json.daily;
  }

  private unavailable(detail: string): AppException {
    this.logger.warn(detail);
    return new AppException(HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.SERVICE_UNAVAILABLE, 'Data cuaca sedang tidak tersedia, coba lagi nanti');
  }
}