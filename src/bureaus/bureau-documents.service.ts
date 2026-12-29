import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { access, mkdir, unlink, writeFile } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';
import { Repository, DataSource } from 'typeorm';
import { Bureau } from './entities/bureau.entity.js';
import { BureauDocument } from './entities/bureau-document.entity.js';
import { DocumentType } from './enums/document-type.enum.js';
import { VerificationStatus } from './enums/verification-status.enum.js';
import type { UploadedDocument } from './interfaces/uploaded-document.interface.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { MAX_UPLOAD_BYTES } from '../common/constants/security.constant.js';
import { detectFileType } from '../common/utils/file-type.util.js';
import { compressImageBuffer } from '../common/utils/image-compress.util.js';
import { assertSafePdfBuffer } from '../common/utils/pdf-security.util.js';
import { BureauAiReviewService } from './bureau-ai-review.service.js';

// Maksimal dokumen "LAINNYA" per Biro (jenis lain hanya satu: unggah ulang = menggantikan)
const MAX_OTHER_DOCS = 5;

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// Bentuk dokumen yang dikirim ke client (lokasi file di server TIDAK ikut dikirim)
export interface BureauDocumentView {
  id: string;
  docType: DocumentType;
  createdAt: Date;
  updatedAt: Date;
  downloadUrl: string;
}

@Injectable()
export class BureauDocumentsService {
  private readonly logger = new Logger(BureauDocumentsService.name);

  constructor(
    @InjectRepository(BureauDocument)
    private readonly documentRepository: Repository<BureauDocument>,
    @InjectRepository(Bureau)
    private readonly bureauRepository: Repository<Bureau>,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    @Optional() private readonly aiReviewService?: BureauAiReviewService,
  ) {}

  // Folder privat dokumen. Di luar folder publik, hanya bisa dibuka lewat endpoint yang butuh login.
  private get docsDir(): string {
    return resolve(this.config.get<string>('UPLOAD_PRIVATE_DIR') ?? './storage/private', 'docs');
  }

  // ===================== BIRO: lihat, unggah, hapus =====================
  async list(userId: string) {
    const bureau = await this.requireBureau(userId);
    return await this.listByBureauId(bureau.id);
  }

  // Juga dipakai Admin (lewat AdminBureausService) untuk melihat dokumen sebuah Biro
  async listByBureauId(bureauId: string): Promise<BureauDocumentView[]> {
    const documents = await this.documentRepository.find({
      where: { bureauId },
      order: { createdAt: 'ASC' },
    });
    return documents.map((document) => this.toView(document));
  }

