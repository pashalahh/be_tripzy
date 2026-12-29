import { HttpStatus, Injectable } from '@nestjs/common';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { EstimatePriceDto } from './dto/estimate-price.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

interface TarifDestination {
  provinsi: string;
  'kota/kabupaten': string;
  destinasi: string;
  kategori: string;
  tiket: number;
  status: string;
}

interface TarifFile {
  tarif: Record<string, Record<string, [number, number]>>;
  destinasi: TarifDestination[];
}

@Injectable()
export class PriceEstimatorService {
  private readonly data: TarifFile;

  constructor() {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const jsonPath = join(currentDir, 'data', 'tarif_tripzy.json');
    this.data = JSON.parse(readFileSync(jsonPath, 'utf-8')) as TarifFile;
  }

  getOptions(provinsi?: string) {
    const provinces = Object.keys(this.data.tarif).sort();
    const vehicles = provinces.length > 0 ? Object.keys(this.data.tarif[provinces[0]]) : [];
    const cleanProv = provinsi?.trim();
    const destinations = this.data.destinasi
      .filter((d) => !cleanProv || d.provinsi.toLowerCase() === cleanProv.toLowerCase())
      .map((d) => ({
        provinsi: d.provinsi,
        kota: d['kota/kabupaten'],
        destinasi: d.destinasi,
        kategori: d.kategori,
        tiket: d.tiket,
      }));

    return { provinces, vehicles, destinations };
  }

  estimate(dto: EstimatePriceDto) {
    const provKey = Object.keys(this.data.tarif).find(
      (p) => p.toLowerCase() === dto.provinsi.toLowerCase(),
    );
    if (!provKey) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        `Tarif untuk provinsi "${dto.provinsi}" belum tersedia`,
        [{ field: 'provinsi', message: 'Provinsi belum tersedia di tabel tarif' }],
      );
    }

    const kendaraanMap = this.data.tarif[provKey];
    const vehicleKey = Object.keys(kendaraanMap).find(
      (k) => k.toLowerCase() === dto.kendaraan.toLowerCase(),
    );
    if (!vehicleKey) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        `Kendaraan tidak dikenal: ${dto.kendaraan}`,
        [{ field: 'kendaraan', message: `Pilih salah satu: ${Object.keys(kendaraanMap).join(', ')}` }],
      );
    }

    // Hapus duplikat (case-insensitive) sesuai aturan notebook
    const uniqueNames: string[] = [];
    const seen = new Set<string>();
    for (const name of dto.daftarDestinasi) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        uniqueNames.push(name);
      }
    }

    const byProv = new Map(
      this.data.destinasi
        .filter((d) => d.provinsi === provKey)
        .map((d) => [d.destinasi.toLowerCase(), d]),
    );

    const notFound: string[] = [];
    let totalTiket = 0;
    for (const name of uniqueNames) {
      const found = byProv.get(name.toLowerCase());
      if (!found) {
        notFound.push(name);
      } else {
        totalTiket += Number(found.tiket);
      }
    }

    if (notFound.length > 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        `Destinasi tidak ditemukan di ${provKey}: ${notFound.join(', ')}`,
        [{ field: 'daftarDestinasi', message: `Destinasi tidak ditemukan: ${notFound.join(', ')}` }],
      );
    }

    const [sewaPerHari, kapasitas] = kendaraanMap[vehicleKey];
    const transport = (sewaPerHari * dto.hari) / kapasitas;

    return {
      provinsi: provKey,
      kendaraan: vehicleKey,
      kapasitas,
      hari: dto.hari,
      totalDestinasi: uniqueNames.length,
      tiket: Math.round(totalTiket),
      transport: Math.round(transport),
      hargaPerOrang: Math.round(totalTiket + transport),
      catatan: 'Asumsi kursi terisi penuh, belum termasuk penginapan dan makan.',
    };
  }
}