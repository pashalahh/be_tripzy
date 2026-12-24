import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { RegisterDeviceDto, UnregisterDeviceDto } from './dto/register-device.dto.js';
import { DeviceToken } from './entities/device-token.entity.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

const MAX_DEVICES_PER_USER = 10;

// Aplikasi mendaftarkan token FCM-nya setelah login, dan menghapusnya saat logout.
@ApiTags('Notifikasi')
@ApiBearerAuth()
@Controller('devices')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN, UserRole.BIRO)
export class DeviceTokensController {
  constructor(private readonly dataSource: DataSource) {}

  // Upsert + batasi maksimal 10 perangkat aktif per user (hapus yang paling lama tidak dipakai).
  @ApiOperation({ summary: 'Daftarkan token push perangkat ini' })
  @Post()
  async register(@CurrentUser() user: JwtPayload, @Body() dto: RegisterDeviceDto) {
    await this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .insert()
        .into(DeviceToken)
        .values({ userId: user.sub, token: dto.token, platform: dto.platform })
        .orUpdate(['user_id', 'platform', 'updated_at'], ['token'])
        .execute();

      await manager.query(
        `DELETE FROM device_tokens
          WHERE user_id = $1
            AND id NOT IN (
              SELECT id FROM device_tokens
               WHERE user_id = $1
               ORDER BY updated_at DESC, id DESC
               LIMIT $2
            )`,
        [user.sub, MAX_DEVICES_PER_USER],
      );
    });
    return { message: 'Perangkat terdaftar' };
  }

  // Dikirim lewat body (bukan URL path) agar token FCM tidak bocor di access log proxy/server.
  @ApiOperation({ summary: 'Hapus token push perangkat ini (saat logout)' })
  @Post('unregister')
  @HttpCode(200)
  async remove(@CurrentUser() user: JwtPayload, @Body() dto: UnregisterDeviceDto) {
    await this.dataSource.getRepository(DeviceToken).delete({ userId: user.sub, token: dto.token });
    return { message: 'Perangkat dihapus' };
  }
}