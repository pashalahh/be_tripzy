import { type ValueTransformer } from 'typeorm';

// PostgreSQL mengembalikan kolom NUMERIC sebagai string ("-7.942500").
// Transformer ini mengubahnya menjadi number agar JSON yang keluar rapi.
export const decimalTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) =>
    value === null || value === undefined ? value : parseFloat(value),
};
