import { IsEnum, IsNotEmpty } from 'class-validator';
import { DocumentType } from '../enums/document-type.enum.js';

// Body (form-data) saat unggah dokumen. File-nya dikirim di field "file".
export class UploadBureauDocumentDto {
  @IsNotEmpty({ message: 'Jenis dokumen harus diisi' })
  @IsEnum(DocumentType, { message: 'Jenis dokumen harus NIB, NPWP, KTP_PJ, SIUP, atau LAINNYA' })
  readonly docType: DocumentType;
}
