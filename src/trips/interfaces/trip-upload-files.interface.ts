import type { UploadedDocument } from '../../bureaus/interfaces/uploaded-document.interface.js';

// File yang dikirim saat membuat trip: satu field per jenis foto (multipart/form-data)
export interface TripUploadFiles {
  gallery?: UploadedDocument[];
  rundown?: UploadedDocument[];
  vehicle?: UploadedDocument[];
  accommodation?: UploadedDocument[];
}
