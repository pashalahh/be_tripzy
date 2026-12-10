import { IsUUID } from 'class-validator';
import { IsDateOnly } from '../../common/decorators/is-date-only.decorator.js';

export class WeatherPreviewQueryDto {
  @IsUUID('4', { message: 'ID destinasi tidak valid' })
  destinationId: string;

  @IsDateOnly({ message: 'startDate harus berformat YYYY-MM-DD' })
  startDate: string;

  @IsDateOnly({ message: 'endDate harus berformat YYYY-MM-DD' })
  endDate: string;
}
