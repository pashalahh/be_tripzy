import { Body, Controller, Delete, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { RegisterDeviceDto } from './dto/register-device.dto.js';
import { DeviceToken } from './entities/device-token.entity.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Aplikasi mendaftarkan token FCM-nya setelah login, dan menghapusnya saat logout.
@ApiTags('Notifikasi')
@ApiBearerAuth()
@Controller('devices')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN, UserRole.BIRO)
export class DeviceTokensController {
  constructor(private readonly dataSource: DataSource) {}

  // Upsert: jika token yang sama sudah ada (mis. perangkat dipakai akun lain), kepemilikannya dipindah
  // ke akun yang sedang login, jadi notifikasi tidak nyasar ke pemilik lama.
  @ApiOperation({ summary: 'Daftarkan token push perangkat ini' })
  @Post()
  async register(@CurrentUser() user: JwtPayload, @Body() dto: RegisterDeviceDto) {
    await this.dataSource
      .createQueryBuilder()
      .insert()
      .into(DeviceToken)
      .values({ userId: user.sub, token: dto.token, platform: dto.platform })
      .orUpdate(['user_id', 'platform', 'updated_at'], ['token'])
      .execute();
    return { message: 'Perangkat terdaftar' };
  }

  // Hanya token milik sendiri yang bisa dihapus
  @ApiOperation({ summary: 'Hapus token push perangkat ini (saat logout)' })
  @Delete(':token')
  @HttpCode(200)
  async remove(@CurrentUser() user: JwtPayload, @Param('token') token: string) {
    await this.dataSource.getRepository(DeviceToken).delete({ userId: user.sub, token });
    return { message: 'Perangkat dihapus' };
  }
}
