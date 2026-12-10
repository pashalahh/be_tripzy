import { IsEnum, IsOptional, IsUUID, Matches } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { DATE_ONLY_REGEX } from '../../common/constants/regex.constant.js';
import { BookingStatus } from '../enums/booking.enums.js';

// GET /admin/booking-logs?bookingId=...&toStatus=EXPIRED&dateFrom=2026-12-01
export class BookingLogQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID('4', { message: 'ID pesanan tidak valid' })
  readonly bookingId?: string;

  @IsOptional()
  @IsEnum(BookingStatus, { message: 'toStatus tidak valid' })
  readonly toStatus?: BookingStatus;

  @IsOptional()
  @Matches(DATE_ONLY_REGEX, { message: 'dateFrom harus berformat YYYY-MM-DD' })
  readonly dateFrom?: string;

  @IsOptional()
  @Matches(DATE_ONLY_REGEX, { message: 'dateTo harus berformat YYYY-MM-DD' })
  readonly dateTo?: string;
}
