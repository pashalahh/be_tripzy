import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, In, Repository } from 'typeorm';
import { TripWeatherPrediction } from './entities/trip-weather-prediction.entity.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { PUBLIC_DETAIL_STATUSES, TripStatus } from '../trips/enums/trip-status.enum.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { AiClientService } from '../ai/ai-client.service.js';
import { FORECAST_MAX_DAYS, OpenMeteoClient } from './open-meteo.client.js';
import { type DayWeather, buildAdvice, dateRange, shiftDate } from './weather.util.js';
import { WeatherCondition } from './enums/weather-condition.enum.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { addDaysWib, todayWib } from '../common/utils/wib-date.util.js';

const STALE_AFTER_HOURS = 6;
const MAX_TRIP_DAYS = 14;
const MAX_PREVIEW_AHEAD_DAYS = 730; // 2 tahun ke depan

export interface WeatherDayView extends DayWeather {
  advice: string | null;
  modelVersion: string | null;
}

export interface WeatherView {
  days: WeatherDayView[];
  stale: boolean;
}

@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);
  private readonly inFlightRefreshes = new Map<string, Promise<WeatherDayView[]>>();
  private isCronRunning = false;

  constructor(
    @InjectRepository(TripWeatherPrediction)
    private readonly predictionRepository: Repository<TripWeatherPrediction>,
    @InjectRepository(Trip) private readonly tripRepository: Repository<Trip>,
    private readonly dataSource: DataSource,
    private readonly openMeteo: OpenMeteoClient,
    private readonly ai: AiClientService,
    private readonly config: ConfigService,
  ) {}

  async getForTripForUser(tripId: string, user: JwtPayload): Promise<{ tripId: string } & WeatherView> {
    const trip = await this.tripRepository.findOne({ where: { id: tripId }, relations: { bureau: { user: true } } });
    if (!trip || !this.canView(trip, user)) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
    }
    return { tripId: trip.id, ...(await this.getForTrip(trip)) };
  }

  async getForTrip(trip: Trip): Promise<WeatherView> {
    const dates = dateRange(trip.departureDate, trip.returnDate, MAX_TRIP_DAYS);
    const stored = await this.predictionRepository.find({ where: { tripId: trip.id }, order: { targetDate: 'ASC' } });

    // Trip yang sudah berlalu tidak perlu memanggil Open-Meteo lagi
    if (dates.length === 0 || trip.returnDate < todayWib()) {
      return { days: stored.map((s) => this.toView(s)), stale: false };
    }

    const complete = dates.every((d) => stored.some((s) => s.targetDate === d));
    const fresh =
      stored.length > 0 && Date.now() - Math.min(...stored.map((s) => s.updatedAt.getTime())) < STALE_AFTER_HOURS * 3_600_000;
    if (complete && fresh) return { days: stored.map((s) => this.toView(s)), stale: false };

    try {
      return { days: await this.refreshTripDeduplicated(trip), stale: false };
    } catch (error) {
      if (stored.length > 0) return { days: stored.map((s) => this.toView(s)), stale: true };
      throw error;
    }
  }

  async preview(destinationId: string, startDate: string, endDate: string): Promise<WeatherDayView[]> {
    const today = todayWib();
    const maxDate = shiftDate(today, MAX_PREVIEW_AHEAD_DAYS);

    if (startDate > endDate) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'startDate tidak boleh setelah endDate');
    }
    if (startDate < today) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'startDate tidak boleh sebelum hari ini');
    }
    if (endDate > maxDate) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Tanggal pratinjau maksimal 2 tahun ke depan');
    }

    const destination = await this.dataSource.getRepository(Destination).findOneBy({ id: destinationId });
    if (!destination) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Destinasi tidak ditemukan');

    const { days, modelVersion } = await this.predict(destination, dateRange(startDate, endDate, MAX_TRIP_DAYS));
    return days.map((day) => ({ ...day, advice: buildAdvice(day), modelVersion }));
  }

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

  async adviceFor(tripId: string, date: string): Promise<string | null> {
    const row = await this.predictionRepository.findOneBy({ tripId, targetDate: date });
    return row?.advice ?? null;
  }

  async refreshTrip(trip: Trip): Promise<WeatherDayView[]> {
    const dates = dateRange(trip.departureDate, trip.returnDate, MAX_TRIP_DAYS);
    if (dates.length === 0) return [];

    const destination = await this.dataSource.getRepository(Destination).findOneBy({ id: trip.destinationId });
    if (!destination) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Destinasi tidak ditemukan');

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
      await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`weather:${trip.id}`]);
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

  // Mencegah thundering herd jika banyak pengguna membuka trip yang sama saat cache basi
  private refreshTripDeduplicated(trip: Trip): Promise<WeatherDayView[]> {
    const existing = this.inFlightRefreshes.get(trip.id);
    if (existing) return existing;

    const promise = this.refreshTrip(trip).finally(() => {
      this.inFlightRefreshes.delete(trip.id);
    });
    this.inFlightRefreshes.set(trip.id, promise);
    return promise;
  }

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

  @Cron('0 */6 * * *')
  async handleCron(): Promise<void> {
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;
    if (this.isCronRunning) return;

    this.isCronRunning = true;
    try {
      const today = todayWib();
      const until = addDaysWib(30);
      const trips = await this.tripRepository.find({
        where: {
          status: In([TripStatus.PUBLISHED, TripStatus.CLOSED]),
          departureDate: Between(today, until),
        },
        order: { departureDate: 'ASC' },
        take: 200,
      });

      let ok = 0;
      for (const trip of trips) {
        try {
          await this.refreshTripDeduplicated(trip);
          ok += 1;
        } catch (error) {
          this.logger.warn(`Gagal memperbarui cuaca trip ${trip.id}: ${(error as Error).message}`);
        }
      }
      if (ok > 0) this.logger.log(`Prediksi cuaca diperbarui untuk ${ok} trip`);
    } catch (error) {
      this.logger.error('Penjadwal cuaca gagal', error instanceof Error ? error.stack : String(error));
    } finally {
      this.isCronRunning = false;
    }
  }

  private canView(trip: Trip, user: JwtPayload): boolean {
    if (user.role === UserRole.ADMIN) return true;
    if (user.role === UserRole.BIRO && trip.bureau?.userId === user.sub) return true;
    if (trip.isCustom) return trip.ownerUserId === user.sub;
    return (
      PUBLIC_DETAIL_STATUSES.includes(trip.status) &&
      !trip.isHidden &&
      trip.bureau?.verificationStatus === VerificationStatus.VERIFIED &&
      trip.bureau?.user?.isActive === true
    );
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