import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface EffectivePermission {
  code: string;
  action: string;
  subject: string;
  conditions: Record<string, unknown> | null;
  inverted: boolean;
}

interface CacheEntry {
  expiresAt: number;
  permissions: EffectivePermission[];
  roles: string[];
  bureauId: string | null;
}

const CACHE_TTL_MS = 30_000;
const MAX_CACHE_SIZE = 2000;

@Injectable()
export class PermissionsService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly dataSource: DataSource) {}

  async resolve(userId: string, baseRole: string): Promise<CacheEntry> {
    const key = `${userId}:${baseRole}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached;

    // 1 query gabungan (LEFT JOIN agar role tanpa izin sekalipun tetap mengembalikan role_name)
    // + query bureau dijalankan paralel jika baseRole === 'BIRO'
    const [rows, bureau] = await Promise.all([
      this.dataSource.query<(Partial<EffectivePermission> & { role_name: string })[]>(
        `WITH assigned AS (
           SELECT r.id, r.name, r.is_active
           FROM user_roles ur
           JOIN roles r ON r.id = ur.role_id
           WHERE ur.user_id = $1
         ), chosen AS (
           SELECT id, name FROM assigned WHERE is_active
           UNION ALL
           SELECT id, name FROM roles
           WHERE name = $2 AND is_active AND NOT EXISTS (SELECT 1 FROM assigned)
         )
         SELECT c.name AS role_name, p.code, p.action, p.subject, p.conditions, p.inverted
         FROM chosen c
         LEFT JOIN role_permissions rp ON rp.role_id = c.id
         LEFT JOIN permissions p ON p.id = rp.permission_id`,
        [userId, baseRole],
      ),
      baseRole === 'BIRO'
        ? this.dataSource.query<{ id: string }[]>(
            `SELECT id FROM bureaus WHERE user_id = $1 AND deleted_at IS NULL`,
            [userId],
          )
        : Promise.resolve([]),
    ]);

    const roles = [...new Set(rows.map((r) => r.role_name))];
    const permissions: EffectivePermission[] = rows
      .filter((r): r is EffectivePermission & { role_name: string } => Boolean(r.code))
      .map((r) => ({
        code: r.code,
        action: r.action,
        subject: r.subject,
        conditions: r.conditions,
        inverted: r.inverted,
      }));

    const entry: CacheEntry = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      permissions,
      roles,
      bureauId: bureau[0]?.id ?? null,
    };

    this.setCacheBounded(key, entry);
    return entry;
  }

  private setCacheBounded(key: string, entry: CacheEntry): void {
    if (this.cache.size >= MAX_CACHE_SIZE) {
      const now = Date.now();
      for (const [k, v] of this.cache) {
        if (v.expiresAt <= now) this.cache.delete(k);
      }
      if (this.cache.size >= MAX_CACHE_SIZE) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, entry);
  }

  async codes(userId: string, baseRole: string): Promise<Set<string>> {
    const { permissions } = await this.resolve(userId, baseRole);
    const granted = new Set(permissions.filter((p) => !p.inverted).map((p) => p.code));
    for (const denied of permissions.filter((p) => p.inverted)) granted.delete(denied.code);
    return granted;
  }

  invalidate(): void {
    this.cache.clear();
  }
}