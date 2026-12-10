import {
  Check, Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne,
  PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn,
} from 'typeorm';
import { Trip } from '../../trips/entities/trip.entity.js';
import { WeatherCondition } from '../enums/weather-condition.enum.js';
import { decimalTransformer } from '../../common/transformers/decimal.transformer.js';

const CONDITIONS = Object.values(WeatherCondition).map((v) => `'${v}'`).join(', ');

// Prediksi cuaca harian per trip (Kamus Data tabel 14). Satu baris per trip per tanggal.
@Entity({ name: 'trip_weather_predictions' })
@Unique('UQ_trip_weather_trip_date', ['tripId', 'targetDate'])
@Check('CHK_trip_weather_condition', `"weather_condition" IN (${CONDITIONS})`)
@Check('CHK_trip_weather_rain', '"rain_probability" IS NULL OR "rain_probability" BETWEEN 0 AND 100')
export class TripWeatherPrediction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Trip, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'trip_id' })
  trip: Relation<Trip>;

  @Column({ name: 'trip_id', type: 'uuid' })
  tripId: string;

  @Column({ name: 'target_date', type: 'date' })
  targetDate: string;

  @Column({ name: 'weather_condition', type: 'varchar', length: 30 })
  weatherCondition: WeatherCondition;

  @Column({ name: 'temp_min', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  tempMin: number | null;

  @Column({ name: 'temp_max', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  tempMax: number | null;

  @Column({ name: 'rain_probability', type: 'smallint', nullable: true })
  rainProbability: number | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  advice: string | null;

  // openmeteo-forecast | climatology-v1 | ml-v1.0
  @Column({ name: 'model_version', type: 'varchar', length: 30, nullable: true })
  modelVersion: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
