import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Trip } from './entities/trip.entity.js';
import { TripStatus } from './enums/trip-status.enum.js';
import { TripViewService } from './trip-view.service.js';
import type { TripCardView } from './interfaces/trip-view.interface.js';
import { RecommendationQueryDto } from './dto/recommendation-query.dto.js';
import { scoreTrip } from './recommendation-scoring.js';
import { RatingsService } from '../ratings/ratings.service.js';
import { WeatherService } from '../weather/weather.service.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { escapeLike } from '../common/utils/like.util.js';
import { addDaysWib, todayWib } from '../common/utils/wib-date.util.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

export interface RecommendedTrip {
  trip: TripCardView;
  score: number;
  reasons: string[];
  rating: { average: number; count: number } | null;
  weatherOnDeparture: string | null;
}

// Rekomendasi trip: saring dulu (yang benar-benar bisa dipesan), lalu beri skor dan urutkan.
@Injectable()
export class RecommendationsService {
  constructor(
    @InjectRepository(Trip) private readonly tripRepository: Repository<Trip>,
    private readonly viewService: TripViewService,
    private readonly ratings: RatingsService,
    private readonly weather: WeatherService,
  ) {}


  async recommend(query: RecommendationQueryDto): Promise<{ items: RecommendedTrip[]; total: number }> {
    if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'dateFrom tidak boleh setelah dateTo',
        [{ field: 'dateFrom', message: 'dateFrom tidak boleh setelah dateTo' }],
      );
    }
    const today = todayWib();

    const qb = this.tripRepository
      .createQueryBuilder('trip')
      .innerJoinAndSelect('trip.bureau', 'bureau')
      .innerJoin('bureau.user', 'bureauUser')
      .innerJoinAndSelect('trip.destination', 'destination')
      .where('trip.status = :status', { status: TripStatus.PUBLISHED })
      .andWhere('trip.isHidden = false')
      .andWhere('trip.isCustom = false')
      .andWhere('bureau.verificationStatus = :verified', { verified: VerificationStatus.VERIFIED })
      .andWhere('bureauUser.isActive = true')
      // Hanya yang saat ini benar-benar bisa dipesan
      .andWhere('trip.registrationOpenDate <= :today AND trip.registrationCloseDate >= :today', { today })
      .andWhere('trip.departureDate >= :from', { from: query.dateFrom ?? today })
      .andWhere('trip.departureDate <= :to', { to: query.dateTo ?? addDaysWib(180) });

    // Anggaran = batas keras. Trip di atas budget tidak direkomendasikan.
    if (query.budget !== undefined) qb.andWhere('trip.price <= :budget', { budget: query.budget });
    if (query.destinationId) qb.andWhere('trip.destinationId = :destinationId', { destinationId: query.destinationId });
    if (query.province?.trim()) {
      qb.andWhere('destination.province ILIKE :province', { province: escapeLike(query.province.trim()) });
    }
    if (query.categoryId) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM trip_categories tc WHERE tc.trip_id = trip.id AND tc.category_id = :categoryId)`,
        { categoryId: query.categoryId },
      );
    }

    const trips = await qb.orderBy('trip.departureDate', 'ASC').addOrderBy('trip.id', 'ASC').take(100).getMany();
    const cards = await this.viewService.toCards(trips);
    const bookable = cards.filter((card) => card.seatsLeft >= query.people);
    if (bookable.length === 0) return { items: [], total: 0 };

    const ids = bookable.map((card) => card.id);
    const [ratingMap, weatherMap] = await Promise.all([this.ratings.summaryForTrips(ids), this.weather.departureConditions(ids)]);

    const items = bookable
      .map((card) => {
        const rating = ratingMap.get(card.id) ?? null;
        const weather = weatherMap.get(card.id) ?? null;
        const { score, reasons } = scoreTrip({
          price: card.price,
          budget: query.budget,
          destinationMatch: !!query.destinationId && card.destination.id === query.destinationId,
          categoryMatch: !!query.categoryId && card.categories.some((c) => c.id === query.categoryId),
          rating,
          weather,
          seatsLeft: card.seatsLeft,
          capacity: card.capacity,
          people: query.people,
        });
        return { trip: card, score, reasons, rating, weatherOnDeparture: weather };
      })
      .sort((a, b) => b.score - a.score || a.trip.departureDate.localeCompare(b.trip.departureDate) || a.trip.id.localeCompare(b.trip.id));

    return { items: items.slice(0, query.limit), total: items.length };
  }
}
