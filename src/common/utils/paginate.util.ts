export interface PaginatedResult<T> {
  items: T[];
  meta: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}

// Menghitung offset (skip) dan jumlah baris (take) untuk query TypeORM dari page & limit
export function toSkipTake(query: { page: number; limit: number }) {
  const safePage = Math.max(1, query.page);
  const safeLimit = Math.max(1, query.limit);
  return { skip: (safePage - 1) * safeLimit, take: safeLimit };
}

// Membungkus daftar data beserta metadata halaman secara konsisten untuk respons API
export function paginate<T>(
  items: T[],
  totalItems: number,
  page: number,
  limit: number,
): PaginatedResult<T> {
  const safeLimit = Math.max(1, limit);
  const safePage = Math.max(1, page);
  return {
    items,
    meta: { page: safePage, limit: safeLimit, totalItems, totalPages: Math.ceil(totalItems / safeLimit) },
  };
}