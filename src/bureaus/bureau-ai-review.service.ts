import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFile } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';
import { DataSource } from 'typeorm';
import { Bureau } from './entities/bureau.entity.js';
import { BureauDocument } from './entities/bureau-document.entity.js';
import { DocumentType } from './enums/document-type.enum.js';
import { VerificationStatus } from './enums/verification-status.enum.js';
import { AiClientService, type AiBureauReviewResult } from '../ai/ai-client.service.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

const REQUIRED_DOCS: DocumentType[] = [
  DocumentType.NIB,
  DocumentType.NPWP,
  DocumentType.KTP_PJ,
];

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

@Injectable()
export class BureauAiReviewService {
  private readonly logger = new Logger(BureauAiReviewService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    @Optional() private readonly aiClient?: AiClientService,
  ) {}

  private get docsDir(): string {
    return resolve(this.config.get<string>('UPLOAD_PRIVATE_DIR') ?? './storage/private', 'docs');
  }

  // Dipanggil OTOMATIS di background setelah Biro upload dokumen (tidak pernah melempar error)
  async triggerAutoReview(bureauId: string): Promise<void> {
    if (!this.aiClient?.isConfigured) return;

    try {
      const docs = await this.dataSource.getRepository(BureauDocument).find({
        where: { bureauId },
        select: { docType: true },
      });
      const uploadedTypes = new Set(docs.map((d) => d.docType));
      const allRequiredPresent = REQUIRED_DOCS.every((req) => uploadedTypes.has(req));

      if (!allRequiredPresent) {
        // Dokumen wajib belum lengkap: reset status AI tanpa membuang kuota Gemini
        await this.dataSource.getRepository(Bureau).update(
          { id: bureauId },
          { aiReviewStatus: null, aiReviewResult: null, aiReviewedAt: null },
        );
        return;
      }

      await this.runAndSave(bureauId);
    } catch (error) {
      this.logger.warn(
        `Auto AI review gagal untuk biro ${bureauId}: ${(error as Error).message}`,
      );
    }
  }

  // Dipanggil MANUAL oleh Admin (POST /admin/bureaus/:id/ai-review) atau dari triggerAutoReview
  async runAndSave(bureauId: string) {
    const bureauRepo = this.dataSource.getRepository(Bureau);
    const bureau = await bureauRepo.findOneBy({ id: bureauId });
    if (!bureau) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Biro tidak ditemukan');
    }

    const files = await this.loadDocumentFiles(bureau.id);
    const uploadedTypes = new Set(files.map((f) => f.docType));
    const missingRequiredDocs = REQUIRED_DOCS.filter((t) => !uploadedTypes.has(t));

    if (files.length === 0) {
      const emptyResult: AiBureauReviewResult = {
        recommendation: 'PERLU_CEK_MANUAL',
        confidence: 1,
        summary: 'Biro belum mengunggah dokumen verifikasi apa pun.',
        missingRequiredDocs,
        issues: ['Belum ada dokumen yang diunggah'],
        suggestedNote: 'Harap unggah dokumen legalitas wajib (NIB, NPWP, dan KTP Penanggung Jawab).',
        documents: [],
      };
      await bureauRepo.update(
        { id: bureau.id },
        { aiReviewStatus: 'PERLU_CEK_MANUAL', aiReviewResult: emptyResult, aiReviewedAt: new Date() },
      );
      return { bureauId: bureau.id, companyName: bureau.companyName, ...emptyResult };
    }

    if (!this.aiClient || !this.aiClient.isConfigured) {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.SERVICE_UNAVAILABLE,
        'Layanan AI verifikasi dokumen belum diaktifkan',
      );
    }

    await bureauRepo.update({ id: bureau.id }, { aiReviewStatus: 'PROCESSING' });

    try {
      const result = await this.aiClient.reviewBureauDocuments({
        bureau: {
          companyName: bureau.companyName,
          companyPhone: bureau.companyPhone,
          address: bureau.address,
          city: bureau.city,
        },
        documents: files,
      });

      const finalMissing = [...new Set([...missingRequiredDocs, ...result.missingRequiredDocs])];
      const recommendation: 'LAYAK' | 'PERLU_CEK_MANUAL' =
        finalMissing.length > 0 ? 'PERLU_CEK_MANUAL' : result.recommendation;

      const finalResult: AiBureauReviewResult = {
        ...result,
        recommendation,
        missingRequiredDocs: finalMissing,
      };

      // Simpan hanya jika Biro belum terlanjur diverifikasi Admin selagi AI bekerja
      const latest = await bureauRepo.findOne({
        where: { id: bureau.id },
        select: { id: true, verificationStatus: true },
      });
      if (latest && latest.verificationStatus === VerificationStatus.PENDING) {
        await bureauRepo.update(
          { id: bureau.id },
          {
            aiReviewStatus: recommendation,
            aiReviewResult: finalResult,
            aiReviewedAt: new Date(),
          },
        );
      }

      return { bureauId: bureau.id, companyName: bureau.companyName, ...finalResult };
    } catch (error) {
      await bureauRepo.update({ id: bureau.id }, { aiReviewStatus: 'FAILED' });
      throw error;
    }
  }

  private async loadDocumentFiles(bureauId: string) {
    const documents = await this.dataSource.getRepository(BureauDocument).find({
      where: { bureauId },
      order: { createdAt: 'ASC' },
    });

    const loaded: Array<{ docType: DocumentType; mime: string; fileName: string; buffer: Buffer }> = [];
    for (const doc of documents) {
      const fileName = basename(doc.filePath);
      const absolutePath = join(this.docsDir, fileName);
      try {
        const buffer = await readFile(absolutePath);
        const ext = extname(fileName);
        loaded.push({
          docType: doc.docType,
          mime: MIME_BY_EXT[ext] ?? 'application/octet-stream',
          fileName: `${doc.docType}-${doc.id.slice(0, 8)}${ext}`,
          buffer,
        });
      } catch (error) {
        this.logger.warn(`Dokumen ${doc.id} gagal dibaca dari disk: ${(error as Error).message}`);
      }
    }
    return loaded;
  }
}