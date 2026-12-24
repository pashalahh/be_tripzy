import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { BookingsService } from './bookings.service.js';
import { PaymentsService } from './payments.service.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';
import { BookingQueryDto } from './dto/booking-query.dto.js';
import { CancelBookingDto } from './dto/cancel-booking.dto.js';
import { UpdatePassengerDto } from './dto/update-passenger.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Pesanan dan pembayaran milik Wisatawan (pesanan orang lain selalu tampil "tidak ditemukan")
@ApiTags('Wisatawan: Booking')
@ApiBearerAuth()
@Controller('bookings')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN)
export class BookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly paymentsService: PaymentsService,
  ) {}

  @ApiOperation({ summary: 'Pesan trip. Kursi ditahan 12 jam menunggu pembayaran. Yang tercepat mendapat kursi (409 SEAT_NOT_ENOUGH jika penuh)' })
  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateBookingDto) {
    return this.bookingsService.create(user.sub, dto);
  }

  @ApiOperation({ summary: 'Pesanan Saya (filter tab WAITING/ACTIVE/DONE/CANCELLED)' })
  @Get()
  findAll(@CurrentUser() user: JwtPayload, @Query() query: BookingQueryDto) {
    return this.bookingsService.findAllMine(user.sub, query);
  }

  @ApiOperation({ summary: 'Detail pesanan saya' })
  @Get(':id')
  findOne(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.bookingsService.findMine(user.sub, id);
  }

  @ApiOperation({ summary: 'Pratinjau pembatalan: apakah boleh dan berapa refund-nya' })
  @Get(':id/cancel-preview')
  cancelPreview(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.bookingsService.cancelPreview(user.sub, id);
  }

  @ApiOperation({ summary: 'Batalkan pesanan. Sudah lunas: sampai H-7, refund 50%, wajib isi refundAccount' })
  @Patch(':id/cancel')
  cancel(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
  ) {
    return this.bookingsService.cancel(user.sub, id, dto);
  }

  // Melengkapi data peserta (terutama pesanan grup yang sebagian datanya masih "Peserta N")
  @ApiOperation({ summary: 'Ubah sebagian data satu peserta (nama / nomor HP)' })
  @Patch(':id/passengers/:passengerId')
  updatePassenger(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('passengerId', ParseUUIDPipe) passengerId: string,
    @Body() dto: UpdatePassengerDto,
  ) {
    return this.bookingsService.updatePassenger(user.sub, id, passengerId, dto);
  }

  @ApiOperation({ summary: 'Buat/ambil token pembayaran Midtrans Snap untuk pesanan ini' })
  @Post(':id/payment')
  createPayment(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.paymentsService.createPayment(user.sub, id);
  }

  @ApiOperation({ summary: 'Cek status pembayaran (dipanggil berkala setelah kembali dari halaman bayar)' })
  @Get(':id/payment-status')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  paymentStatus(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.paymentsService.getPaymentStatus(user.sub, id);
  }
}
