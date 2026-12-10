import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RegisterDto } from './dto/register.dto.js';
import { RegisterBureauDto } from './dto/register-bureau.dto.js';
import { AuthService } from './auth.service.js';
import { LoginDto } from './dto/login.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { AuthGuard } from './guards/auth.guard.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { ClientInfo, type ClientMeta } from './decorators/client-info.decorator.js';
import type { JwtPayload } from './interfaces/jwt-payload.interface.js';

// Aturan status code (seragam di seluruh API):
//   201 Created  -> POST yang MEMBUAT data baru (register)
//   200 OK       -> semua yang lain, termasuk POST yang tidak membuat data (login, refresh, logout)
//   Respons error diatur AllExceptionsFilter: 400, 401, 403, 404, 409, 413, 415, 429, 500.
// Batas permintaan per IP (@Throttle) = lapisan pertama; kunci per email ada di AuthService.login.
@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // Tab "Daftar sebagai Wisatawan"  -> 201
  @ApiOperation({ summary: 'Daftar sebagai Wisatawan (201)' })
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @Post('register')
  register(@Body() registerdto: RegisterDto) {
    return this.authService.register(registerdto);
  }

  // Tab "Daftar sebagai Biro"  -> 201
  @ApiOperation({ summary: 'Daftar sebagai Biro: membuat akun + profil Biro UNVERIFIED (201)' })
  @Throttle({ default: { limit: 10, ttl: 60 * 60 * 1000 } })
  @Post('register-bureau')
  registerBureau(@Body() registerdto: RegisterBureauDto) {
    return this.authService.registerBureau(registerdto);
  }

  // Login tidak membuat data -> 200 (bukan 201)
  @ApiOperation({ summary: 'Login. Mengembalikan accessToken (15 menit) dan refreshToken. 5x gagal = terkunci 15 menit' })
  @Throttle({ default: { limit: 20, ttl: 15 * 60 * 1000 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() logindto: LoginDto, @ClientInfo() client: ClientMeta) {
    return this.authService.login(logindto, client);
  }

  @ApiOperation({ summary: 'Tukar refreshToken dengan token baru (token lama hangus)' })
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refresh(@Body() dto: RefreshTokenDto) {
    return this.authService.refresh(dto);
  }

  @ApiOperation({ summary: 'Logout: cabut refreshToken' })
  @HttpCode(HttpStatus.OK)
  @Post('logout')
  logout(@Body() dto: RefreshTokenDto) {
    return this.authService.logout(dto);
  }

  @ApiOperation({ summary: 'Minta OTP reset password lewat email. Respons selalu sama untuk email terdaftar atau tidak' })
  @Throttle({ default: { limit: 5, ttl: 15 * 60 * 1000 } })
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  forgotPassword(@Body() forgotpassworddto: ForgotPasswordDto) {
    return this.authService.forgotPassword(forgotpassworddto);
  }

  @ApiOperation({ summary: 'Reset password dengan OTP 6 digit' })
  @Throttle({ default: { limit: 10, ttl: 15 * 60 * 1000 } })
  @Patch('reset-password')
  resetPassword(@Body() resetpassworddto: ResetPasswordDto) {
    return this.authService.resetPassword(resetpassworddto);
  }

  // Ganti password saat sudah login (butuh password lama)
  @ApiOperation({ summary: 'Ganti password (butuh password lama). Semua sesi lain keluar' })
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  @Patch('change-password')
  changePassword(@CurrentUser() user: JwtPayload, @Body() dto: ChangePasswordDto) {
    return this.authService.changePassword(user.sub, dto);
  }
}
