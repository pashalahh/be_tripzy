export interface SeedDestination {
  name: string;
  province: string;
  city: string;
  latitude: number;
  longitude: number;
  elevation: number;
  isLensSupported: boolean;
  lensClassName: string | null;
}

// 90 destinasi dari dataset Tripzy Lens (lensClassName persis nama folder Drive)
// + 13 destinasi tambahan dari notebook Prediksi Cuaca & seeder awal.
export const SEED_DESTINATIONS: SeedDestination[] = [
  // ===================== 1. TAMAN HIBURAN (15) =====================
  { name: 'Waterbom Bali', province: 'Bali', city: 'Badung', latitude: -8.7289, longitude: 115.1694, elevation: 5, isLensSupported: true, lensClassName: 'Waterboom_Bali' },
  { name: 'Trans Studio Bandung', province: 'Jawa Barat', city: 'Bandung', latitude: -6.9251, longitude: 107.6365, elevation: 700, isLensSupported: true, lensClassName: 'Transtudio_Bandung' },
  { name: 'Trans Studio Bali', province: 'Bali', city: 'Denpasar', latitude: -8.7027, longitude: 115.1887, elevation: 10, isLensSupported: true, lensClassName: 'Transtudio_Bali' },
  { name: 'Taman Pintar Yogyakarta', province: 'DI Yogyakarta', city: 'Yogyakarta', latitude: -7.8006, longitude: 110.3676, elevation: 112, isLensSupported: true, lensClassName: 'Taman_Pintar_Yogyakarta' },
  { name: 'Saloka Theme Park', province: 'Jawa Tengah', city: 'Semarang', latitude: -7.2802, longitude: 110.4596, elevation: 470, isLensSupported: true, lensClassName: 'Saloka_Semarang' },
  { name: 'Owabong Waterpark', province: 'Jawa Tengah', city: 'Purbalingga', latitude: -7.3455, longitude: 109.3446, elevation: 135, isLensSupported: true, lensClassName: 'Owabong_Purbalingga' },
  { name: 'Kids Fun Yogyakarta', province: 'DI Yogyakarta', city: 'Bantul', latitude: -7.8358, longitude: 110.4567, elevation: 120, isLensSupported: true, lensClassName: 'KidsFun_Yogyakarta' },
  { name: 'JungleLand Sentul', province: 'Jawa Barat', city: 'Bogor', latitude: -6.5718, longitude: 106.8938, elevation: 430, isLensSupported: true, lensClassName: 'JungleLand_Bogor' },
  { name: 'Jogja Bay Waterpark', province: 'DI Yogyakarta', city: 'Sleman', latitude: -7.7485, longitude: 110.4189, elevation: 155, isLensSupported: true, lensClassName: 'Jogjabay_Yogyakarta' },
  { name: 'Jatim Park 3', province: 'Jawa Timur', city: 'Batu', latitude: -7.8964, longitude: 112.5532, elevation: 770, isLensSupported: true, lensClassName: 'JatimPark3_Malang' },
  { name: 'Jatim Park 2', province: 'Jawa Timur', city: 'Batu', latitude: -7.8891, longitude: 112.5297, elevation: 910, isLensSupported: true, lensClassName: 'JatimPark2_Malang' },
  { name: 'Jatim Park 1', province: 'Jawa Timur', city: 'Batu', latitude: -7.8842, longitude: 112.5248, elevation: 900, isLensSupported: true, lensClassName: 'JatimPark1_Malang' },
  { name: 'Hawai Waterpark Malang', province: 'Jawa Timur', city: 'Malang', latitude: -7.9234, longitude: 112.6582, elevation: 470, isLensSupported: true, lensClassName: 'HawaiWaterpark_Malang' },
  { name: 'Dunia Fantasi (Dufan)', province: 'DKI Jakarta', city: 'Jakarta Utara', latitude: -6.1253, longitude: 106.8335, elevation: 3, isLensSupported: true, lensClassName: 'Dufan_Jakarta' },
  { name: 'Batu Night Spectacular (BNS)', province: 'Jawa Timur', city: 'Batu', latitude: -7.8966, longitude: 112.5346, elevation: 880, isLensSupported: true, lensClassName: 'BNS_Malang' },

  // ===================== 2. PEGUNUNGAN (15) =====================
  { name: 'Gunung Sumbing', province: 'Jawa Tengah', city: 'Wonosobo', latitude: -7.3842, longitude: 110.0725, elevation: 3371, isLensSupported: true, lensClassName: 'Gunung_Sumbing_Jawa Tengah' },
  { name: 'Gunung Slamet', province: 'Jawa Tengah', city: 'Banyumas', latitude: -7.2422, longitude: 109.2083, elevation: 3428, isLensSupported: true, lensClassName: 'Gunung_Slamet_Jawa Tengah' },
  { name: 'Gunung Sindoro', province: 'Jawa Tengah', city: 'Temanggung', latitude: -7.3, longitude: 109.9922, elevation: 3153, isLensSupported: true, lensClassName: 'Gunung_Sindoro_Jawa Tengah' },
  { name: 'Gunung Semeru', province: 'Jawa Timur', city: 'Lumajang', latitude: -8.1077, longitude: 112.9224, elevation: 3676, isLensSupported: true, lensClassName: 'Gunung_Semeru_Malang_Jawa Timur' },
  { name: 'Gunung Rinjani', province: 'Nusa Tenggara Barat', city: 'Lombok Timur', latitude: -8.4113, longitude: 116.4573, elevation: 3726, isLensSupported: true, lensClassName: 'Gunung_Rinjani_Lombok' },
  { name: 'Gunung Prau', province: 'Jawa Tengah', city: 'Wonosobo', latitude: -7.1869, longitude: 109.9228, elevation: 2565, isLensSupported: true, lensClassName: 'Gunung_Prau_Dieng' },
  { name: 'Gunung Papandayan', province: 'Jawa Barat', city: 'Garut', latitude: -7.3197, longitude: 107.7314, elevation: 2665, isLensSupported: true, lensClassName: 'Gunung_Papandayan_Garut_Jawa Barat' },
  { name: 'Gunung Gede Pangrango', province: 'Jawa Barat', city: 'Cianjur', latitude: -6.7694, longitude: 106.9636, elevation: 3019, isLensSupported: true, lensClassName: 'Gunung_Pangrango_Jawa Barat' },
  { name: 'Gunung Merbabu', province: 'Jawa Tengah', city: 'Boyolali', latitude: -7.455, longitude: 110.44, elevation: 3145, isLensSupported: true, lensClassName: 'Gunung_Merbabu_Jawa Tengah' },
  { name: 'Gunung Merapi', province: 'Jawa Tengah', city: 'Boyolali', latitude: -7.5407, longitude: 110.4457, elevation: 2930, isLensSupported: true, lensClassName: 'Gunung_Merapi_Jawa Tengah' },
  { name: 'Gunung Lawu', province: 'Jawa Tengah', city: 'Karanganyar', latitude: -7.625, longitude: 111.1922, elevation: 3265, isLensSupported: true, lensClassName: 'Gunung_Lawu_Jawa Tengah' },
  { name: 'Gunung Kembang', province: 'Jawa Tengah', city: 'Wonosobo', latitude: -7.3156, longitude: 109.9636, elevation: 2340, isLensSupported: true, lensClassName: 'Gunung_Kembang_Wonosobo' },
  { name: 'Gunung Bromo', province: 'Jawa Timur', city: 'Probolinggo', latitude: -7.9425, longitude: 112.953, elevation: 2329, isLensSupported: true, lensClassName: 'Gunung_Bromo_Jawa Timur' },
  { name: 'Gunung Batur', province: 'Bali', city: 'Bangli', latitude: -8.242, longitude: 115.375, elevation: 1717, isLensSupported: true, lensClassName: 'Gunung_Batur_Bali' },
  { name: 'Gunung Agung', province: 'Bali', city: 'Karangasem', latitude: -8.3433, longitude: 115.5071, elevation: 3031, isLensSupported: true, lensClassName: 'Gunung_Agung_Bali' },

  // ===================== 3. PANTAI (15) =====================
  { name: 'Pantai Tanjung Gelam', province: 'Jawa Tengah', city: 'Jepara', latitude: -5.8344, longitude: 110.415, elevation: 3, isLensSupported: true, lensClassName: 'Tanjung_Gelam_Karimunjawa' },
  { name: 'Pantai Sawarna', province: 'Banten', city: 'Lebak', latitude: -6.9794, longitude: 106.3075, elevation: 5, isLensSupported: true, lensClassName: 'Sawarna_Banten' },
  { name: 'Pantai Parangtritis', province: 'DI Yogyakarta', city: 'Bantul', latitude: -8.025, longitude: 110.33, elevation: 5, isLensSupported: true, lensClassName: 'Parangtritis_Yogyakarta' },
  { name: 'Pantai Wediombo', province: 'DI Yogyakarta', city: 'Gunungkidul', latitude: -8.1856, longitude: 110.71, elevation: 10, isLensSupported: true, lensClassName: 'Pantai_Wediombo_GunungKidul_Yogyakarta' },
  { name: 'Pantai Pangandaran', province: 'Jawa Barat', city: 'Pangandaran', latitude: -7.686, longitude: 108.65, elevation: 5, isLensSupported: true, lensClassName: 'Pangandaran_JawaBarat' },
  { name: 'Pantai Pandawa', province: 'Bali', city: 'Badung', latitude: -8.8453, longitude: 115.1872, elevation: 10, isLensSupported: true, lensClassName: 'Pandawa_Bali' },
  { name: 'Pantai Menganti', province: 'Jawa Tengah', city: 'Kebumen', latitude: -7.7703, longitude: 109.4131, elevation: 15, isLensSupported: true, lensClassName: 'Menganti_JawaTengah' },
  { name: 'Pantai Melasti', province: 'Bali', city: 'Badung', latitude: -8.8481, longitude: 115.1611, elevation: 10, isLensSupported: true, lensClassName: 'Melasti_Bali' },
  { name: 'Pantai Kuta', province: 'Bali', city: 'Badung', latitude: -8.7184, longitude: 115.1686, elevation: 5, isLensSupported: true, lensClassName: 'Kuta_Bali' },
  { name: 'Pantai Klayar', province: 'Jawa Timur', city: 'Pacitan', latitude: -8.2225, longitude: 110.9469, elevation: 10, isLensSupported: true, lensClassName: 'Klayar_JawaTimur' },
  { name: 'Pantai Kelingking', province: 'Bali', city: 'Klungkung', latitude: -8.7508, longitude: 115.4744, elevation: 80, isLensSupported: true, lensClassName: 'Kelingking_Bali' },
  { name: 'Pantai Jimbaran', province: 'Bali', city: 'Badung', latitude: -8.7745, longitude: 115.167, elevation: 5, isLensSupported: true, lensClassName: 'Jimbaran_Bali' },
  { name: 'Pantai Indrayanti', province: 'DI Yogyakarta', city: 'Gunungkidul', latitude: -8.1506, longitude: 110.6125, elevation: 5, isLensSupported: true, lensClassName: 'Indrayanti_Yogyakarta' },
  { name: 'Pantai Drini', province: 'DI Yogyakarta', city: 'Gunungkidul', latitude: -8.1381, longitude: 110.5778, elevation: 5, isLensSupported: true, lensClassName: 'Drini_Yogyakarta' },
  { name: 'Pantai Diamond', province: 'Bali', city: 'Klungkung', latitude: -8.7764, longitude: 115.6203, elevation: 45, isLensSupported: true, lensClassName: 'Diamond_Bali' },

  // ===================== 4. LANDMARK (15) =====================
  { name: 'Pura Tanah Lot', province: 'Bali', city: 'Tabanan', latitude: -8.6212, longitude: 115.0868, elevation: 10, isLensSupported: true, lensClassName: 'Tanah_Lot_Bali' },
  { name: 'Pura Lempuyang', province: 'Bali', city: 'Karangasem', latitude: -8.3917, longitude: 115.6314, elevation: 600, isLensSupported: true, lensClassName: 'Pura_Lempuyang_Bali' },
  { name: 'Monumen Kapal Selam', province: 'Jawa Timur', city: 'Surabaya', latitude: -7.2654, longitude: 112.7503, elevation: 5, isLensSupported: true, lensClassName: 'Monumen_Kapal_Selam_Surabaya' },
  { name: 'Monumen Nasional (Monas)', province: 'DKI Jakarta', city: 'Jakarta Pusat', latitude: -6.1754, longitude: 106.8272, elevation: 10, isLensSupported: true, lensClassName: 'Monas_Jakarta' },
  { name: 'Malioboro', province: 'DI Yogyakarta', city: 'Yogyakarta', latitude: -7.7926, longitude: 110.3658, elevation: 114, isLensSupported: true, lensClassName: 'Malioboro_Jogyakarta' },
  { name: 'Lawang Sewu', province: 'Jawa Tengah', city: 'Semarang', latitude: -6.984, longitude: 110.4105, elevation: 5, isLensSupported: true, lensClassName: 'Lawang_Sewu_Semarang' },
  { name: 'Kota Tua Jakarta', province: 'DKI Jakarta', city: 'Jakarta Barat', latitude: -6.1352, longitude: 106.8133, elevation: 4, isLensSupported: true, lensClassName: 'Kota_Tua_Jakarta' },
  { name: 'Kota Lama Semarang', province: 'Jawa Tengah', city: 'Semarang', latitude: -6.9682, longitude: 110.4275, elevation: 3, isLensSupported: true, lensClassName: 'Kota_Lama_Semarang' },
  { name: 'Garuda Wisnu Kencana (GWK)', province: 'Bali', city: 'Badung', latitude: -8.8104, longitude: 115.1676, elevation: 146, isLensSupported: true, lensClassName: 'GWK_Bali' },
  { name: 'Gedung Sate', province: 'Jawa Barat', city: 'Bandung', latitude: -6.9025, longitude: 107.6188, elevation: 720, isLensSupported: true, lensClassName: 'Gedung_Sate_Bandung' },
  { name: 'Candi Prambanan', province: 'DI Yogyakarta', city: 'Sleman', latitude: -7.752, longitude: 110.4915, elevation: 154, isLensSupported: true, lensClassName: 'Candi_Prambanan' },
  { name: 'Candi Borobudur', province: 'Jawa Tengah', city: 'Magelang', latitude: -7.6079, longitude: 110.2038, elevation: 265, isLensSupported: true, lensClassName: 'Candi_Borobudur' },
  { name: 'Jalan Braga', province: 'Jawa Barat', city: 'Bandung', latitude: -6.9178, longitude: 107.6094, elevation: 710, isLensSupported: true, lensClassName: 'Braga_Bandung' },
  { name: 'Bali Handara Gate', province: 'Bali', city: 'Buleleng', latitude: -8.2454, longitude: 115.1575, elevation: 1200, isLensSupported: true, lensClassName: 'Bali_Handara_Gate' },
  { name: 'Monumen Bajra Sandhi', province: 'Bali', city: 'Denpasar', latitude: -8.6717, longitude: 115.2339, elevation: 25, isLensSupported: true, lensClassName: 'Bajra_Sandhi_Bali' },

  // ===================== 5. BUDAYA (15) =====================
  { name: 'Taman Sari Yogyakarta', province: 'DI Yogyakarta', city: 'Yogyakarta', latitude: -7.81, longitude: 110.359, elevation: 108, isLensSupported: true, lensClassName: 'Taman_Sari_Yogyakarta' },
  { name: 'Puri Ubud', province: 'Bali', city: 'Gianyar', latitude: -8.5069, longitude: 115.2625, elevation: 205, isLensSupported: true, lensClassName: 'Puri_Ubud_Gianyar_Bali' },
  { name: 'Pura Ulun Danu Beratan', province: 'Bali', city: 'Tabanan', latitude: -8.2752, longitude: 115.1668, elevation: 1239, isLensSupported: true, lensClassName: 'Pura_Ulun_Danu_Beratan_Tabanan_Bali' },
  { name: 'Pura Mangkunegaran', province: 'Jawa Tengah', city: 'Surakarta', latitude: -7.567, longitude: 110.8226, elevation: 95, isLensSupported: true, lensClassName: 'Pura_Mangkunegaran_Solo' },
  { name: 'Pura Besakih', province: 'Bali', city: 'Karangasem', latitude: -8.3743, longitude: 115.4509, elevation: 950, isLensSupported: true, lensClassName: 'Pura_Besakih_Bali' },
  { name: 'Masjid Menara Kudus', province: 'Jawa Tengah', city: 'Kudus', latitude: -6.8042, longitude: 110.8328, elevation: 18, isLensSupported: true, lensClassName: 'Masjid_Menara_Kudus' },
  { name: 'Keraton Yogyakarta', province: 'DI Yogyakarta', city: 'Yogyakarta', latitude: -7.8053, longitude: 110.3642, elevation: 110, isLensSupported: true, lensClassName: 'Keraton_Yogyakarta' },
  { name: 'Keraton Surakarta', province: 'Jawa Tengah', city: 'Surakarta', latitude: -7.5778, longitude: 110.8278, elevation: 92, isLensSupported: true, lensClassName: 'Keraton_Surakarta' },
  { name: 'Keraton Kasepuhan', province: 'Jawa Barat', city: 'Cirebon', latitude: -6.7263, longitude: 108.5711, elevation: 5, isLensSupported: true, lensClassName: 'Keraton_Kasepuhan_Cirebon' },
  { name: 'Goa Sunyaragi', province: 'Jawa Barat', city: 'Cirebon', latitude: -6.7364, longitude: 108.5432, elevation: 12, isLensSupported: true, lensClassName: 'Goa_Sunyaragi_Cirebon' },
  { name: 'Goa Gajah', province: 'Bali', city: 'Gianyar', latitude: -8.5234, longitude: 115.287, elevation: 190, isLensSupported: true, lensClassName: 'Goa_Gajah_Bali' },
  { name: 'Desa Wisata Pentingsari', province: 'DI Yogyakarta', city: 'Sleman', latitude: -7.6431, longitude: 110.4275, elevation: 580, isLensSupported: true, lensClassName: 'Desa_Wisata_Pentingsari_Sleman' },
  { name: 'Desa Wisata Kasongan', province: 'DI Yogyakarta', city: 'Bantul', latitude: -7.8453, longitude: 110.3367, elevation: 75, isLensSupported: true, lensClassName: 'Desa_Wisata_Kasongan_Bantul' },
  { name: 'Desa Tenganan', province: 'Bali', city: 'Karangasem', latitude: -8.4775, longitude: 115.5664, elevation: 70, isLensSupported: true, lensClassName: 'Desa_Tenganan_Karangasem' },
  { name: 'Desa Penglipuran', province: 'Bali', city: 'Bangli', latitude: -8.422, longitude: 115.3594, elevation: 625, isLensSupported: true, lensClassName: 'Desa_Penglipuran_Bali' },

  // ===================== 6. ALAM BEBAS (15) =====================
  { name: 'Wanagiri Hidden Hills', province: 'Bali', city: 'Buleleng', latitude: -8.2414, longitude: 115.1306, elevation: 1250, isLensSupported: true, lensClassName: 'Wanagiri_Hidden_Hills' },
  { name: 'Air Terjun Tumpak Sewu', province: 'Jawa Timur', city: 'Lumajang', latitude: -8.23, longitude: 112.9175, elevation: 500, isLensSupported: true, lensClassName: 'Tumpak_Sewu_Lumajang_Jawa Timur' },
  { name: 'Telaga Sarangan', province: 'Jawa Timur', city: 'Magetan', latitude: -7.6766, longitude: 111.2194, elevation: 1200, isLensSupported: true, lensClassName: 'Telaga_Sarangan_Magetan_Jawa Timur' },
  { name: 'Telaga Menjer', province: 'Jawa Tengah', city: 'Wonosobo', latitude: -7.2692, longitude: 109.9194, elevation: 1300, isLensSupported: true, lensClassName: 'Telaga_Menjer_Wonosobo' },
  { name: 'Pangalengan', province: 'Jawa Barat', city: 'Bandung', latitude: -7.1778, longitude: 107.5711, elevation: 1400, isLensSupported: true, lensClassName: 'Pangalengan_Jawa Barat' },
  { name: 'Kebun Raya Bali', province: 'Bali', city: 'Tabanan', latitude: -8.2797, longitude: 115.1544, elevation: 1280, isLensSupported: true, lensClassName: 'Kebun_Raya_Bali' },
  { name: 'Kawah Sikidang Dieng', province: 'Jawa Tengah', city: 'Banjarnegara', latitude: -7.2175, longitude: 109.9094, elevation: 2050, isLensSupported: true, lensClassName: 'Kawah_Sikidang_Dieng_Jawa Tengah' },
  { name: 'Kawah Putih Ciwidey', province: 'Jawa Barat', city: 'Bandung', latitude: -7.166, longitude: 107.402, elevation: 2430, isLensSupported: true, lensClassName: 'Kawah_Putih_Ciwidey_Jawa Barat' },
  { name: 'Kawah Ijen', province: 'Jawa Timur', city: 'Banyuwangi', latitude: -8.0583, longitude: 114.2422, elevation: 2386, isLensSupported: true, lensClassName: 'Kawah_Ijen_Banyuwangi_Jawa Timur' },
  { name: 'Hutan Mycelia', province: 'Jawa Barat', city: 'Bandung Barat', latitude: -6.7847, longitude: 107.6494, elevation: 1250, isLensSupported: true, lensClassName: 'Hutan_Mycelia_Jawa Barat' },
  { name: 'Green Canyon Pangandaran', province: 'Jawa Barat', city: 'Pangandaran', latitude: -7.7347, longitude: 108.4572, elevation: 15, isLensSupported: true, lensClassName: 'Green_Canyon_Pangandaran' },
  { name: 'Goa Pindul', province: 'DI Yogyakarta', city: 'Gunungkidul', latitude: -7.9306, longitude: 110.6486, elevation: 185, isLensSupported: true, lensClassName: 'Goa_Pindul_Gunungkidul_Yogyakarta' },
  { name: 'Dusun Cisadon', province: 'Jawa Barat', city: 'Bogor', latitude: -6.6267, longitude: 106.9297, elevation: 1100, isLensSupported: true, lensClassName: 'Dusun_Cisadon_Bogor_Jawa Barat' },
  { name: 'Taman Nasional Baluran', province: 'Jawa Timur', city: 'Situbondo', latitude: -7.85, longitude: 114.3667, elevation: 120, isLensSupported: true, lensClassName: 'Baluran_Jawa Timur' },
  { name: 'Taman Nasional Alas Purwo', province: 'Jawa Timur', city: 'Banyuwangi', latitude: -8.6633, longitude: 114.4422, elevation: 20, isLensSupported: true, lensClassName: 'Alas_Purwo_Banyuwangi_Jawa Timur' },

  // ===================== 7. TAMBAHAN DARI PREDIKSI CUACA & SEEDER AWAL (13) =====================
  { name: 'Dataran Tinggi Dieng', province: 'Jawa Tengah', city: 'Wonosobo', latitude: -7.2095, longitude: 109.9065, elevation: 2093, isLensSupported: false, lensClassName: null },
  { name: 'Kota Batu', province: 'Jawa Timur', city: 'Batu', latitude: -7.871, longitude: 112.526, elevation: 870, isLensSupported: false, lensClassName: null },
  { name: 'Pantai Papuma', province: 'Jawa Timur', city: 'Jember', latitude: -8.4333, longitude: 113.55, elevation: 10, isLensSupported: false, lensClassName: null },
  { name: 'Pulau Merah', province: 'Jawa Timur', city: 'Banyuwangi', latitude: -8.37, longitude: 114.035, elevation: 5, isLensSupported: false, lensClassName: null },
  { name: 'Karimunjawa', province: 'Jawa Tengah', city: 'Jepara', latitude: -5.8, longitude: 110.43, elevation: 15, isLensSupported: false, lensClassName: null },
  { name: 'Kaliurang (Merapi)', province: 'DI Yogyakarta', city: 'Sleman', latitude: -7.6, longitude: 110.43, elevation: 900, isLensSupported: false, lensClassName: null },
  { name: 'Lembang', province: 'Jawa Barat', city: 'Bandung Barat', latitude: -6.812, longitude: 107.618, elevation: 1312, isLensSupported: false, lensClassName: null },
  { name: 'Ujung Kulon', province: 'Banten', city: 'Pandeglang', latitude: -6.75, longitude: 105.3333, elevation: 50, isLensSupported: false, lensClassName: null },
  { name: 'Kepulauan Seribu', province: 'DKI Jakarta', city: 'Kepulauan Seribu', latitude: -5.74, longitude: 106.61, elevation: 2, isLensSupported: false, lensClassName: null },
  { name: 'Ubud', province: 'Bali', city: 'Gianyar', latitude: -8.5069, longitude: 115.2625, elevation: 205, isLensSupported: false, lensClassName: null },
  { name: 'Nusa Penida', province: 'Bali', city: 'Klungkung', latitude: -8.7275, longitude: 115.5444, elevation: 150, isLensSupported: false, lensClassName: null },
  { name: 'Lovina', province: 'Bali', city: 'Buleleng', latitude: -8.16, longitude: 115.025, elevation: 5, isLensSupported: false, lensClassName: null },
  { name: 'Uluwatu', province: 'Bali', city: 'Badung', latitude: -8.8291, longitude: 115.0849, elevation: 70, isLensSupported: false, lensClassName: null },
];