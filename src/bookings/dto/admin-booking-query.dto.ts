import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { BookingStatus, RefundStatus } from '../enums/booking.enums.js';

// GET /admin/bookings?status=PAID&refundStatus=PENDING&tripId=...&search=TRZ-2026
export class AdminBookingQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(BookingStatus, { message: 'status tidak valid' })
  readonly status?: BookingStatus;

  @IsOptional()
  @IsEnum(RefundStatus, { message: 'refundStatus harus NONE, PENDING, atau REFUNDED' })
  readonly refundStatus?: RefundStatus;

  @IsOptional()
  @IsUUID('4', { message: 'ID trip tidak valid' })
  readonly tripId?: string;

  // Cari berdasarkan kode booking, nama, atau email pemesan
  @IsOptional()
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;
}
