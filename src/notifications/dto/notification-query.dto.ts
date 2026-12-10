import { IsBoolean, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { ToBoolean } from '../../common/utils/transform.util.js';

// Contoh: GET /notifications?unreadOnly=true&page=1&limit=20
export class NotificationQueryDto extends PaginationQueryDto {
  @IsOptional()
  @ToBoolean()
  @IsBoolean({ message: 'unreadOnly harus true atau false' })
  readonly unreadOnly?: boolean;
}
