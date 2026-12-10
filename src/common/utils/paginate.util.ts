export interface PaginatedResult<T> {
  items: T[];
  meta: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}

// Hitung skip/take untuk TypeORM dari page & limit
export function toSkipTake(query: { page: number; limit: number }) {
  return { skip: (query.page - 1) * query.limit, take: query.limit };
}

// Bungkus hasil daftar + informasi halaman
export function paginate<T>(
  items: T[],
  totalItems: number,
  page: number,
  limit: number,
): PaginatedResult<T> {
  return {
    items,
    meta: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
  };
}
