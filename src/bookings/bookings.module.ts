import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from './entities/booking.entity.js';
import { BookingPassenger } from './entities/booking-passenger.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingLog } from './entities/booking-log.entity.js';
import { BookingsController } from './bookings.controller.js';
import { PaymentsController } from './payments.controller.js';
import { BureauBookingsController } from './bureau-bookings.controller.js';
import { AdminBookingsController } from './admin-bookings.controller.js';
import { AdminRefundsController } from './admin-refunds.controller.js';
import { RefundsService } from './refunds.service.js';
import { BookingsService } from './bookings.service.js';
import { PaymentsService } from './payments.service.js';
import { MidtransGatewayService } from './midtrans-gateway.service.js';
import { BookingExpiryService } from './booking-expiry.service.js';
import { BookingLogsService } from './booking-logs.service.js';
import { BureauBookingsService } from './bureau-bookings.service.js';
import { AdminBookingsService } from './admin-bookings.service.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { TripImage } from '../trips/entities/trip-image.entity.js';
import { User } from '../user/entities/user.entity.js';
import { TripsModule } from '../trips/trips.module.js';
import { BureausModule } from '../bureaus/bureaus.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ChatModule } from '../chat/chat.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Booking, BookingPassenger, Payment, BookingLog, Trip, TripImage, User]),
    TripsModule, // TripSeatsService: penghitung kursi (BR-02)
    BureausModule, // BureausService: mencari profil Biro
    NotificationsModule,
    ChatModule, // konfirmasi otomatis ke chat setelah pembayaran
  ],
  controllers: [BookingsController, PaymentsController, BureauBookingsController, AdminBookingsController, AdminRefundsController],
  providers: [
    BookingsService,
    PaymentsService,
    MidtransGatewayService,
    BookingExpiryService,
    BookingLogsService,
    BureauBookingsService,
    AdminBookingsService,
    RefundsService,
  ],
  exports: [BookingsService],
})
export class BookingsModule {}
