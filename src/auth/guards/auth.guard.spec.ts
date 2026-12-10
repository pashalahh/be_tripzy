import { type ExecutionContext } from '@nestjs/common';
import { AuthGuard } from './auth.guard.js';
import { UserRole } from '../../user/enums/user-role.enum.js';

describe('AuthGuard', () => {
  const jwtService = { verifyAsync: vi.fn() };
  const findOne = vi.fn();
  const dataSource = { getRepository: vi.fn(() => ({ findOne })) };
  let guard: AuthGuard;

  const contextWith = (authorization?: string) => {
    const request: { headers: { authorization?: string }; user?: unknown } = { headers: { authorization } };
    const context = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
    return { context, request };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    guard = new AuthGuard(jwtService as never, dataSource as never);
  });

  it('tanpa header Authorization -> 401', async () => {
    await expect(guard.canActivate(contextWith().context)).rejects.toMatchObject({ status: 401 });
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
  });

  it('token rusak/kedaluwarsa -> 401 dan database tidak disentuh', async () => {
    jwtService.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    await expect(guard.canActivate(contextWith('Bearer x').context)).rejects.toMatchObject({ status: 401 });
    expect(findOne).not.toHaveBeenCalled();
  });

  it('token valid tetapi akun sudah dihapus -> 401 ACCOUNT_INACTIVE', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: 'u1', email: 'a@a.com', role: UserRole.WISATAWAN });
    findOne.mockResolvedValue(null);
    await expect(guard.canActivate(contextWith('Bearer x').context)).rejects.toMatchObject({
      status: 401,
      response: expect.objectContaining({ errorCode: 'ACCOUNT_INACTIVE' }),
    });
  });

  it('token valid tetapi akun diblokir Admin -> 401 ACCOUNT_INACTIVE', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: 'u1', email: 'a@a.com', role: UserRole.BIRO });
    findOne.mockResolvedValue({ id: 'u1', email: 'a@a.com', role: UserRole.BIRO, isActive: false });
    await expect(guard.canActivate(contextWith('Bearer x').context)).rejects.toMatchObject({ status: 401 });
  });

  it('akun aktif: lolos, dan role diambil dari DATABASE (bukan dari token lama)', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: 'u1', email: 'lama@a.com', role: UserRole.WISATAWAN });
    findOne.mockResolvedValue({ id: 'u1', email: 'baru@a.com', role: UserRole.ADMIN, isActive: true });
    const { context, request } = contextWith('Bearer x');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toMatchObject({ sub: 'u1', email: 'baru@a.com', role: UserRole.ADMIN });
  });
});
