// Bentuk minimal file hasil unggahan (multer memoryStorage: isi file ada di buffer)
export interface UploadedDocument {
  buffer: Buffer;
  size: number;
  originalname?: string;
  mimetype?: string;
}
