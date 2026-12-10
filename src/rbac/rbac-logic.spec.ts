import { type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { subject } from '@casl/ability';
import { buildAbility, interpolate } from './ability.service.js';
import { PermissionsGuard } from './permissions.guard.js';
import { REQUIRED_PERMISSIONS_KEY } from './require-permissions.decorator.js';
import type { EffectivePermission } from './permissions.service.js';

const perm = (over: Partial<EffectivePermission>): EffectivePermission => ({
  code: 'x', action: 'read', subject: 'Thing', conditions: null, inverted: false, ...over,
});

describe('interpolate (placeholder kondisi izin)', () => {
  it('mengisi ${user.id} dan ${bureau.id}, termasuk di objek bersarang', () => {
    const result = interpolate({ 'trip.bureauId': '${bureau.id}', nested: { owner: '${user.id}' } }, { user: { id: 'u1' }, bureau: { id: 'b1' } });
    expect(result).toEqual({ 'trip.bureauId': 'b1', nested: { owner: 'u1' } });
  });
  it('placeholder yang tidak bisa diisi diganti nilai yang pasti tidak cocok (izin otomatis tidak berlaku)', () => {
    expect(interpolate('${bureau.id}', { user: { id: 'u1' }, bureau: { id: null } })).toBe('__tidak-ada__');
  });
});

describe('buildAbility (CASL dari izin di database)', () => {
  const reply = perm({ code: 'rating.reply', action: 'reply', subject: 'Rating', conditions: { 'trip.bureauId': '${bureau.id}' } });

  it('Biro hanya boleh membalas ulasan atas trip miliknya sendiri', () => {
    const ability = buildAbility([reply], { user: { id: 'u1' }, bureau: { id: 'biro-A' } });
    expect(ability.can('reply', subject('Rating', { trip: { bureauId: 'biro-A' } }))).toBe(true);
    expect(ability.can('reply', subject('Rating', { trip: { bureauId: 'biro-B' } }))).toBe(false);
    expect(ability.can('delete', subject('Rating', { trip: { bureauId: 'biro-A' } }))).toBe(false); // aksi lain tidak diizinkan
  });

  it('akun tanpa Biro (placeholder tak terisi) tidak mendapat izin apa pun dari aturan ini', () => {
    const ability = buildAbility([reply], { user: { id: 'u1' }, bureau: { id: null } });
    expect(ability.can('reply', subject('Rating', { trip: { bureauId: 'biro-A' } }))).toBe(false);
  });

  it('izin larangan (inverted) mengalahkan izin umum', () => {
    const ability = buildAbility(
      [perm({ action: 'manage', subject: 'Trip' }), perm({ action: 'delete', subject: 'Trip', inverted: true })],
      { user: { id: 'u1' } },
    );
    expect(ability.can('update', 'Trip')).toBe(true);
    expect(ability.can('delete', 'Trip')).toBe(false);
  });
});

describe('PermissionsGuard', () => {
  const codes = vi.fn();
  const reflector = new Reflector();
  const guard = new PermissionsGuard(reflector, { codes } as never);

  const contextWith = (required: string[] | undefined, user: unknown = { sub: 'u1', role: 'ADMIN' }) => {
    const handler = () => undefined;
    if (required) Reflect.defineMetadata(REQUIRED_PERMISSIONS_KEY, required, handler);
    return { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => ({ user }) }) } as unknown as ExecutionContext;
  };

  beforeEach(() => vi.clearAllMocks());

  it('endpoint tanpa @RequirePermissions dibiarkan lewat dan database tidak disentuh', async () => {
    await expect(guard.canActivate(contextWith(undefined))).resolves.toBe(true);
    expect(codes).not.toHaveBeenCalled();
  });
  it('lolos jika semua izin yang diminta dimiliki', async () => {
    codes.mockResolvedValue(new Set(['rating.moderate', 'user.read']));
    await expect(guard.canActivate(contextWith(['rating.moderate']))).resolves.toBe(true);
  });
  it('403 dan menyebut izin yang kurang', async () => {
    codes.mockResolvedValue(new Set(['user.read']));
    await expect(guard.canActivate(contextWith(['role.manage']))).rejects.toMatchObject({
      status: 403,
      response: expect.objectContaining({ message: expect.stringContaining('role.manage') }),
    });
  });
});
