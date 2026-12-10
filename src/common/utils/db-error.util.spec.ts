import { QueryFailedError } from 'typeorm';
import { rethrowDbError } from './db-error.util.js';

const pgError = (code: string) => new QueryFailedError('SELECT 1', [], { code } as never);

describe('rethrowDbError', () => {
  it.each([
    ['23505', 409],
    ['23503', 409],
    ['23514', 400],
    ['23502', 400],
  ])('kode PostgreSQL %s menjadi HTTP %i', (code, status) => {
    expect(() => rethrowDbError(pgError(code))).toThrowError(expect.objectContaining({ status }));
  });

  it('error lain dilempar apa adanya (akhirnya menjadi 500 di filter)', () => {
    const asli = new Error('koneksi putus');
    expect(() => rethrowDbError(asli)).toThrow(asli);
    expect(() => rethrowDbError(pgError('42P01'))).toThrow(QueryFailedError);
  });
});
