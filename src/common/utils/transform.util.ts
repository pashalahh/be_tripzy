import { Transform } from 'class-transformer';

// Query string "true"/"false" -> boolean sungguhan.
// Catatan: enableImplicitConversion mengubah "false" menjadi true (karena string tak kosong),
// jadi nilai aslinya dibaca dari obj[key].
export const ToBoolean = () =>
  Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
    const raw = obj[key];
    if (raw === undefined || raw === null || raw === '') return undefined;
    return raw === true || raw === 'true';
  });
