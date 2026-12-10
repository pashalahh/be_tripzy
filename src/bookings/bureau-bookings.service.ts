import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Booking } from './entities/booking.entity.js';
import { BookingPassenger } from './entities/booking-passenger.entity.js';
import { BookingStatus } from './enums/booking.enums.js';
import { CheckInDto, PassengerQueryDto } from './dto/passenger-query.dto.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';

// Daftar peserta dan checklist kehadiran untuk Biro (FR-B07, FR-B08)
@Injectable()
export class BureauBookingsService {
  constructor(
    @InjectRepository(BookingPassenger) private readonly passengerRepository: Repository<BookingPassenger>,
    @InjectRepository(Trip) private readonly tripRepository: Repository<Trip>,
    private readonly bureausService: BureausService,
    private readonly dataSource: DataSource,
  ) {}

  // Daftar peserta HANYA dari pesanan yang sudah lunas (PAID)
  async listPassengers(userId: string, tripId: string, query: PassengerQueryDto) {
    const trip = await this.ownTrip(userId, tripId);
    const { skip, take } = toSkipTake(query);

    const base = () =>
      this.passengerRepository
        .createQueryBuilder('p')
        .innerJoinAndSelect('p.booking', 'b')
        .leftJoinAndSelect('b.pickupPoint', 'pp')
        .where('b.tripId = :tripId', { tripId: trip.id })
        .andWhere('b.status = :paid', { paid: BookingStatus.PAID });

    const qb = base().orderBy('b.createdAt', 'ASC').addOrderBy('p.createdAt', 'ASC').skip(skip).take(take);

    if (query.checkedIn !== undefined) {
      qb.andWhere('p.isCheckedIn = :checkedIn', { checkedIn: query.checkedIn });
    }
    if (query.search) {
      qb.andWhere('(b.bookingCode ILIKE :search OR p.fullName ILIKE :search)', {
        search: `%${escapeLike(query.search)}%`,
      });
    }

    const [rows, total] = await qb.getManyAndCount();

    // Ringkasan untuk Biro: "42 peserta, 17 sudah hadir"
    const totalPassengers = await base().getCount();
    const checkedInCount = await base().andWhere('p.isCheckedIn = true').getCount();

    const items = rows.map((p) => ({
      passengerId: p.id,
      fullName: p.fullName,
      phone: p.phone,
      bookingCode: p.booking.bookingCode,
      pickupPoint: p.booking.pickupPoint?.name ?? null,
      isCheckedIn: p.isCheckedIn,
      checkedInAt: p.checkedInAt,
    }));

    return {
      ...paginate(items, total, query.page, query.limit),
      summary: { totalPassengers, checkedIn: checkedInCount, notYetCheckedIn: totalPassengers - checkedInCount },
    };
  }

  // Mencentang / membatalkan centang kehadiran
  async checkIn(userId: string, tripId: string, passengerId: string, dto: CheckInDto) {
    const trip = await this.ownTrip(userId, tripId);

    const passenger = await this.dataSource.transaction(async (manager) => {
      const found = await manager.getRepository(BookingPassenger).findOneBy({ id: passengerId });
      if (!found) throw this.passengerNotFound();

      // Kunci pesanan: check-in tidak bisa berjalan bersamaan dengan pembatalan pesanan yang sama
      const booking = await manager
        .getRepository(Booking)
        .findOne({ where: { id: found.bookingId }, lock: { mode: 'pessimistic_write' } });
      if (!booking || booking.tripId !== trip.id) throw this.passengerNotFound();

      if (booking.status !== BookingStatus.PAID) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.BOOKING_STATUS_INVALID,
          'Hanya peserta dari pesanan yang sudah lunas yang dapat dicentang',
        );
      }

      found.isCheckedIn = dto.checkedIn;
      found.checkedInAt = dto.checkedIn ? new Date() : null;
      return await manager.getRepository(BookingPassenger).save(found);
    });

    return {
      message: dto.checkedIn ? 'Peserta ditandai hadir' : 'Centang kehadiran dibatalkan',
      passenger: {
        passengerId: passenger.id,
        fullName: passenger.fullName,
        isCheckedIn: passenger.isCheckedIn,
        checkedInAt: passenger.checkedInAt,
      },
    };
  }

  // Trip harus milik Biro yang login. Trip Biro lain -> 403 (sesuai TC-14 PRD).
  private async ownTrip(userId: string, tripId: string): Promise<Trip> {
    const bureau = await this.bureausService.findByUserId(userId);
    if (!bureau) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Profil Biro tidak ditemukan');
    }

    const trip = await this.tripRepository.findOneBy({ id: tripId });
    if (!trip) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
    }
    if (trip.bureauId !== bureau.id) {
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, 'Trip ini bukan milik Biro Anda');
    }
    return trip;
  }

  private passengerNotFound(): AppException {
    return new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Peserta tidak ditemukan pada trip ini');
  }
}
