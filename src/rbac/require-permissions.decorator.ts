import { SetMetadata } from '@nestjs/common';

export const REQUIRED_PERMISSIONS_KEY = 'required_permissions';

// Semua kode yang disebut HARUS dimiliki. Contoh: @RequirePermissions('rating.moderate')
export const RequirePermissions = (...codes: string[]) => SetMetadata(REQUIRED_PERMISSIONS_KEY, codes);
