import { Transform } from 'class-transformer';

// Mengubah query string "true"/"false" menjadi boolean asli.
// Nilai selain boolean/"true"/"false" dibiarkan apa adanya agar ditolak oleh @IsBoolean().
export const ToBoolean = () =>
  Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
    const raw = obj[key];
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (raw === true || raw === 'true') return true;
    if (raw === false || raw === 'false') return false;
    return raw;
  });