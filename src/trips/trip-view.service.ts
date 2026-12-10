import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Trip } from './entities/trip.entity.js';
import { TripCategory } from './entities/trip-category.entity.js';
import { TripImage } from './entities/trip-image.entity.js';
import { TripPickupPoint } from './entities/trip-pickup-point.entity.js';
import { PackageBenefit } from './entities/package-benefit.entity.js';
import { TripImageType } from './enums/trip-image-type.enum.js';
import { TripSeatsService } from './trip-seats.service.js';
import type {
  TripCardView,
  TripDetailView,
  TripImageView,
} from './interfaces/trip-view.interface.js';

export interface ViewOptions {
  // true = sertakan info moderasi (disembunyikan atau tidak, alasannya). Hanya Biro pemilik dan Admin.
  moderation?: boolean;
}

// Alamat foto di API (bukan lokasi file di server)
export function tripImageUrl(tripId: string, imageId: string): string {
  return `/trips/${tripId}/images/${imageId}`;
}

// Mengubah baris database menjadi bentuk yang dikirim ke aplikasi.
// Dipakai bersama oleh daftar/detail Wisatawan, Biro, dan Admin supaya bentuknya SERAGAM.
// Trip yang diberikan HARUS sudah memuat relasi bureau dan destination (dan vehicleType untuk detail).
@Injectable()
export class TripViewService {
  constructor(
    @InjectRepository(TripCategory)
    private readonly tripCategoryRepository: Repository<TripCategory>,
    @InjectRepository(TripImage)
    private readonly imageRepository: Repository<TripImage>,
    @InjectRepository(TripPickupPoint)
    private readonly pickupPointRepository: Repository<TripPickupPoint>,
    @InjectRepository(PackageBenefit)
    private readonly benefitRepository: Repository<PackageBenefit>,
    private readonly seatsService: TripSeatsService,
  ) {}

  // Kartu untuk DAFTAR trip. Data tambahan (kategori, sampul, kursi) diambil sekaligus untuk
  // seluruh halaman dengan 3 query, bukan 3 query per trip.
  async toCards(trips: Trip[], options: ViewOptions = {}): Promise<TripCardView[]> {
    if (trips.length === 0) return [];
    const ids = trips.map((trip) => trip.id);

    const [categoryLinks, covers, reserved] = await Promise.all([
      this.tripCategoryRepository.find({ where: { tripId: In(ids) }, relations: { category: true } }),
      this.imageRepository.find({ where: { tripId: In(ids), isPrimary: true } }),
      this.seatsService.countReservedBulk(ids),
    ]);

    return trips.map((trip) =>
      this.buildCard(
        trip,
        categoryLinks.filter((link) => link.tripId === trip.id),
        covers.find((cover) => cover.tripId === trip.id) ?? null,
        reserved.get(trip.id) ?? 0,
        options,
      ),
    );
  }

  // Detail LENGKAP satu trip
  async toDetail(trip: Trip, options: ViewOptions = {}): Promise<TripDetailView> {
    const [categoryLinks, images, pickupPoints, benefits, reserved] = await Promise.all([
      this.tripCategoryRepository.find({ where: { tripId: trip.id }, relations: { category: true } }),
      this.imageRepository.find({
        where: { tripId: trip.id },
        order: { sortOrder: 'ASC', createdAt: 'ASC' },
      }),
      this.pickupPointRepository.find({
        where: { tripId: trip.id },
        order: { type: 'ASC', pickupTime: 'ASC', createdAt: 'ASC' },
      }),
      this.benefitRepository.find({ where: { tripId: trip.id }, order: { createdAt: 'ASC' } }),
      this.seatsService.countReserved(trip.id),
    ]);

    const cover = images.find((image) => image.isPrimary) ?? null;
    const card = this.buildCard(trip, categoryLinks, cover, reserved, options);
    const byType = (type: TripImageType): TripImageView[] =>
      images.filter((image) => image.imageType === type).map((image) => this.toImageView(image));

    return {
      ...card,
      description: trip.description,
      accommodation: { name: trip.accommodationName, detail: trip.accommodationDetail },
      vehicle: trip.vehicleType
        ? {
            id: trip.vehicleType.id,
            name: trip.vehicleType.name,
            seatLayout: trip.vehicleType.seatLayout,
            seatCount: trip.vehicleType.seatCount,
          }
        : null,
      benefits: benefits.map((benefit) => benefit.name),
      images: {
        gallery: byType(TripImageType.GALLERY),
        rundown: byType(TripImageType.RUNDOWN),
        vehicle: byType(TripImageType.VEHICLE),
        accommodation: byType(TripImageType.ACCOMMODATION),
      },
      pickupPoints: pickupPoints.map((point) => ({
        id: point.id,
        type: point.type,
        name: point.name,
        address: point.address,
        mapUrl: point.mapUrl,
        pickupTime: point.pickupTime,
      })),
      bureauDescription: trip.bureau?.description ?? null,
      updatedAt: trip.updatedAt,
    };
  }

  // Daftar foto sebuah trip (hasil unggah/ubah/hapus foto)
  async listImages(tripId: string): Promise<TripImageView[]> {
    const images = await this.imageRepository.find({
      where: { tripId },
      order: { imageType: 'ASC', sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return images.map((image) => ({ ...this.toImageView(image), imageType: image.imageType }));
  }

  private toImageView(image: TripImage): TripImageView {
    return {
      id: image.id,
      url: tripImageUrl(image.tripId, image.id),
      isPrimary: image.isPrimary,
      sortOrder: image.sortOrder,
    };
  }

  private buildCard(
    trip: Trip,
    categoryLinks: TripCategory[],
    cover: TripImage | null,
    reservedSeats: number,
    options: ViewOptions,
  ): TripCardView {
    const destination = trip.destination;
    const bureau = trip.bureau;

    const card: TripCardView = {
      id: trip.id,
      title: trip.title,
      price: trip.price,
      capacity: trip.capacity,
      seatsLeft: Math.max(0, trip.capacity - reservedSeats),
      departureDate: trip.departureDate,
      returnDate: trip.returnDate,
      departureTime: trip.departureTime,
      registrationOpenDate: trip.registrationOpenDate,
      registrationCloseDate: trip.registrationCloseDate,
      status: trip.status,
      destination: {
        id: destination.id,
        name: destination.name,
        province: destination.province,
        city: destination.city,
        label: `${destination.name} (${destination.province})`,
      },
      bureau: {
        id: bureau.id,
        companyName: bureau.companyName,
        city: bureau.city,
      },
      categories: categoryLinks
        .filter((link) => link.category)
        .map((link) => ({
          id: link.category.id,
          name: link.category.name,
          slug: link.category.slug,
        })),
      coverImageUrl: cover ? tripImageUrl(trip.id, cover.id) : null,
      createdAt: trip.createdAt,
    };

    if (options.moderation) {
      card.moderation = {
        isHidden: trip.isHidden,
        hiddenReason: trip.hiddenReason,
        hiddenAt: trip.hiddenAt,
      };
    }
    return card;
  }
}
