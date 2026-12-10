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

// Menghitung izin efektif seorang pengguna dari DATABASE.
//   - Punya role eksplisit (user_roles)  -> hanya izin dari role aktif tersebut.
//   - Tidak punya                        -> izin dari role bawaan sesuai users.role.
// Hasil disimpan di memori 30 detik (satu query berat per pengguna per 30 detik, bukan per request).
// Setiap perubahan role/permission membersihkan cache. Untuk banyak salinan aplikasi, ganti dengan Redis.
@Injectable()
export class PermissionsService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly dataSource: DataSource) {}

  async resolve(userId: string, baseRole: string): Promise<CacheEntry> {
    const key = `${userId}:${baseRole}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached;

    const rows: (EffectivePermission & { role_name: string })[] = await this.dataSource.query(
      `WITH assigned AS (
         SELECT r.id, r.name, r.is_active FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1
       ), chosen AS (
         SELECT id, name FROM assigned WHERE is_active
         UNION ALL
         SELECT id, name FROM roles WHERE name = $2 AND is_active AND NOT EXISTS (SELECT 1 FROM assigned)
       )
       SELECT c.name AS role_name, p.code, p.action, p.subject, p.conditions, p.inverted
         FROM chosen c
         JOIN role_permissions rp ON rp.role_id = c.id
         JOIN permissions p ON p.id = rp.permission_id`,
      [userId, baseRole],
    );
    const roles: { name: string }[] = await this.dataSource.query(
      `WITH assigned AS (SELECT r.name, r.is_active FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1)
       SELECT name FROM assigned WHERE is_active
       UNION ALL SELECT name FROM roles WHERE name = $2 AND is_active AND NOT EXISTS (SELECT 1 FROM assigned)`,
      [userId, baseRole],
    );
    const bureau: { id: string }[] =
      baseRole === 'BIRO' ? await this.dataSource.query(`SELECT id FROM bureaus WHERE user_id = $1 AND deleted_at IS NULL`, [userId]) : [];

    const entry: CacheEntry = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      permissions: rows.map((r) => ({ code: r.code, action: r.action, subject: r.subject, conditions: r.conditions, inverted: r.inverted })),
      roles: roles.map((r) => r.name),
      bureauId: bureau[0]?.id ?? null,
    };
    this.cache.set(key, entry);
    return entry;
  }

  // Kode izin yang BERLAKU (izin larangan/inverted mencabut kode yang sama)
  async codes(userId: string, baseRole: string): Promise<Set<string>> {
    const { permissions } = await this.resolve(userId, baseRole);
    const granted = new Set(permissions.filter((p) => !p.inverted).map((p) => p.code));
    for (const denied of permissions.filter((p) => p.inverted)) granted.delete(denied.code);
    return granted;
  }

  // Dipanggil setiap ada perubahan role/permission/penugasan
  invalidate(): void {
    this.cache.clear();
  }
}
