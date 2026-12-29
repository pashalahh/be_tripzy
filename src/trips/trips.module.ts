import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TripsController } from './trips.controller.js';
import { BureauTripsController } from './bureau-trips.controller.js';
import { AdminTripsController } from './admin-trips.controller.js';
import { PriceEstimatorController } from './price-estimator.controller.js'; // <-- BARU
import { TripsService } from './trips.service.js';
import { BureauTripsService } from './bureau-trips.service.js';
import { BureauTripImagesService } from './bureau-trip-images.service.js';
import { AdminTripsService } from './admin-trips.service.js';
import { PriceEstimatorService } from './price-estimator.service.js'; // <-- BARU
import { TripViewService } from './trip-view.service.js';
import { RecommendationsService } from './recommendations.service.js';
import { TripSeatsService } from './trip-seats.service.js';
import { TripImageStorageService } from './trip-image-storage.service.js';
import { Trip } from './entities/trip.entity.js';
import { TripCategory } from './entities/trip-category.entity.js';
import { TripImage } from './entities/trip-image.entity.js';
import { TripPickupPoint } from './entities/trip-pickup-point.entity.js';
import { PackageBenefit } from './entities/package-benefit.entity.js';
import { BureausModule } from '../bureaus/bureaus.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RatingsModule } from '../ratings/ratings.module.js';
import { WeatherModule } from '../weather/weather.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Trip, TripCategory, TripImage, TripPickupPoint, PackageBenefit]),
    BureausModule,
    NotificationsModule,
    RatingsModule,
    WeatherModule,
  ],
  controllers: [TripsController, BureauTripsController, AdminTripsController, PriceEstimatorController],
  providers: [
    TripsService,
    BureauTripsService,
    BureauTripImagesService,
    AdminTripsService,
    PriceEstimatorService,
    TripViewService,
    RecommendationsService,
    TripSeatsService,
    TripImageStorageService,
  ],
  exports: [TripSeatsService, RecommendationsService],
})
export class TripsModule {}