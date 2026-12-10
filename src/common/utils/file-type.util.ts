export interface DetectedFile {
  ext: 'pdf' | 'jpg' | 'png';
  mime: string;
}

// Mengenali jenis file dari ISI-nya (magic bytes), bukan dari nama atau header kiriman client
// (yang bisa dipalsukan). Hanya PDF, JPG, dan PNG yang diizinkan.
export function detectFileType(buffer: Buffer): DetectedFile | null {
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('latin1') === '%PDF') {
    return { ext: 'pdf', mime: 'application/pdf' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buffer.length >= 8 && pngSignature.every((byte, i) => buffer[i] === byte)) {
    return { ext: 'png', mime: 'image/png' };
  }
  return null;
}
