import { ExecutionContext } from '@nestjs/common';
import { vi } from 'vitest';
import { VerifiedBureauGuard } from './verified-bureau.guard.js';
import { VerificationStatus } from '../enums/verification-status.enum.js';

function buatContext(user?: { sub: string }): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('VerifiedBureauGuard', () => {
  const bureausService = { findByUserId: vi.fn() };
  const guard = new VerifiedBureauGuard(bureausService as never);

  beforeEach(() => vi.clearAllMocks());

  it('should be defined', () => {
    expect(guard).toBeDefined();
  });

  it('mengizinkan Biro VERIFIED', async () => {
    bureausService.findByUserId.mockResolvedValue({
      verificationStatus: VerificationStatus.VERIFIED,
    });

    await expect(guard.canActivate(buatContext({ sub: 'u1' }))).resolves.toBe(true);
  });

  it('menolak Biro yang belum VERIFIED dengan 403 BUREAU_NOT_VERIFIED', async () => {
    bureausService.findByUserId.mockResolvedValue({
      verificationStatus: VerificationStatus.PENDING,
    });

    await expect(guard.canActivate(buatContext({ sub: 'u1' }))).rejects.toMatchObject({
      status: 403,
    });
  });

  it('menolak jika Biro belum punya profil', async () => {
    bureausService.findByUserId.mockResolvedValue(null);

    await expect(guard.canActivate(buatContext({ sub: 'u1' }))).rejects.toMatchObject({
      status: 403,
    });
  });
});
