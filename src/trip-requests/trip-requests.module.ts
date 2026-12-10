import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TripRequest } from './entities/trip-request.entity.js';
import { TripOffer } from './entities/trip-offer.entity.js';
import { TripRequestsService } from './trip-requests.service.js';
import { BureauTripRequestsController, OfferRundownController, TripRequestsController } from './trip-requests.controller.js';
import { OfferRundownStorageService } from './offer-rundown-storage.service.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { BureausModule } from '../bureaus/bureaus.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([TripRequest, TripOffer]), BureausModule, NotificationsModule, BookingsModule],
  controllers: [TripRequestsController, BureauTripRequestsController, OfferRundownController],
  providers: [TripRequestsService, OfferRundownStorageService],
  exports: [TripRequestsService],
})
export class TripRequestsModule {}
