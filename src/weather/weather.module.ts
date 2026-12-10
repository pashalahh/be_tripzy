import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TripWeatherPrediction } from './entities/trip-weather-prediction.entity.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { WeatherService } from './weather.service.js';
import { WeatherController } from './weather.controller.js';
import { OpenMeteoClient } from './open-meteo.client.js';
import { AiClientModule } from '../ai/ai-client.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([TripWeatherPrediction, Trip, Destination]), AiClientModule],
  controllers: [WeatherController],
  providers: [WeatherService, OpenMeteoClient],
  exports: [WeatherService],
})
export class WeatherModule {}
