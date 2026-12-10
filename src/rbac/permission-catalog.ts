import type { BaseRole } from './entities/role.entity.js';

export interface CatalogPermission {
  code: string;
  action: string;
  subject: string;
  description: string;
  // Role bawaan yang mendapat izin ini. SUPERADMIN SELALU mendapat semua izin (tidak perlu ditulis).
  roles: BaseRole[] | 'ADMIN_ROLE'[];
  conditions?: Record<string, unknown>;
}

// Placeholder yang diisi saat izin dipakai: ${user.id} = id akun, ${bureau.id} = id Biro milik akun
const OWN_BUREAU = { bureauId: '${bureau.id}' };
const OWN_BUREAU_TRIP = { 'trip.bureauId': '${bureau.id}' };
const OWN_USER = { userId: '${user.id}' };

// "ADMIN" di kolom roles = role bawaan ADMIN. Izin tanpa role (roles: []) hanya dimiliki SUPERADMIN.
export const PERMISSION_CATALOG: CatalogPermission[] = [
  // ----- Admin (dipakai @RequirePermissions pada endpoint Admin) -----
  { code: 'user.read', action: 'read', subject: 'User', roles: ['ADMIN'], description: 'Melihat daftar dan detail pengguna' },
  { code: 'user.create', action: 'create', subject: 'User', roles: ['ADMIN'], description: 'Membuat akun pengguna' },
  { code: 'user.update', action: 'update', subject: 'User', roles: ['ADMIN'], description: 'Mengubah data / status pengguna' },
  { code: 'user.delete', action: 'delete', subject: 'User', roles: ['ADMIN'], description: 'Menghapus akun pengguna' },
  { code: 'loginlog.view', action: 'read', subject: 'LoginLog', roles: ['ADMIN'], description: 'Melihat log login' },
  { code: 'bureau.verify', action: 'verify', subject: 'Bureau', roles: ['ADMIN'], description: 'Melihat dan memverifikasi Biro' },
  { code: 'master.manage', action: 'manage', subject: 'MasterData', roles: ['ADMIN'], description: 'Kelola kategori, destinasi, tipe kendaraan' },
  { code: 'trip.moderate', action: 'moderate', subject: 'Trip', roles: ['ADMIN'], description: 'Melihat semua trip, menyembunyikan/menampilkan trip' },
  { code: 'booking.view_all', action: 'read_all', subject: 'Booking', roles: ['ADMIN'], description: 'Melihat semua pesanan dan log pesanan' },
  { code: 'refund.process', action: 'process', subject: 'Refund', roles: ['ADMIN'], description: 'Memproses refund (manual dan otomatis)' },
  { code: 'rating.moderate', action: 'moderate', subject: 'Rating', roles: ['ADMIN'], description: 'Moderasi ulasan' },
  { code: 'notification.monitor', action: 'monitor', subject: 'Notification', roles: ['ADMIN'], description: 'Memantau dan mengirim ulang email/push' },
  { code: 'dashboard.admin', action: 'read', subject: 'AdminDashboard', roles: ['ADMIN'], description: 'Dashboard Admin' },
  { code: 'role.read', action: 'read', subject: 'Role', roles: ['ADMIN'], description: 'Melihat role dan penugasannya' },
  { code: 'permission.read', action: 'read', subject: 'Permission', roles: ['ADMIN'], description: 'Melihat daftar permission' },
  // Sensitif: hanya SUPERADMIN
  { code: 'role.manage', action: 'manage', subject: 'Role', roles: [], description: 'Membuat/mengubah/menghapus role dan isi permission-nya' },
  { code: 'role.assign', action: 'assign', subject: 'Role', roles: [], description: 'Memberi/mencabut role pada pengguna' },
  { code: 'rbac.audit', action: 'read', subject: 'AuditLog', roles: [], description: 'Melihat audit log perubahan role/permission' },

  // ----- Biro (ABAC lewat CASL: syarat kepemilikan dari kolom conditions) -----
  { code: 'trip.create', action: 'create', subject: 'Trip', roles: ['BIRO'], description: 'Membuat trip' },
  { code: 'trip.update', action: 'update', subject: 'Trip', roles: ['BIRO'], conditions: OWN_BUREAU, description: 'Mengubah trip milik sendiri' },
  { code: 'trip.publish', action: 'publish', subject: 'Trip', roles: ['BIRO'], conditions: OWN_BUREAU, description: 'Menerbitkan/menutup trip milik sendiri' },
  { code: 'trip.cancel', action: 'cancel', subject: 'Trip', roles: ['BIRO'], conditions: OWN_BUREAU, description: 'Membatalkan trip milik sendiri' },
  { code: 'booking.read_bureau', action: 'read', subject: 'Booking', roles: ['BIRO'], conditions: OWN_BUREAU_TRIP, description: 'Melihat pesanan pada trip milik sendiri' },
  { code: 'passenger.checkin', action: 'checkin', subject: 'Passenger', roles: ['BIRO'], conditions: OWN_BUREAU_TRIP, description: 'Check-in peserta trip milik sendiri' },
  { code: 'rating.reply', action: 'reply', subject: 'Rating', roles: ['BIRO'], conditions: OWN_BUREAU_TRIP, description: 'Membalas ulasan atas trip milik sendiri' },
  { code: 'offer.create', action: 'create', subject: 'TripOffer', roles: ['BIRO'], description: 'Mengirim penawaran untuk Request Trip' },
  { code: 'offer.update', action: 'update', subject: 'TripOffer', roles: ['BIRO'], conditions: OWN_BUREAU, description: 'Merevisi/menarik penawaran milik sendiri' },

  // ----- Wisatawan -----
  { code: 'booking.create', action: 'create', subject: 'Booking', roles: ['WISATAWAN'], description: 'Memesan trip' },
  { code: 'booking.read_own', action: 'read', subject: 'Booking', roles: ['WISATAWAN'], conditions: OWN_USER, description: 'Melihat pesanan sendiri' },
  { code: 'booking.cancel_own', action: 'cancel', subject: 'Booking', roles: ['WISATAWAN'], conditions: OWN_USER, description: 'Membatalkan pesanan sendiri' },
  { code: 'rating.create', action: 'create', subject: 'Rating', roles: ['WISATAWAN'], description: 'Memberi rating setelah trip selesai' },
  { code: 'request.create', action: 'create', subject: 'TripRequest', roles: ['WISATAWAN'], description: 'Membuat Request Trip' },
  { code: 'request.manage_own', action: 'manage', subject: 'TripRequest', roles: ['WISATAWAN'], conditions: OWN_USER, description: 'Mengubah/membatalkan Request Trip sendiri' },
  { code: 'offer.choose', action: 'choose', subject: 'TripOffer', roles: ['WISATAWAN'], conditions: { 'request.userId': '${user.id}' }, description: 'Memilih penawaran untuk request sendiri' },
  { code: 'chat.start', action: 'create', subject: 'Conversation', roles: ['WISATAWAN'], description: 'Memulai chat dengan Biro' },

  // ----- Bersama -----
  { code: 'notification.read_own', action: 'read', subject: 'Notification', roles: ['WISATAWAN', 'BIRO', 'ADMIN'], conditions: OWN_USER, description: 'Membaca notifikasi sendiri' },
];

export const SYSTEM_ROLES: { name: string; baseRole: BaseRole; description: string }[] = [
  { name: 'SUPERADMIN', baseRole: 'ADMIN', description: 'Admin penuh, termasuk kelola role dan permission' },
  { name: 'ADMIN', baseRole: 'ADMIN', description: 'Admin operasional (tanpa kelola role/permission)' },
  { name: 'BIRO', baseRole: 'BIRO', description: 'Biro perjalanan' },
  { name: 'WISATAWAN', baseRole: 'WISATAWAN', description: 'Wisatawan' },
];
