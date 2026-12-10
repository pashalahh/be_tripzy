import type { TripStatus } from '../enums/trip-status.enum.js';
import type { PickupPointType } from '../enums/pickup-point-type.enum.js';

// Bentuk data yang dikirim ke aplikasi. Lokasi file di server (image_path) TIDAK ikut dikirim,
// diganti alamat endpoint, supaya struktur folder server tidak bocor.

export interface TripImageView {
  id: string;
  url: string;
  isPrimary: boolean;
  sortOrder: number;
}

export interface TripCardView {
  id: string;
  title: string;
  price: number;
  capacity: number;
  seatsLeft: number;
  departureDate: string;
  returnDate: string;
  departureTime: string | null;
  registrationOpenDate: string;
  registrationCloseDate: string;
  status: TripStatus;
  destination: {
    id: string;
    name: string;
    province: string;
    city: string | null;
    label: string;
  };
  bureau: { id: string; companyName: string; city: string | null };
  categories: { id: string; name: string; slug: string }[];
  coverImageUrl: string | null;
  createdAt: Date;
  // Hanya untuk Biro pemilik dan Admin
  moderation?: { isHidden: boolean; hiddenReason: string | null; hiddenAt: Date | null };
}

export interface TripDetailView extends TripCardView {
  description: string | null;
  accommodation: { name: string | null; detail: string | null };
  vehicle: { id: string; name: string; seatLayout: string | null; seatCount: number } | null;
  benefits: string[];
  images: {
    gallery: TripImageView[];
    rundown: TripImageView[];
    vehicle: TripImageView[];
    accommodation: TripImageView[];
  };
  pickupPoints: {
    id: string;
    type: PickupPointType;
    name: string;
    address: string | null;
    mapUrl: string | null;
    pickupTime: string | null;
  }[];
  bureauDescription: string | null;
  updatedAt: Date;
}
