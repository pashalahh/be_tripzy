import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { TripWeatherPrediction } from './entities/trip-weather-prediction.entity.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { TripStatus } from '../trips/enums/trip-status.enum.js';
import { AiClientService } from '../ai/ai-client.service.js';
import { FORECAST_MAX_DAYS, OpenMeteoClient } from './open-meteo.client.js';
import { type DayWeather, buildAdvice, dateRange } from './weather.util.js';
import { WeatherCondition } from './enums/weather-condition.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { addDaysWib, todayWib } from '../common/utils/wib-date.util.js';

const STALE_AFTER_HOURS = 6;
const MAX_TRIP_DAYS = 14;

export interface WeatherDayView extends DayWeather {
  advice: string | null;
  modelVersion: string | null;
}

export interface WeatherView {
  days: WeatherDayView[];
  // true = pembaruan gagal sehingga yang ditampilkan data tersimpan sebelumnya
  stale: boolean;
}

@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);

  constructor(
    @InjectRepository(TripWeatherPrediction)
    private readonly predictionRepository: Repository<TripWeatherPrediction>,
    @InjectRepository(Trip) private readonly tripRepository: Repository<Trip>,
    private readonly dataSource: DataSource,
    private readonly openMeteo: OpenMeteoClient,
    private readonly ai: AiClientService,
    private readonly config: ConfigService,
  ) {}

  // ===== Dipakai endpoint: kembalikan data tersimpan, perbarui bila kosong/basi =====
  async getForTrip(trip: Trip): Promise<WeatherView> {
    const dates = dateRange(trip.departureDate, trip.returnDate, MAX_TRIP_DAYS);
    const stored = await this.predictionRepository.find({ where: { tripId: trip.id }, order: { targetDate: 'ASC' } });

    const complete = dates.every((d) => stored.some((s) => s.targetDate === d));
    const fresh = stored.length > 0 && Date.now() - Math.min(...stored.map((s) => s.updatedAt.getTime())) < STALE_AFTER_HOURS * 3_600_000;
    if (complete && fresh) return { days: stored.map((s) => this.toView(s)), stale: false };

    try {
      return { days: await this.refreshTrip(trip), stale: false };
    } catch (error) {
      // Sumber cuaca bermasalah: tampilkan data lama jika ada, jangan membuat detail trip ikut gagal
      if (stored.length > 0) return { days: stored.map((s) => this.toView(s)), stale: true };
      throw error;
    }
  }

  // Dipakai Biro saat menyusun trip (belum disimpan ke database)
  async preview(destinationId: string, startDate: string, endDate: string): Promise<WeatherDayView[]> {
    if (startDate > endDate) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'startDate tidak boleh setelah endDate');
    }
    const destination = await this.dataSource.getRepository(Destination).findOneBy({ id: destinationId });
    if (!destination) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Destinasi tidak ditemukan');

    const { days, modelVersion } = await this.predict(destination, dateRange(startDate, endDate, MAX_TRIP_DAYS));
    return days.map((day) => ({ ...day, advice: buildAdvice(day), modelVersion }));
  }

  // Kondisi cuaca PADA HARI KEBERANGKATAN untuk banyak trip (satu query, hanya data tersimpan: tidak memanggil jaringan).
  // Dipakai rekomendasi. Trip tanpa data tidak muncul di hasil.
  async departureConditions(tripIds: string[]): Promise<Map<string, WeatherCondition>> {
    const result = new Map<string, WeatherCondition>();
    if (tripIds.length === 0) return result;

    const rows: { trip_id: string; weather_condition: WeatherCondition }[] = await this.dataSource.query(
      `SELECT p.trip_id, p.weather_condition
         FROM trip_weather_predictions p
         JOIN trips t ON t.id = p.trip_id AND t.departure_date = p.target_date
        WHERE p.trip_id = ANY($1::uuid[])`,
      [tripIds],
    );
    for (const row of rows) result.set(row.trip_id, row.weather_condition);
    return result;
  }

  // Saran cuaca untuk satu tanggal (dipakai isi pengingat). Tidak pernah melempar error.
  async adviceFor(tripId: string, date: string): Promise<string | null> {
    const row = await this.predictionRepository.findOneBy({ tripId, targetDate: date });
    return row?.advice ?? null;
  }

  // ===== Perbarui prediksi satu trip. Hapus tanggal lama + simpan yang baru = SATU transaksi. =====
  async refreshTrip(trip: Trip): Promise<WeatherDayView[]> {
    const destination = await this.dataSource.getRepository(Destination).findOneBy({ id: trip.destinationId });
    if (!destination) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Destinasi tidak ditemukan');

    const dates = dateRange(trip.departureDate, trip.returnDate, MAX_TRIP_DAYS);
    // Panggilan jaringan DI LUAR transaksi (materi dosen)
    const { days, modelVersion } = await this.predict(destination, dates);

    const rows = days.map((day) => ({
      tripId: trip.id,
      targetDate: day.targetDate,
      weatherCondition: day.weatherCondition,
      tempMin: day.tempMin,
      tempMax: day.tempMax,
      rainProbability: day.rainProbability,
      advice: buildAdvice(day),
      modelVersion,
    }));

    await this.dataSource.transaction(async (manager) => {
      await manager.query(`DELETE FROM trip_weather_predictions WHERE trip_id = $1 AND target_date <> ALL($2::date[])`, [trip.id, dates]);
      await manager
        .createQueryBuilder()
        .insert()
        .into(TripWeatherPrediction)
        .values(rows)
        .orUpdate(
          ['weather_condition', 'temp_min', 'temp_max', 'rain_probability', 'advice', 'model_version', 'updated_at'],
          ['trip_id', 'target_date'],
        )
        .execute();
    });

    return rows.map((r) => ({ ...r, tempMin: r.tempMin, tempMax: r.tempMax }));
  }

  // Pilih sumber: <=16 hari = prakiraan Open-Meteo. Lebih jauh = model ML jika ada, kalau tidak klimatologi.
  private async predict(destination: Destination, dates: string[]): Promise<{ days: DayWeather[]; modelVersion: string }> {
    const horizon = addDaysWib(FORECAST_MAX_DAYS - 1);
    const near = dates.filter((d) => d <= horizon);
    const far = dates.filter((d) => d > horizon);
    const { latitude, longitude } = destination;

    const result: DayWeather[] = [];
    let modelVersion = 'openmeteo-forecast';

    if (near.length > 0) result.push(...(await this.openMeteo.forecast(latitude, longitude, near)));

    if (far.length > 0) {
      const ml = await this.ai.predictWeather({ latitude, longitude, dates: far });
      if (ml) {
        modelVersion = near.length > 0 ? 'mixed' : ml.modelVersion;
        result.push(
          ...ml.days.map((d) => ({
            targetDate: d.targetDate,
            weatherCondition: d.weatherCondition as DayWeather['weatherCondition'],
            tempMin: d.tempMin ?? null,
            tempMax: d.tempMax ?? null,
            rainProbability: d.rainProbability ?? null,
          })),
        );
      } else {
        modelVersion = near.length > 0 ? 'mixed' : 'climatology-v1';
        result.push(...(await this.openMeteo.climatology(latitude, longitude, far)));
      }
    }

    result.sort((a, b) => a.targetDate.localeCompare(b.targetDate));
    return { days: result, modelVersion };
  }

  // Pembaruan berkala untuk trip yang akan berangkat dalam 30 hari
  @Cron('0 */6 * * *')
  async handleCron(): Promise<void> {
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;

    try {
      const trips = await this.tripRepository.find({
        where: { status: In([TripStatus.PUBLISHED, TripStatus.CLOSED]) },
        order: { departureDate: 'ASC' },
        take: 200,
      });
      const today = todayWib();
      const until = addDaysWib(30);
      let ok = 0;
      for (const trip of trips.filter((t) => t.departureDate >= today && t.departureDate <= until)) {
        try {
          await this.refreshTrip(trip);
          ok += 1;
        } catch (error) {
          this.logger.warn(`Gagal memperbarui cuaca trip ${trip.id}: ${(error as Error).message}`);
        }
      }
      if (ok > 0) this.logger.log(`Prediksi cuaca diperbarui untuk ${ok} trip`);
    } catch (error) {
      this.logger.error('Penjadwal cuaca gagal', error instanceof Error ? error.stack : String(error));
    }
  }

  private toView(row: TripWeatherPrediction): WeatherDayView {
    return {
      targetDate: row.targetDate,
      weatherCondition: row.weatherCondition,
      tempMin: row.tempMin,
      tempMax: row.tempMax,
      rainProbability: row.rainProbability,
      advice: row.advice,
      modelVersion: row.modelVersion,
    };
  }
}
