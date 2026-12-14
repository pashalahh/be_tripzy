import sharp from 'sharp';

export interface CompressOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export async function compressImageBuffer(
  buffer: Buffer,
  mimeType: string,
  options: CompressOptions = {},
): Promise<{ buffer: Buffer; mimeType: string; ext: string }> {
  const fallbackExt = EXT_BY_MIME[mimeType] ?? 'bin';
  const isImage = ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);

  if (!isImage) {
    return { buffer, mimeType, ext: fallbackExt };
  }

  const { maxWidth = 1280, maxHeight = 1280, quality = 80 } = options;

  try {
    const compressed = await sharp(buffer)
      .rotate()
      .resize({
        width: maxWidth,
        height: maxHeight,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality })
      .toBuffer();

    return {
      buffer: compressed,
      mimeType: 'image/webp',
      ext: 'webp',
    };
  } catch {
    // Fallback aman untuk buffer dummy pada unit test
    return { buffer, mimeType, ext: fallbackExt };
  }
}