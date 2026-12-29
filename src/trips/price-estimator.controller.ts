import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PriceEstimatorService } from './price-estimator.service.js';
import { EstimatePriceDto } from './dto/estimate-price.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';

@ApiTags('Perkiraan Harga Open Trip')
@ApiBearerAuth()
@Controller('price-estimator')
@UseGuards(AuthGuard)
export class PriceEstimatorController {
  constructor(private readonly estimator: PriceEstimatorService) {}

  @ApiOperation({ summary: 'Daftar provinsi, tipe kendaraan, dan destinasi yang tersedia untuk kalkulator harga' })
  @Get('options')
  options(@Query('provinsi') provinsi?: string) {
    return this.estimator.getOptions(provinsi);
  }

  @ApiOperation({ summary: 'Hitung perkiraan harga open trip per orang' })
  @Post('calculate')
  @HttpCode(200)
  calculate(@Body() dto: EstimatePriceDto) {
    return this.estimator.estimate(dto);
  }
}