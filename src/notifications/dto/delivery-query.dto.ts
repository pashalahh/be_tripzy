import { IsEnum, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { DeliveryChannel, DeliveryStatus } from '../enums/delivery.enums.js';

export class DeliveryQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(DeliveryStatus, { message: 'Status harus PENDING, SENT, FAILED, atau SKIPPED' })
  readonly status?: DeliveryStatus;

  @IsOptional()
  @IsEnum(DeliveryChannel, { message: 'Kanal harus EMAIL atau PUSH' })
  readonly channel?: DeliveryChannel;
}
