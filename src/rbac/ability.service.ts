import { HttpStatus, Injectable } from '@nestjs/common';
import { type MongoAbility, createMongoAbility, subject as asSubject } from '@casl/ability';
import { PermissionsService, type EffectivePermission } from './permissions.service.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

export type AppAbility = MongoAbility<[string, string | object]>;

// Isi ${user.id} dan ${bureau.id} pada kolom conditions. Placeholder yang tidak bisa diisi
// (mis. akun bukan Biro) diganti nilai yang pasti tidak cocok, sehingga izinnya otomatis TIDAK berlaku.
export function interpolate(value: unknown, context: Record<string, unknown>): unknown {
  if (typeof value === 'string') {
    return value.replace(/\$\{([a-zA-Z.]+)\}/g, (_, path: string) => {
      const found = path.split('.').reduce<unknown>((acc, key) => (acc as Record<string, unknown> | undefined)?.[key], context);
      return found === undefined || found === null ? '__tidak-ada__' : String(found);
    });
  }
  if (Array.isArray(value)) return value.map((v) => interpolate(v, context));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolate(v, context)]));
  }
  return value;
}

export function buildAbility(permissions: EffectivePermission[], context: Record<string, unknown>): AppAbility {
  const rules = permissions.map((p) => ({
    action: p.action,
    subject: p.subject,
    ...(p.conditions ? { conditions: interpolate(p.conditions, context) as Record<string, unknown> } : {}),
    ...(p.inverted ? { inverted: true } : {}),
  }));
  return createMongoAbility<[string, string | object]>(rules);
}

// ABAC: "boleh atau tidak" terhadap OBJEK tertentu, berdasarkan izin dari database + data si pemilik.
// Contoh: await abilities.assertCan(user, 'reply', 'Rating', { trip: { bureauId } })
@Injectable()
export class AbilityService {
  constructor(private readonly permissions: PermissionsService) {}

  async forUser(user: JwtPayload): Promise<AppAbility> {
    const { permissions, bureauId } = await this.permissions.resolve(user.sub, user.role);
    return buildAbility(permissions, { user: { id: user.sub }, bureau: { id: bureauId } });
  }

  async can(user: JwtPayload, action: string, subjectType: string, object?: Record<string, unknown>): Promise<boolean> {
    const ability = await this.forUser(user);
    return ability.can(action, object ? asSubject(subjectType, object) : subjectType);
  }

  async assertCan(user: JwtPayload, action: string, subjectType: string, object?: Record<string, unknown>): Promise<void> {
    if (!(await this.can(user, action, subjectType, object))) {
      throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, 'Anda tidak berhak melakukan aksi ini pada data tersebut');
    }
  }
}
