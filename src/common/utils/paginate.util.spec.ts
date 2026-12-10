import { paginate, toSkipTake } from './paginate.util.js';

describe('paginate util', () => {
  it('toSkipTake menghitung skip dari halaman', () => {
    expect(toSkipTake({ page: 3, limit: 10 })).toEqual({ skip: 20, take: 10 });
  });

  it('paginate menghitung total halaman', () => {
    const result = paginate(['a'], 25, 1, 10);

    expect(result.meta).toEqual({ page: 1, limit: 10, totalItems: 25, totalPages: 3 });
  });
});