  async upload(userId: string, docType: DocumentType, file?: UploadedDocument) {
    if (!file) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.FILE_REQUIRED,
        'File dokumen wajib diunggah (field "file")',
      );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      throw new AppException(
        HttpStatus.PAYLOAD_TOO_LARGE,
        ErrorCode.FILE_TOO_LARGE,
        'Ukuran file maksimal 5 MB',
      );
    }

    const detected = detectFileType(file.buffer);
    if (!detected) {
      throw new AppException(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        ErrorCode.FILE_TYPE_NOT_ALLOWED,
        'File harus berupa PDF, JPG, atau PNG',
      );
    }

    if (detected.ext === 'pdf') {
      assertSafePdfBuffer(file.buffer);
    }

    // 1. Kompresi gambar SEBELUM transaksi DB (PDF dilewatkan utuh oleh compressImageBuffer)
    const inputMime = MIME_BY_EXT[`.${detected.ext}`] ?? 'application/octet-stream';
    const processed = await compressImageBuffer(file.buffer, inputMime, {
      maxWidth: 1600,
      maxHeight: 1600,
      quality: 85,
    });

    const fileName = `${randomUUID()}.${processed.ext}`;
    const filePath = `/private/docs/${fileName}`;
    let oldFilesToDelete: string[] = [];

    // 2. Kunci baris Bureau di dalam SATU transaksi (anti race condition dengan Admin verify / upload ganda)
    let saved: BureauDocument;
    let finalStatus: VerificationStatus;
    let bureauId: string;
    try {
      const result = await this.dataSource.transaction(async (manager) => {
        const bureau = await manager.getRepository(Bureau).findOne({
          where: { userId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!bureau) {
          throw new AppException(
            HttpStatus.NOT_FOUND,
            ErrorCode.NOT_FOUND,
            'Profil Biro tidak ditemukan',
          );
        }
        this.assertEditable(bureau);

        const docRepo = manager.getRepository(BureauDocument);
        const sameType = await docRepo.find({ where: { bureauId: bureau.id, docType } });

        if (docType === DocumentType.LAINNYA && sameType.length >= MAX_OTHER_DOCS) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CONFLICT,
            `Dokumen "LAINNYA" maksimal ${MAX_OTHER_DOCS} file`,
          );
        }

        const doc = await docRepo.save(
          docRepo.create({ bureauId: bureau.id, docType, filePath }),
        );

        // Jenis non-LAINNYA: hapus record lama di DB (file fisiknya dihapus SETELAH commit)
        if (docType !== DocumentType.LAINNYA && sameType.length > 0) {
          await docRepo.remove(sameType);
          oldFilesToDelete = sameType.map((old) => basename(old.filePath));
        }

        if (
          bureau.verificationStatus === VerificationStatus.UNVERIFIED ||
          bureau.verificationStatus === VerificationStatus.REJECTED
        ) {
          bureau.verificationStatus = VerificationStatus.PENDING;
          bureau.verifiedBy = null;
          bureau.verifiedAt = null;
          await manager.getRepository(Bureau).save(bureau);
        }

        // Langkah terakhir sebelum commit: tulis buffer HASIL KOMPRESI ke disk
        await mkdir(this.docsDir, { recursive: true, mode: 0o700 });
        await writeFile(join(this.docsDir, fileName), processed.buffer, { mode: 0o600 });

        return { doc, status: bureau.verificationStatus, bureauId: bureau.id };
      });

      saved = result.doc;
      finalStatus = result.status;
      bureauId = result.bureauId;
    } catch (error) {
      await this.deleteFileQuietly(fileName);
      throw error;
    }

    // 3. Hapus file lama SETELAH transaksi DB sukses commit
    if (oldFilesToDelete.length > 0) {
      await Promise.all(oldFilesToDelete.map((name) => this.deleteFileQuietly(name)));
    }

    // Jalankan pemeriksaan AI otomatis di background jika 3 dokumen wajib sudah lengkap
    void this.aiReviewService?.triggerAutoReview(bureauId);

    return {
      message: 'Dokumen berhasil diunggah',
      document: this.toView(saved),
      verificationStatus: finalStatus,
    };
  }

  async remove(userId: string, documentId: string) {
    const fileName = await this.dataSource.transaction(async (manager) => {
      const bureau = await manager.getRepository(Bureau).findOne({
        where: { userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!bureau) {
        throw new AppException(
          HttpStatus.NOT_FOUND,
          ErrorCode.NOT_FOUND,
          'Profil Biro tidak ditemukan',
        );
      }
      this.assertEditable(bureau);

      const docRepo = manager.getRepository(BureauDocument);
      const document = await docRepo.findOneBy({ id: documentId, bureauId: bureau.id });
      if (!document) {
        throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Dokumen tidak ditemukan');
      }

      const removedFileName = basename(document.filePath);
      await docRepo.remove(document);

      // Reset hasil AI review karena daftar dokumen berubah
      bureau.aiReviewStatus = null;
      bureau.aiReviewResult = null;
      bureau.aiReviewedAt = null;

      if (bureau.verificationStatus === VerificationStatus.PENDING) {
        const remaining = await docRepo.count({ where: { bureauId: bureau.id } });
        if (remaining === 0) {
          bureau.verificationStatus = VerificationStatus.UNVERIFIED;
        }
      }

      await manager.getRepository(Bureau).save(bureau);

      return removedFileName;
    });

    await this.deleteFileQuietly(fileName);
    return { message: 'Dokumen berhasil dihapus' };
  }

  // ===================== BIRO pemilik & ADMIN: membuka file =====================
  async getFileForDownload(documentId: string, requester: JwtPayload) {
    const document = await this.documentRepository.findOne({
      where: { id: documentId },
      relations: { bureau: true },
    });

    // Biro lain dibuat tampak "tidak ada" (404) supaya keberadaan dokumen tidak bocor (BR-14)
    const notOwner =
      requester.role === UserRole.BIRO && document?.bureau.userId !== requester.sub;

    if (!document || notOwner) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Dokumen tidak ditemukan');
    }

    // basename() memastikan path selalu di dalam folder dokumen (anti path traversal)
    const fileName = basename(document.filePath);
    const absolutePath = join(this.docsDir, fileName);

    try {
      await access(absolutePath);
    } catch {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NOT_FOUND,
        'File dokumen tidak ditemukan di server',
      );
    }

    const ext = extname(fileName);
    return {
      absolutePath,
      mime: MIME_BY_EXT[ext] ?? 'application/octet-stream',
      downloadName: `${document.docType}-${document.id.slice(0, 8)}${ext}`,
    };
  }

  // ===================== bantu =====================
  private async requireBureau(userId: string): Promise<Bureau> {
    const bureau = await this.bureauRepository.findOneBy({ userId });
    if (!bureau) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NOT_FOUND,
        'Profil Biro tidak ditemukan',
      );
    }
    return bureau;
  }

  // Dokumen tidak boleh diubah setelah VERIFIED (mencegah dokumen diganti setelah disetujui)
  private assertEditable(bureau: Bureau) {
    if (bureau.verificationStatus === VerificationStatus.VERIFIED) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Biro sudah terverifikasi, dokumen tidak dapat diubah',
      );
    }
  }

  private toView(document: BureauDocument): BureauDocumentView {
    return {
      id: document.id,
      docType: document.docType,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
      downloadUrl: `/bureaus/documents/${document.id}/file`,
    };
  }

  private async deleteFileQuietly(fileName: string) {
    try {
      await unlink(join(this.docsDir, fileName));
    } catch (error) {
      this.logger.warn(`Gagal menghapus file ${fileName}: ${(error as Error).message}`);
    }
  }
}