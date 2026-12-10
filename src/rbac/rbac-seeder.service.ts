import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { PERMISSION_CATALOG, SYSTEM_ROLES } from './permission-catalog.js';
import { PermissionsService } from './permissions.service.js';

// Mengisi role bawaan + katalog permission. Aman dijalankan berulang (idempotent) dan TIDAK menimpa
// perubahan manual Admin: izin yang sudah ada tidak dipasang ulang ke role bawaan yang sudah dikustomisasi,
// hanya izin BARU (dari versi aplikasi baru) yang dipasang. SUPERADMIN selalu memegang semua izin.
@Injectable()
export class RbacSeederService {
  private readonly logger = new Logger(RbacSeederService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly permissions: PermissionsService,
  ) {}

  async seed(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // 1. Role bawaan
      const newRoles = new Set<string>();
      for (const role of SYSTEM_ROLES) {
        const inserted: { id: string }[] = await manager.query(
          `INSERT INTO roles (name, description, base_role, is_system) VALUES ($1, $2, $3, true)
           ON CONFLICT (name) DO NOTHING RETURNING id`,
          [role.name, role.description, role.baseRole],
        );
        if (inserted.length > 0) newRoles.add(role.name);
      }
      const roleIds = new Map<string, string>(
        (await manager.query(`SELECT id, name FROM roles WHERE name = ANY($1)`, [SYSTEM_ROLES.map((r) => r.name)])).map(
          (r: { id: string; name: string }) => [r.name, r.id],
        ),
      );

      // 2. Katalog permission (yang sudah ada dibiarkan)
      const newPermissions = new Set<string>();
      for (const p of PERMISSION_CATALOG) {
        const inserted: { id: string }[] = await manager.query(
          `INSERT INTO permissions (code, action, subject, conditions, description) VALUES ($1, $2, $3, $4::jsonb, $5)
           ON CONFLICT (code) DO NOTHING RETURNING id`,
          [p.code, p.action, p.subject, p.conditions ? JSON.stringify(p.conditions) : null, p.description],
        );
        if (inserted.length > 0) newPermissions.add(p.code);
      }

      // 3. Pasang izin ke role bawaan: hanya yang BARU (izin baru, atau role baru)
      for (const p of PERMISSION_CATALOG) {
        for (const roleName of p.roles as string[]) {
          if (!newPermissions.has(p.code) && !newRoles.has(roleName)) continue;
          await manager.query(
            `INSERT INTO role_permissions (role_id, permission_id)
             SELECT $1, id FROM permissions WHERE code = $2 ON CONFLICT DO NOTHING`,
            [roleIds.get(roleName), p.code],
          );
        }
      }

      // 4. SUPERADMIN: SELALU semua izin
      await manager.query(
        `INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions ON CONFLICT DO NOTHING`,
        [roleIds.get('SUPERADMIN')],
      );

      // 5. Admin pertama (ADMIN_EMAIL) menjadi SUPERADMIN jika belum punya role eksplisit
      const email = (this.config.get<string>('ADMIN_EMAIL') ?? 'admin@tripzy.com').toLowerCase();
      await manager.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT u.id, $2 FROM users u
          WHERE LOWER(u.email) = $1 AND u.role = 'ADMIN' AND u.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id)`,
        [email, roleIds.get('SUPERADMIN')],
      );
    });

    this.permissions.invalidate();
    this.logger.log(`RBAC siap: ${PERMISSION_CATALOG.length} permission, ${SYSTEM_ROLES.length} role bawaan`);
  }
}
