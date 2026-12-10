import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TripsController } from './trips.controller.js';
import { BureauTripsController } from './bureau-trips.controller.js';
import { AdminTripsController } from './admin-trips.controller.js';
import { TripsService } from './trips.service.js';
import { BureauTripsService } from './bureau-trips.service.js';
import { AdminTripsService } from './admin-trips.service.js';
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
    BureausModule, // BureausService (dipakai VerifiedBureauGuard dan untuk mencari profil Biro)
    NotificationsModule, // notifikasi ke Biro saat trip disembunyikan
    RatingsModule, // rating rata-rata untuk rekomendasi
    WeatherModule, // cuaca saat berangkat untuk rekomendasi
  ],
  controllers: [TripsController, BureauTripsController, AdminTripsController],
  providers: [
    TripsService,
    BureauTripsService,
    AdminTripsService,
    TripViewService,
    RecommendationsService,
    TripSeatsService,
    TripImageStorageService,
  ],
  // Modul Booking nanti membutuhkan ini untuk menghitung kursi
  exports: [TripSeatsService, RecommendationsService],
})
export class TripsModule {}
