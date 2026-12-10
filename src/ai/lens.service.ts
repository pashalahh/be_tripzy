import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AiClientService } from './ai-client.service.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { RecommendationsService } from '../trips/recommendations.service.js';
import { RecommendationQueryDto } from '../trips/dto/recommendation-query.dto.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { detectFileType } from '../common/utils/file-type.util.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';

export const MAX_LENS_BYTES = 5 * 1024 * 1024;
// Di bawah ini hasil dianggap kurang meyakinkan: tetap ditampilkan, tetapi diberi tanda
const LOW_CONFIDENCE = 0.5;

// Citra Digital (Lens): foto tempat wisata -> tebakan destinasi + trip terkait.
// Foto TIDAK disimpan di server (hanya diteruskan ke layanan AI), demi privasi.
@Injectable()
export class LensService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ai: AiClientService,
    private readonly recommendations: RecommendationsService,
  ) {}

  async predict(file?: UploadedDocument) {
    if (!file?.buffer?.length) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Foto wajib diunggah (field "image")');
    }
    if (file.size > MAX_LENS_BYTES) {
      throw new AppException(HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.FILE_TOO_LARGE, 'Ukuran foto maksimal 5 MB');
    }
    // Jenis file dicek dari ISI-nya, bukan dari nama atau header yang bisa dipalsukan
    const type = detectFileType(file.buffer);
    if (!type || type.ext === 'pdf') {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'File harus berupa gambar JPG atau PNG');
    }

    const result = await this.ai.predictLens({ buffer: file.buffer, mimetype: type.mime, originalname: `lens.${type.ext}` });
    const top = [...result.predictions].sort((a, b) => b.confidence - a.confidence).slice(0, 3);

    const predictions = [];
    for (const prediction of top) {
      const destination = await this.matchDestination(prediction.label);
      const trips = destination
        ? (await this.recommendations.recommend(Object.assign(new RecommendationQueryDto(), { destinationId: destination.id, limit: 3 }))).items
        : [];
      predictions.push({
        label: prediction.label,
        confidence: prediction.confidence,
        lowConfidence: prediction.confidence < LOW_CONFIDENCE,
        destination: destination ? { id: destination.id, name: destination.name, province: destination.province, city: destination.city } : null,
        trips,
      });
    }
    return { predictions };
  }

  // Label model ("gunung_bromo") dicocokkan ke nama destinasi ("Gunung Bromo")
  private async matchDestination(label: string): Promise<Destination | null> {
    const name = label.replace(/[_-]+/g, ' ').trim();
    if (!name) return null;
    return await this.dataSource
      .getRepository(Destination)
      .createQueryBuilder('d')
      .where('d.name ILIKE :exact', { exact: escapeLike(name) })
      .orWhere('d.name ILIKE :partial', { partial: `%${escapeLike(name)}%` })
      .orderBy('LENGTH(d.name)', 'ASC')
      .getOne();
  }
}
