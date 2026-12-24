import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Role } from './entities/role.entity.js';
import { Permission } from './entities/permission.entity.js';
import { PermissionAuditLog } from './entities/permission-audit-log.entity.js';
import { PermissionsService } from './permissions.service.js';
import { AssignRoleDto, AuditQueryDto, CreateRoleDto, SetRolePermissionsDto, UpdateRoleDto } from './dto/rbac.dto.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { User } from '../user/entities/user.entity.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { paginate } from '../common/utils/paginate.util.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';

const FULL_ADMIN_ROLE = 'ADMIN';
const err = (status: HttpStatus, code: ErrorCode, message: string) => new AppException(status, code, message);
const notFound = (what: string) => err(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, `${what} tidak ditemukan`);

// Pengelolaan role dan permission. Aturan yang sama dengan materi dosen:
//  - setiap perubahan = SATU transaksi bersama catatan audit-nya (atau keduanya batal),
//  - perubahan membersihkan cache izin,
//  - ada pengaman agar sistem tidak terkunci (SUPERADMIN terakhir, role bawaan).
@Injectable()
export class RolesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly permissions: PermissionsService,
  ) {}

  // ----------------------------- membaca -----------------------------
  async listRoles() {
    const rows: Record<string, unknown>[] = await this.dataSource.query(
      `SELECT r.id, r.name, r.description, r.base_role, r.is_system, r.is_active, r.created_at,
              (SELECT COUNT(*)::int FROM role_permissions rp WHERE rp.role_id = r.id) AS permission_count,
              (SELECT COUNT(*)::int FROM user_roles ur WHERE ur.role_id = r.id) AS user_count
         FROM roles r ORDER BY r.is_system DESC, r.name ASC`,
    );
    return {
      items: rows.map((r) => ({
        id: r.id, name: r.name, description: r.description, baseRole: r.base_role, isSystem: r.is_system,
        isActive: r.is_active, permissionCount: r.permission_count, userCount: r.user_count, createdAt: r.created_at,
      })),
    };
  }

  async getRole(id: string) {
    const role = await this.dataSource.getRepository(Role).findOneBy({ id });
    if (!role) throw notFound('Role');
    const permissions: Permission[] = await this.dataSource.query(
      `SELECT p.code, p.action, p.subject, p.conditions, p.inverted, p.description
         FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1 ORDER BY p.code`,
      [id],
    );
    return { ...role, permissions };
  }

  async listPermissions(subject?: string) {
    const rows = await this.dataSource.getRepository(Permission).find({
      where: subject ? { subject } : {},
      order: { subject: 'ASC', code: 'ASC' },
    });
    return { items: rows.map((p) => ({ code: p.code, action: p.action, subject: p.subject, conditions: p.conditions, inverted: p.inverted, description: p.description })) };
  }

  async userRoles(userId: string) {
    const user = await this.dataSource.getRepository(User).findOneBy({ id: userId });
    if (!user) throw notFound('Pengguna');
    const roles: { id: string; name: string; base_role: string; is_active: boolean }[] = await this.dataSource.query(
      `SELECT r.id, r.name, r.base_role, r.is_active FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1 ORDER BY r.name`,
      [userId],
    );
    return {
      userId,
      baseRole: user.role,
      roles: roles.map((r) => ({ id: r.id, name: r.name, baseRole: r.base_role, isActive: r.is_active })),
      // Tanpa role eksplisit: memakai role bawaan sesuai jenis akun
      usingDefaultRole: roles.length === 0,
    };
  }

  // Izin efektif akun yang sedang login (dipakai aplikasi untuk menampilkan/menyembunyikan menu)
  async myPermissions(user: JwtPayload) {
    const { roles } = await this.permissions.resolve(user.sub, user.role);
    const codes = [...(await this.permissions.codes(user.sub, user.role))].sort();
    return { roles, permissions: codes };
  }

  async auditLogs(query: AuditQueryDto) {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (query.action) { params.push(query.action); conditions.push(`l.action = $${params.length}`); }
    if (query.targetId) { params.push(query.targetId); conditions.push(`l.target_id = $${params.length}`); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const [{ total }]: { total: number }[] = await this.dataSource.query(`SELECT COUNT(*)::int AS total FROM permission_audit_logs l ${where}`, params);
    const rows: Record<string, unknown>[] = await this.dataSource.query(
      `SELECT l.id, l.action, l.target_type, l.target_id, l.detail, l.created_at, u.id AS actor_id, u.name AS actor_name, u.email AS actor_email
         FROM permission_audit_logs l LEFT JOIN users u ON u.id = l.actor_id
         ${where} ORDER BY l.created_at DESC, l.id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, (query.page - 1) * query.limit],
    );
    return paginate(
      rows.map((r) => ({
        id: r.id, action: r.action, targetType: r.target_type, targetId: r.target_id, detail: r.detail, createdAt: r.created_at,
        actor: r.actor_id ? { id: r.actor_id, name: r.actor_name, email: r.actor_email } : null,
      })),
      total, query.page, query.limit,
    );
  }

  // ----------------------------- mengubah -----------------------------
  async createRole(actor: JwtPayload, dto: CreateRoleDto) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const codes = dto.permissionCodes ?? [];
        const permissionIds = await this.resolveCodes(manager, codes);

        const role = await manager.getRepository(Role).save(
          manager.getRepository(Role).create({ name: dto.name, description: dto.description ?? null, baseRole: dto.baseRole, isSystem: false }),
        );
        await this.insertMappings(manager, role.id, permissionIds);
        await this.audit(manager, actor, 'ROLE_CREATED', 'ROLE', role.id, { name: role.name, baseRole: role.baseRole, permissions: codes });
        return { message: 'Role dibuat', id: role.id, name: role.name };
      }).finally(() => this.permissions.invalidate());
    } catch (error) {
      if (error instanceof AppException) throw error;
      return rethrowDbError(error); // 23505 -> 409 nama role sudah dipakai
    }
  }

  async updateRole(actor: JwtPayload, id: string, dto: UpdateRoleDto) {
    return await this.dataSource.transaction(async (manager) => {
      const role = await this.lockRole(manager, id);
      if (dto.isActive === false && role.isSystem) {
        throw err(HttpStatus.CONFLICT, ErrorCode.CONFLICT, 'Role bawaan tidak boleh dinonaktifkan');
      }
      const before = { description: role.description, isActive: role.isActive };
      if (dto.description !== undefined) role.description = dto.description;
      if (dto.isActive !== undefined) role.isActive = dto.isActive;
      await manager.getRepository(Role).save(role);
      await this.audit(manager, actor, 'ROLE_UPDATED', 'ROLE', id, { before, after: { description: role.description, isActive: role.isActive } });
      return { message: 'Role diperbarui', id };
    }).finally(() => this.permissions.invalidate());
  }

  // Mengganti SELURUH daftar izin sebuah role. Yang ditambah dan dicabut dicatat di audit.
  async setPermissions(actor: JwtPayload, id: string, dto: SetRolePermissionsDto) {
    return await this.dataSource.transaction(async (manager) => {
      const role = await this.lockRole(manager, id);
      if (role.name === FULL_ADMIN_ROLE) {
        throw err(
          HttpStatus.CONFLICT, 
          ErrorCode.CONFLICT, 'Izin FULL_ADMIN tidak bisa diubah (selalu semua izin)');
      }
      const wanted = [...new Set(dto.permissionCodes)];
      const wantedIds = await this.resolveCodes(manager, wanted);

      const current: { code: string }[] = await manager.query(
        `SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = $1`,
        [id],
      );
      const currentCodes = new Set(current.map((c) => c.code));
      const added = wanted.filter((c) => !currentCodes.has(c));
      const removed = [...currentCodes].filter((c) => !wanted.includes(c));

      await manager.query(`DELETE FROM role_permissions WHERE role_id = $1`, [id]);
      await this.insertMappings(manager, id, wantedIds);
      await this.audit(manager, actor, 'PERMISSIONS_REPLACED', 'ROLE', id, { role: role.name, added, removed });
      return { message: 'Izin role diperbarui', id, added, removed };
    }).finally(() => this.permissions.invalidate());
  }

  async deleteRole(actor: JwtPayload, id: string) {
    return await this.dataSource.transaction(async (manager) => {
      const role = await this.lockRole(manager, id);
      if (role.isSystem) throw err(HttpStatus.CONFLICT, ErrorCode.CONFLICT, 'Role bawaan tidak boleh dihapus');
      const [{ users }]: { users: number }[] = await manager.query(`SELECT COUNT(*)::int AS users FROM user_roles WHERE role_id = $1`, [id]);
      if (users > 0) throw err(HttpStatus.CONFLICT, ErrorCode.CONFLICT, `Role masih dipakai ${users} pengguna. Cabut dulu dari pengguna.`);

      await manager.getRepository(Role).delete({ id });
      await this.audit(manager, actor, 'ROLE_DELETED', 'ROLE', id, { name: role.name });
      return { message: 'Role dihapus', id };
    }).finally(() => this.permissions.invalidate());
  }

  async assign(actor: JwtPayload, userId: string, dto: AssignRoleDto) {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const user = await manager.getRepository(User).findOneBy({ id: userId });
        if (!user) throw notFound('Pengguna');
        const role = await manager.getRepository(Role).findOneBy({ id: dto.roleId });
        if (!role) throw notFound('Role');
        if (!role.isActive) throw err(HttpStatus.CONFLICT, ErrorCode.CONFLICT, 'Role ini sedang nonaktif');
        if (role.baseRole !== user.role) {
          throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, `Role ${role.name} hanya untuk akun ${role.baseRole}, sedangkan akun ini ${user.role}`);
        }

        const inserted: { id: string }[] = await manager.query(
          `INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id`,
          [userId, role.id, actor.sub],
        );
        if (inserted.length === 0) throw err(HttpStatus.CONFLICT, ErrorCode.CONFLICT, 'Pengguna sudah memiliki role ini');

        await this.audit(manager, actor, 'ROLE_ASSIGNED', 'USER', userId, { role: role.name });
        return { message: 'Role diberikan', userId, role: role.name };
      }).finally(() => this.permissions.invalidate());
    } catch (error) {
      if (error instanceof AppException) throw error;
      return rethrowDbError(error);
    }
  }

  async revoke(actor: JwtPayload, userId: string, roleId: string) {
    return await this.dataSource.transaction(async (manager) => {
      // Role dikunci: dua pencabutan SUPERADMIN serentak tidak bisa sama-sama lolos
      const role = await this.lockRole(manager, roleId);
      const held: unknown[] = await manager.query(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role_id = $2`, [userId, roleId]);
      if (held.length === 0) throw notFound('Penugasan role');

      if (role.name === FULL_ADMIN_ROLE) {
        const [{ holders }]: { holders: number }[] = await manager.query(
          `SELECT COUNT(*)::int AS holders FROM user_roles WHERE role_id = $1`,
          [roleId],
        );
        if (holders <= 1) {
          throw err(
            HttpStatus.CONFLICT,
            ErrorCode.CONFLICT,
            'Role ADMIN terakhir pada penugasan eksplisit tidak boleh dicabut',
          );
        }
      }
      await manager.query(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2`, [userId, roleId]);
      await this.audit(manager, actor, 'ROLE_REVOKED', 'USER', userId, { role: role.name });
      return { message: 'Role dicabut', userId, role: role.name };
    }).finally(() => this.permissions.invalidate());
  }

  // ----------------------------- bantu -----------------------------
  private async lockRole(manager: EntityManager, id: string): Promise<Role> {
    const role = await manager.getRepository(Role).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!role) throw notFound('Role');
    return role;
  }

  private async resolveCodes(manager: EntityManager, codes: string[]): Promise<string[]> {
    if (codes.length === 0) return [];
    const rows: { id: string; code: string }[] = await manager.query(`SELECT id, code FROM permissions WHERE code = ANY($1)`, [codes]);
    const unknown = codes.filter((c) => !rows.some((r) => r.code === c));
    if (unknown.length > 0) {
      throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, `Permission tidak dikenal: ${unknown.join(', ')}`);
    }
    return rows.map((r) => r.id);
  }

  private async insertMappings(manager: EntityManager, roleId: string, permissionIds: string[]): Promise<void> {
    if (permissionIds.length === 0) return;
    await manager.query(
      `INSERT INTO role_permissions (role_id, permission_id) SELECT $1, UNNEST($2::uuid[]) ON CONFLICT DO NOTHING`,
      [roleId, permissionIds],
    );
  }

  private async audit(manager: EntityManager, actor: JwtPayload, action: string, targetType: 'ROLE' | 'USER', targetId: string, detail: Record<string, unknown>) {
    await manager.getRepository(PermissionAuditLog).save(
      manager.getRepository(PermissionAuditLog).create({ actorId: actor.sub, action, targetType, targetId, detail }),
    );
  }
}
