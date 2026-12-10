import { IsEnum, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { BookingTab } from '../enums/booking.enums.js';

// GET /bookings?tab=WAITING|ACTIVE|DONE|CANCELLED&page=1&limit=10   (Pesanan Saya)
export class BookingQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(BookingTab, { message: 'tab harus WAITING, ACTIVE, DONE, atau CANCELLED' })
  readonly tab?: BookingTab;
}
